/* ClearProtocol photo preprocessing: resize, compress and measure a selfie in the browser.
   Everything here is plain Canvas and arithmetic; no image leaves the device in this module. */

export type LightingQuality = "optimal" | "dim" | "harsh";
export type ColorCast = "neutral" | "warm" | "cool";

export type PhotoTelemetry = {
  lightingQuality: LightingQuality;
  glareDetected: boolean;
  colorCast: ColorCast;
  /** Laplacian variance of the most detailed tiles. Higher means sharper. */
  sharpnessScore: number;
  userHint: string;
  blurry: boolean;
  /** One side of the face area is clearly darker, so shadow can pass for pigment. */
  unevenLight: boolean;
  /** Mean luminance of the whole image, 0 to 255. */
  meanLuminance: number;
  /** Share of the whole image that is blown out, 0 to 100. */
  highlightClipping: number;
  /** Mean red divided by mean blue for the whole image. */
  redBlueRatio: number;
};

export type PreparedPhoto = {
  dataUrl: string;
  base64: string;
  width: number;
  height: number;
  telemetry: PhotoTelemetry;
};

export type PhotoStatus = { label: string; tone: "good" | "note" | "warn"; pause: boolean };

const MAX_SIDE = 1024;
const JPEG_QUALITY = 0.86;
const SAMPLE_WIDTH = 512;

const CLIPPED = 246;
const GLARE = 248;
const BLUR_BELOW = 90;

const HINTS = {
  blurry: "Wipe the lens, hold still and tap your face to focus.",
  dim: "Face a window and retake for a fuller read.",
  harsh: "Turn a little away from the light so detail isn’t washed out.",
  glare: "Tilt your face away from the window, lamp or screen that’s reflecting.",
  warm: "Warm lamp light can tint skin. Daylight reads truer.",
  cool: "Cool screen light can mute redness. Daylight reads truer.",
  uneven: "Light is coming from one side. Facing it reads truer.",
  good: "Bright and sharp enough to read well.",
} as const;

const round = (value: number, places = 0) => Math.round(value * 10 ** places) / 10 ** places;

type Region = { left: number; right: number; top: number; bottom: number };

const region = (width: number, height: number, x0: number, x1: number, y0: number, y1: number): Region => ({
  left: Math.floor(width * x0),
  right: Math.ceil(width * x1),
  top: Math.floor(height * y0),
  bottom: Math.ceil(height * y1),
});

/* A broad chroma window that holds skin from fair to very deep. It is not face detection. */
function isSkinLike(r: number, g: number, b: number): boolean {
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return cr >= 135 && cr <= 180 && cb >= 80 && cb <= 127;
}

function percentile(histogram: Uint32Array, count: number, fraction: number): number {
  let value = 255;
  for (let seen = 0; value > 0; value--) {
    seen += histogram[value];
    if (seen >= count * fraction) break;
  }
  return value;
}

/* Variance of the Laplacian per tile. Only the most detailed tiles count, so smooth skin is not "blurry". */
function sharpness(luma: Float32Array, width: number, height: number): number {
  const area = region(width, height, 0.15, 0.85, 0.1, 0.85);
  const tileWidth = Math.floor((area.right - area.left) / 8);
  const tileHeight = Math.floor((area.bottom - area.top) / 8);
  const scores: number[] = [];
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 8; column++) {
      let sum = 0;
      let squares = 0;
      let count = 0;
      const startY = Math.max(1, area.top + row * tileHeight);
      const endY = Math.min(height - 1, area.top + (row + 1) * tileHeight);
      const startX = Math.max(1, area.left + column * tileWidth);
      const endX = Math.min(width - 1, area.left + (column + 1) * tileWidth);
      for (let y = startY; y < endY; y++) {
        for (let x = startX; x < endX; x++) {
          const i = y * width + x;
          const edge = 4 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - width] - luma[i + width];
          sum += edge;
          squares += edge * edge;
          count++;
        }
      }
      if (count) scores.push(squares / count - (sum / count) ** 2);
    }
  }
  const best = scores.sort((a, b) => b - a).slice(0, 8);
  return best.reduce((a, b) => a + b, 0) / Math.max(1, best.length);
}

/* Deeper skin reads darker than fair skin in the same light, so a dark face alone is not enough:
   either the whole frame is dark, or a blown-out background shows the face is backlit. */
const isDim = (brightest: number, faceMean: number, clippedShare: number) =>
  brightest < 92 || (faceMean < 58 && brightest < 125) || (faceMean < 90 && clippedShare >= 0.08);

/* Measures RGBA pixels. Exposure is judged where the face usually sits, so a bright window
   behind a shaded face does not count as good light. */
export function analyzePixels(data: Uint8ClampedArray | Uint8Array, width: number, height: number): PhotoTelemetry {
  const pixels = width * height;
  const luma = new Float32Array(pixels);
  const all = new Uint32Array(256);
  const centre = new Uint32Array(256);
  const face = region(width, height, 0.2, 0.8, 0.15, 0.85);
  const core = region(width, height, 0.28, 0.72, 0.22, 0.72);

  let total = 0;
  let red = 0;
  let blue = 0;
  let clipped = 0;
  let centreTotal = 0;
  let centreCount = 0;
  let centreClipped = 0;
  let coreCount = 0;
  let coreGlare = 0;
  let leftTotal = 0;
  let leftCount = 0;
  let rightTotal = 0;
  let rightCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const value = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const bin = Math.min(255, value | 0);
      luma[i] = value;
      all[bin]++;
      total += value;
      red += r;
      blue += b;
      if (value >= CLIPPED) clipped++;
      if (x >= face.left && x < face.right && y >= face.top && y < face.bottom) {
        centre[bin]++;
        centreTotal += value;
        centreCount++;
        if (value >= CLIPPED) centreClipped++;
      }
      if (x >= core.left && x < core.right && y >= core.top && y < core.bottom && isSkinLike(r, g, b)) {
        if (x < width / 2) {
          leftTotal += value;
          leftCount++;
        } else {
          rightTotal += value;
          rightCount++;
        }
      }
      if (x >= core.left && x < core.right && y >= core.top && y < core.bottom) {
        coreCount++;
        if (value >= GLARE) coreGlare++;
      }
    }
  }

  /* White balance also looks at the brightest unclipped pixels, which carry the colour of the light. */
  const high = percentile(all, pixels, 0.05);
  const bright = Math.min(CLIPPED - 1, high);
  let brightRed = 0;
  let brightBlue = 0;
  for (let i = 0; i < pixels; i++) {
    if (luma[i] >= bright && luma[i] < CLIPPED) {
      brightRed += data[i * 4];
      brightBlue += data[i * 4 + 2];
    }
  }

  const redBlue = red / Math.max(1, blue);
  const brightRedBlue = brightBlue ? brightRed / brightBlue : redBlue;
  const centreMean = centreTotal / Math.max(1, centreCount);
  const detail = sharpness(luma, width, height);

  const lightingQuality: LightingQuality =
    centreClipped / Math.max(1, centreCount) > 0.12 || centreMean > 215
      ? "harsh"
      : isDim(high, centreMean, clipped / Math.max(1, pixels))
        ? "dim"
        : "optimal";
  const glareDetected = lightingQuality !== "dim" && coreGlare / Math.max(1, coreCount) >= 0.015;
  /* Skin is warm on its own, especially deeper tones, so both measures must agree. */
  const colorCast: ColorCast =
    redBlue >= 2 && brightRedBlue >= 1.85
      ? "warm"
      : redBlue <= 1 && brightRedBlue <= 0.95
        ? "cool"
        : "neutral";
  const blurry = detail < BLUR_BELOW;
  /* Skin-coloured pixels only, so clothing and background don't decide it. Both sides need
     enough of them, and both a ratio and a gap must agree. */
  const left = leftTotal / Math.max(1, leftCount);
  const right = rightTotal / Math.max(1, rightCount);
  const unevenLight =
    Math.min(leftCount, rightCount) >= coreCount * 0.06 &&
    Math.max(left, right) / Math.max(1, Math.min(left, right)) > 1.32 &&
    Math.abs(left - right) > 28;

  const userHint = blurry
    ? HINTS.blurry
    : lightingQuality !== "optimal"
      ? HINTS[lightingQuality]
      : glareDetected
        ? HINTS.glare
        : unevenLight
          ? HINTS.uneven
          : colorCast !== "neutral"
            ? HINTS[colorCast]
            : HINTS.good;

  return {
    lightingQuality,
    glareDetected,
    colorCast,
    sharpnessScore: round(detail),
    userHint,
    blurry,
    unevenLight,
    meanLuminance: round(total / Math.max(1, pixels)),
    highlightClipping: round((clipped / Math.max(1, pixels)) * 100, 1),
    redBlueRatio: round(redBlue, 2),
  };
}

/* The badge shown the moment a photo is taken. `pause` means offer a retake before scanning. */
export function photoStatus(t: PhotoTelemetry): PhotoStatus {
  if (t.blurry) return { label: "Low Sharpness — Retake Recommended", tone: "warn", pause: true };
  if (t.lightingQuality === "dim") return { label: "Dim Light — Results May Be Conservative", tone: "warn", pause: true };
  if (t.lightingQuality === "harsh") return { label: "Harsh Light — Soften It", tone: "warn", pause: true };
  if (t.glareDetected) return { label: "Glare Detected", tone: "warn", pause: true };
  if (t.unevenLight) return { label: "One-Sided Light — Shadows Allowed For", tone: "note", pause: false };
  if (t.colorCast === "warm") return { label: "Warm Color Cast", tone: "note", pause: false };
  if (t.colorCast === "cool") return { label: "Cool Color Cast", tone: "note", pause: false };
  return { label: "Good Light & Focus", tone: "good", pause: false };
}

function context2d(canvas: HTMLCanvasElement, read = false): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", { willReadFrequently: read });
  if (!ctx) throw new Error("This browser couldn’t process the photo.");
  return ctx;
}

export async function analyzeAndPreparePhoto(file: Blob): Promise<PreparedPhoto> {
  const url = URL.createObjectURL(file);
  const canvas = document.createElement("canvas");
  const sample = document.createElement("canvas");
  try {
    const image = new Image();
    image.src = url;
    await image.decode();

    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.width = width;
    canvas.height = height;
    context2d(canvas).drawImage(image, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);

    sample.width = Math.min(SAMPLE_WIDTH, width);
    sample.height = Math.max(1, Math.round((height * sample.width) / width));
    const ctx = context2d(sample, true);
    ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
    const { data } = ctx.getImageData(0, 0, sample.width, sample.height);

    return {
      dataUrl,
      base64: dataUrl.slice(dataUrl.indexOf(",") + 1),
      width,
      height,
      telemetry: analyzePixels(data, sample.width, sample.height),
    };
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
    sample.width = sample.height = 0;
  }
}
