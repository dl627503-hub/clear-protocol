"use client";

import { ChangeEvent, CSSProperties, ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type {
  Answer,
  Assessment,
  Budget,
  Filter,
  Goal,
  Phase,
  ProgressComparison,
  Quality,
  Question,
  Routine,
  ScanEvent,
  ScanResult,
  SkinFeel,
  Step,
  Tier,
  Zone,
  ZoneStatus,
} from "./api/scan/route";

/* ------------------------------------------------------------------ types */

type Context = { goal: Goal; skinFeel: SkinFeel; routine: Routine; budget: Budget; filters: Filter[] };
type Status = "idle" | "preparing" | "review" | "scanning";
type View = "scan" | "history";
type Source = "camera" | "library";
type Slot = "am" | "pm";
type Tab = Slot | "avoid";
type Shot = { dataUrl: string; quality: Quality };
type Draft = Shot & { source: Source };
type LegacyStep = { product: string; active: string; how: string };
type StoredStep = Omit<Step, "usage"> & { usage?: string };
type AnyStep = StoredStep | LegacyStep;
type ZoneKey = keyof ScanResult["zone_analysis"];
type StoredZone = Omit<Zone, "status"> & { status?: ZoneStatus };
type Core = "headline" | "clarity_index" | "metrics" | "stop_doing" | "cautions" | "see_professional";
type Dossier =
  | "skin_profile_summary"
  | "avoid_ingredients"
  | "clash_rules"
  | "lifestyle_factors"
  | "roadmap"
  | "progress_comparison"
  | "tier"
  | "concerns"
  | "natural_features"
  | "photo_note"
  | "clarifying_questions";
type StoredResult = Pick<ScanResult, Core> &
  Partial<Pick<ScanResult, Dossier>> & {
    zone_analysis?: Record<ZoneKey, StoredZone>;
    am_routine: AnyStep[];
    pm_routine: AnyStep[];
    timeline?: { weeks: string; expect: string }[];
  };
type Entry = {
  goal: string;
  skinFeel: string;
  routine: string;
  budget?: Budget;
  filters?: Filter[];
  id: string;
  date: string;
  scale?: number;
  quality?: Quality;
  before?: number;
  answers?: Answer[];
  result: StoredResult;
};
type Checks = { day: string; done: Record<string, string[]> };
type Log = Record<string, { am?: boolean; pm?: boolean }>;

/* -------------------------------------------------------------- constants */

const GOALS: readonly Goal[] = [
  "Breakouts & Congestion",
  "Redness & Rosacea-Prone",
  "Dark Spots & Uneven Tone",
  "Fine Lines & Aging",
  "Dryness & Barrier Repair",
  "Oil & Enlarged Pores",
  "Dark Circles & Puffiness",
  "Razor Bumps & Ingrowns",
];
const FEELS: readonly SkinFeel[] = ["Oily", "Dry", "Combo", "Sensitive"];
const ROUTINES: readonly Routine[] = ["None", "Basic", "Heavy"];
const BUDGETS: readonly Budget[] = ["Essential", "Clinical", "Prestige"];
const LEGACY_BUDGETS: Record<string, Budget> = { Drugstore: "Essential", Luxury: "Prestige" };
const BUDGET_HINTS: Record<Budget, string> = {
  Essential: "Widely available drugstore brands.",
  Clinical: "Dermatologist-oriented and professional brands.",
  Prestige: "Premium and department-store brands.",
};
const FILTERS: readonly (readonly [Filter, string])[] = [
  ["Fragrance-Free", "No added fragrance or essential oils"],
  ["Niacinamide-Free", "No niacinamide"],
  ["Benzoyl-Peroxide-Free", "No benzoyl peroxide"],
  ["Acid/Retinoid-Free", "No exfoliating or azelaic acids, no retinoids"],
  ["Fungal-Acne Safe", "Best effort: skips common oils, esters and ferments"],
  ["Pregnancy/Nursing Safe", "Skips retinoids and other flagged actives. Still ask your provider"],
];
const DEFAULT_CONTEXT: Context = {
  goal: "Breakouts & Congestion",
  skinFeel: "Combo",
  routine: "Basic",
  budget: "Essential",
  filters: [],
};

const PREFS_KEY = "clearprotocol.prefs.v1";
const HISTORY_KEY = "clearprotocol.history.v1";
const CHECKS_KEY = "clearprotocol.checks.v1";
const STREAK_KEY = "clearprotocol.streak.v1";
const HISTORY_LIMIT = 50;
const STREAK_LIMIT = 400;
const SCALE = 2;

const DISCLAIMER =
  "AI cosmetic estimate from one photo. Not medical advice or a diagnosis. Lighting and camera affect scores.";

const METRICS = [
  ["redness_pie", "Redness / PIE", false],
  ["texture_pores", "Texture & Pores", false],
  ["hydration_barrier", "Hydration Barrier", false],
  ["congestion_risk", "Congestion Risk", true],
] as const;

const TIER_LABEL: Record<Tier, string> = {
  clear: "Clear and balanced",
  mostly_clear: "Mostly clear",
  mild: "Mild concerns",
  moderate: "Active concerns",
  severe: "Needs attention",
};

const QUALITY: Record<Quality, { label: string; hint: string }> = {
  optimal: { label: "Optimal Natural Light", hint: "Bright and sharp enough to read well." },
  dim: {
    label: "Dim Light — Results May Be Conservative",
    hint: "Face a window and retake for a fuller read.",
  },
  soft: {
    label: "Low Sharpness — Retake Recommended",
    hint: "Wipe the lens, hold still and tap your face to focus.",
  },
};

const ZONES: readonly (readonly [ZoneKey, string, RegExp])[] = [
  ["forehead_tzone", "Forehead & T-Zone", /forehead|t.?zone|nose|brow|temple/i],
  ["cheeks_midface", "Cheeks & Mid-Face", /cheek|mid/i],
  ["jawline_chin", "Jawline & Chin", /jaw|chin|mouth|lip|neck|beard|mustache/i],
  ["under_eye", "Under-Eye Area", /eye/i],
];

const ZONE_PATHS: Record<ZoneKey, string[]> = {
  forehead_tzone: [
    "M53 53 C71 35 129 35 147 53 C155 62 158 73 157 84 C141 77 124 79 111 88 L107 103 L112 141 C106 151 94 151 88 141 L93 103 L89 88 C76 79 59 77 43 84 C42 73 45 62 53 53 Z",
  ],
  under_eye: [
    "M61 116 C70 111 81 112 89 118 C86 127 80 131 73 131 C66 130 62 124 61 116 Z",
    "M139 116 C130 111 119 112 111 118 C114 127 120 131 127 131 C134 130 138 124 139 116 Z",
  ],
  cheeks_midface: [
    "M43 127 C52 136 64 139 76 137 C85 138 89 143 88 151 C86 163 77 171 66 171 C54 170 46 160 43 144 Z",
    "M157 127 C148 136 136 139 124 137 C115 138 111 143 112 151 C114 163 123 171 134 171 C146 170 154 160 157 144 Z",
  ],
  jawline_chin: [
    "M50 175 C60 177 70 183 78 191 C86 197 93 199 100 199 C107 199 114 197 122 191 C130 183 140 177 150 175 C140 201 121 221 100 223 C79 221 60 201 50 175 Z",
  ],
};

const STATUS_STYLE: Record<ZoneStatus | "neutral", { color: string; word: string }> = {
  focus: { color: "var(--terra)", word: "Focus area" },
  clear: { color: "var(--sage)", word: "Looks clear" },
  hidden: { color: "var(--taupe)", word: "Not clearly visible" },
  neutral: { color: "var(--taupe)", word: "Observed" },
};

const PHASES = [
  ["days_1_7", "Days 1–7", "Reset & Barrier Prep", "Settle In"],
  ["weeks_2_4", "Weeks 2–4", "Active Adaptation & Purge Check", "Stay Consistent"],
  ["weeks_5_8", "Weeks 5–8", "Visible Clarity & Tone Results", "Protect Long-Term"],
] as const;

/* ------------------------------------------------------------ photo check */

function inspect(source: HTMLCanvasElement): Quality {
  const width = Math.min(512, source.width);
  const height = Math.max(1, Math.round((source.height * width) / source.width));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return "optimal";
  ctx.drawImage(source, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);

  const luma = new Float32Array(width * height);
  const histogram = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < luma.length; i++) {
    const y = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];
    luma[i] = y;
    histogram[Math.min(255, y | 0)]++;
    total += y;
  }

  // Highlights, not average skin luminance, so deeper skin tones are not read as a dim room.
  let highlight = 255;
  for (let seen = 0; highlight > 0; highlight--) {
    seen += histogram[highlight];
    if (seen >= luma.length * 0.05) break;
  }
  if (highlight < 120 || (total / luma.length < 55 && highlight < 160)) return "dim";

  // Variance of the Laplacian per tile. Only the most detailed tiles count, so smooth skin is not "soft".
  const left = Math.max(1, Math.floor(width * 0.15));
  const top = Math.max(1, Math.floor(height * 0.1));
  const tileWidth = Math.floor((width * 0.7) / 8);
  const tileHeight = Math.floor((height * 0.75) / 8);
  const scores: number[] = [];
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 8; column++) {
      let sum = 0;
      let squares = 0;
      let count = 0;
      for (let y = top + row * tileHeight; y < Math.min(height - 1, top + (row + 1) * tileHeight); y++) {
        for (let x = left + column * tileWidth; x < Math.min(width - 1, left + (column + 1) * tileWidth); x++) {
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
  const detail = best.reduce((a, b) => a + b, 0) / Math.max(1, best.length);
  return detail < 90 ? "soft" : "optimal";
}

async function prepare(file: File): Promise<Shot> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 1024 / img.naturalWidth, 2048 / img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is unavailable.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { dataUrl: canvas.toDataURL("image/jpeg", 0.85), quality: inspect(canvas) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---------------------------------------------------------------- storage */

function isEntry(value: unknown): value is Entry {
  const e = value as Entry;
  const r = e?.result;
  return (
    typeof e?.id === "string" &&
    typeof e.date === "string" &&
    typeof r?.clarity_index === "number" &&
    typeof r.headline === "string" &&
    METRICS.every(([key]) => typeof r.metrics?.[key]?.score === "number") &&
    [r.stop_doing, r.am_routine, r.pm_routine, r.cautions].every(Array.isArray)
  );
}

function read(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function toBudget(value: unknown): Budget {
  const name = LEGACY_BUDGETS[String(value)] ?? value;
  return BUDGETS.includes(name as Budget) ? (name as Budget) : DEFAULT_CONTEXT.budget;
}

function loadHistory(): Entry[] {
  const stored = read(HISTORY_KEY);
  if (!Array.isArray(stored)) return [];
  return stored.filter(isEntry).map((e) => (e.budget ? { ...e, budget: toBudget(e.budget) } : e));
}

function loadPrefs(): Context {
  const stored = (read(PREFS_KEY) ?? {}) as Partial<Context>;
  const pick = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
    list.includes(value as T) ? (value as T) : fallback;
  const filters = Array.isArray(stored.filters) ? stored.filters : [];
  return {
    goal: pick(GOALS, stored.goal, DEFAULT_CONTEXT.goal),
    skinFeel: pick(FEELS, stored.skinFeel, DEFAULT_CONTEXT.skinFeel),
    routine: pick(ROUTINES, stored.routine, DEFAULT_CONTEXT.routine),
    budget: toBudget(stored.budget),
    filters: FILTERS.map(([id]) => id).filter((id) => filters.includes(id)),
  };
}

function summarize(entry: Entry | undefined) {
  if (!entry) return undefined;
  const { headline, clarity_index, metrics } = entry.result;
  return { date: entry.date, goal: entry.goal, headline, clarity_index, metrics };
}

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function loadChecks(): Checks {
  const stored = read(CHECKS_KEY) as Checks | null;
  return stored?.day === today() && stored.done && typeof stored.done === "object"
    ? stored
    : { day: today(), done: {} };
}

/* ----------------------------------------------------------------- streak */

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function daysAgo(n: number): Date {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d;
}

function loadLog(): Log {
  const stored = read(STREAK_KEY);
  return stored && typeof stored === "object" && !Array.isArray(stored) ? (stored as Log) : {};
}

function checkIn(log: Log, checks: Checks, slot: Slot): Log {
  const next = { ...log };
  const key = dayKey(new Date());
  const day = {
    ...next[key],
    [slot]: Object.values(checks.done).some((list) => list.some((k) => k.startsWith(slot))),
  };
  if (day.am || day.pm) next[key] = day;
  else delete next[key];
  Object.keys(next)
    .sort()
    .slice(0, -STREAK_LIMIT)
    .forEach((old) => delete next[old]);
  return next;
}

function streakOf(log: Log): number {
  const done = (n: number) => {
    const day = log[dayKey(daysAgo(n))];
    return Boolean(day?.am || day?.pm);
  };
  let n = done(0) ? 0 : 1;
  let count = 0;
  while (done(n)) {
    count++;
    n++;
  }
  return count;
}

/* ---------------------------------------------------------------- helpers */

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : "0");

const keepWords = (label: string) =>
  label.split(" ").map((word, i) => (
    <span key={i}>
      {i > 0 && " "}
      <span className={word.includes("-") ? "whitespace-nowrap" : undefined}>{word}</span>
    </span>
  ));

const stamp = (iso: string, others: string[]) => {
  const day = new Date(iso).toDateString();
  return others.some((other) => other !== iso && new Date(other).toDateString() === day)
    ? `${shortDate(iso)}, ${new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
    : shortDate(iso);
};

const noWidow = (text: string) => text.trim().replace(/\s+(\S{1,14})$/, "\u00a0$1");

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const firstSentence = (text: string) => text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text;

const onTrack = (score: number, isRisk: boolean) => (isRisk ? score <= 25 : score >= 75);

const scoreTone = (score: number) => (score >= 80 ? "var(--sage)" : "var(--terra)");

const vars = (values: Record<string, string | number>) => values as CSSProperties;

function tierOf(result: StoredResult): Tier {
  if (result.tier) return result.tier;
  const score = result.clarity_index;
  return score >= 90 ? "clear" : score >= 80 ? "mostly_clear" : score >= 65 ? "mild" : score >= 45 ? "moderate" : "severe";
}

function topFocus(result: StoredResult): string {
  const rank = { severe: 0, moderate: 1, minor: 2 };
  const concern = [...(result.concerns ?? [])].sort((a, b) => rank[a.severity] - rank[b.severity])[0];
  if (concern) return `${capitalize(concern.zone)}: ${concern.finding}`;
  if (tierOf(result) === "clear") return "Keep it steady with gentle care and daily SPF.";
  const habit = result.stop_doing[0]?.habit;
  return habit ? `Habit to stop: ${habit}` : "Daily broad-spectrum SPF 30 or higher.";
}

function zoneStatus(result: StoredResult, key: ZoneKey): ZoneStatus | "neutral" {
  const zone = result.zone_analysis?.[key];
  if (!zone) return "neutral";
  if (zone.status) return zone.status;
  if (/not (clearly )?visible/i.test(zone.observation)) return "hidden";
  if (!result.concerns) return "neutral";
  const words = ZONES.find(([id]) => id === key)![2];
  return result.concerns.some((c) => words.test(c.zone)) ? "focus" : "clear";
}

async function morph(update: () => void): Promise<void> {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || typeof document.startViewTransition !== "function") {
    flushSync(update);
    return;
  }
  const transition = document.startViewTransition(() => flushSync(update));
  transition.ready.catch(() => {});
  transition.finished.catch(() => {});
  await transition.updateCallbackDone;
}

/* ------------------------------------------------------------- share card */

const INK = {
  canvas: "#FAF8F5",
  surface: "#FFFEFC",
  well: "#EFEDE6",
  line: "#DEDAD3",
  ink: "#140E0A",
  taupe: "#5E564F",
  sage: "#1D5133",
  terra: "#BA5434",
};

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, maxLines: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  lines.push(line);
  const clipped = lines.slice(0, maxLines);
  const last = clipped.length - 1;
  if (lines.length > maxLines) clipped[last] += "…";
  while (ctx.measureText(clipped[last]).width > width && clipped[last].length > 1) {
    clipped[last] = `${clipped[last].slice(0, -2)}…`;
  }
  return clipped;
}

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load the photo."));
    img.src = src;
  });
}

async function drawShareCard(entry: Entry, selfie: string | null): Promise<File> {
  const image = selfie ? await loadImage(selfie) : null;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable.");

  const sans = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const serif = 'ui-serif, "New York", "Iowan Old Style", Georgia, serif';
  const text = (
    value: string,
    x: number,
    y: number,
    font: string,
    color = INK.ink,
    align: CanvasTextAlign = "left",
  ) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(value, x, y);
  };
  const paragraph = (value: string, x: number, y: number, font: string, align: CanvasTextAlign) => {
    ctx.font = font;
    wrap(ctx, value, 920, 2).forEach((line, i) => text(line, x, y + i * 62, font, INK.ink, align));
  };
  const { result } = entry;
  const tone = result.clarity_index >= 80 ? INK.sage : INK.terra;
  const ring = (cx: number, cy: number, r: number) => {
    ctx.lineCap = "round";
    ctx.lineWidth = 18;
    ctx.strokeStyle = INK.well;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    if (result.clarity_index > 0) {
      ctx.strokeStyle = tone;
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * result.clarity_index) / 100);
      ctx.stroke();
    }
  };

  ctx.fillStyle = INK.canvas;
  ctx.fillRect(0, 0, 1080, 1350);
  const light = ctx.createRadialGradient(540, -140, 0, 540, -140, 860);
  light.addColorStop(0, "rgba(255, 240, 214, 0.85)");
  light.addColorStop(1, "rgba(250, 248, 245, 0)");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 1080, 760);

  text("clearprotocol", 80, 122, `400 50px ${serif}`);
  text(longDate(entry.date), 1000, 120, `400 28px ${sans}`, INK.taupe, "right");
  ctx.fillStyle = INK.line;
  ctx.fillRect(80, 156, 920, 2);

  if (image) {
    const box = { x: 80, y: 196, w: 440, h: 560 };
    const scale = Math.max(box.w / image.naturalWidth, box.h / image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    ctx.save();
    rounded(ctx, box.x, box.y, box.w, box.h, 40);
    ctx.clip();
    ctx.drawImage(image, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
    ctx.restore();
    ring(772, 414, 168);
    text(String(result.clarity_index), 772, 460, `400 140px ${serif}`, INK.ink, "center");
    text("Clarity Index", 772, 650, `500 30px ${sans}`, INK.taupe, "center");
    text(TIER_LABEL[tierOf(result)], 772, 712, `400 40px ${serif}`, tone, "center");
    paragraph(result.headline, 80, 836, `400 52px ${serif}`, "left");
  } else {
    ring(540, 420, 196);
    text(String(result.clarity_index), 540, 458, `400 170px ${serif}`, INK.ink, "center");
    text("Clarity Index", 540, 526, `500 28px ${sans}`, INK.taupe, "center");
    text(TIER_LABEL[tierOf(result)], 540, 700, `400 36px ${serif}`, tone, "center");
    paragraph(result.headline, 540, 782, `400 54px ${serif}`, "center");
  }

  METRICS.forEach(([key, name, isRisk], i) => {
    const y = 950 + i * 62;
    const score = result.metrics[key].score;
    text(isRisk ? `${name} (lower is better)` : name, 80, y, `500 26px ${sans}`, INK.taupe);
    text(String(score), 1000, y, `400 34px ${serif}`, INK.ink, "right");
    ctx.fillStyle = INK.well;
    rounded(ctx, 80, y + 12, 920, 10, 5);
    ctx.fill();
    ctx.fillStyle = onTrack(score, isRisk) ? INK.sage : INK.terra;
    rounded(ctx, 80, y + 12, Math.max(10, 9.2 * score), 10, 5);
    ctx.fill();
  });

  rounded(ctx, 80, 1178, 920, 120, 28);
  ctx.fillStyle = INK.surface;
  ctx.fill();
  ctx.strokeStyle = INK.line;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = `400 28px ${sans}`;
  const focus = wrap(ctx, topFocus(result), 852, 2);
  const nudge = focus.length === 1 ? 17 : 0;
  text("Top focus", 114, 1215 + nudge, `600 24px ${sans}`, tone);
  focus.forEach((line, i) => text(line, 114, 1252 + nudge + i * 34, `400 28px ${sans}`));

  text("AI cosmetic estimate from one photo. Not medical advice.", 540, 1330, `400 22px ${sans}`, INK.taupe, "center");

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(
              new File([blob], `clearprotocol-${new Date(entry.date).toLocaleDateString("en-CA")}.png`, {
                type: "image/png",
              }),
            )
          : reject(new Error("Could not create the image.")),
      "image/png",
    ),
  );
}

function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/* ------------------------------------------------------------- primitives */

const ICONS = {
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  upload: "M12 16V5m0 0L8 9m4-4 4 4M5 15v4h14v-4",
  history: "M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4l3 2",
  back: "m15 5-7 7 7 7",
  chevron: "m9 5 7 7-7 7",
  down: "m6 9 6 6 6-6",
  close: "M6 6l12 12M18 6 6 18",
  share: "M12 15V4m0 0L8 8m4-4 4 4M6 12H5v8h14v-8h-1",
};

function Icon({ d, className = "h-5 w-5" }: { d: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

const quiet = "press min-h-[44px] px-3 text-[14px] font-semibold text-[var(--taupe)]";
const overline = "text-[13px] font-semibold text-[var(--taupe)]";
const soft = "text-[14px] leading-relaxed text-[var(--taupe)]";
const heading = "display text-[26px]";

function CountingRing({ score }: { score: number }) {
  const [value, setValue] = useState(0);
  const length = 2 * Math.PI * 54;

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const t = still ? 1 : Math.min(1, (now - start) / 1100);
      setValue(score * (1 - Math.pow(1 - t, 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [score]);

  return (
    <div role="img" aria-label={`Clarity Index ${score} out of 100`} className="relative h-[184px] w-[184px]">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r="54" fill="none" strokeWidth="5" style={{ stroke: "var(--well)" }} />
        <circle
          cx="60"
          cy="60"
          r="54"
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - value / 100)}
          opacity={value > 0 ? 1 : 0}
          style={{ stroke: scoreTone(score) }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span className="display text-[64px]">{Math.round(value)}</span>
        <span className="text-[12px] text-[var(--taupe)]">Clarity Index</span>
      </div>
    </div>
  );
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
}) {
  const index = Math.max(0, options.findIndex(([id]) => id === value));
  return (
    <div
      role="group"
      aria-label={label}
      className="relative grid rounded-2xl bg-[var(--well)] p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="thumb absolute bottom-1 left-1 top-1 rounded-xl bg-[var(--surface)] shadow-[0_1px_3px_rgba(28,25,23,0.14)]"
        style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className={`press relative min-h-[44px] px-1 text-[13px] font-semibold leading-tight ${
            id === value ? "text-[var(--ink)]" : "text-[var(--taupe)]"
          }`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

const same = <T extends string>(list: readonly T[]) => list.map((v) => [v, v] as const);

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="card group">
      <summary className="flex min-h-[58px] cursor-pointer list-none items-center justify-between gap-3 px-5 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
        {title}
        <Icon d={ICONS.down} className="h-4 w-4 shrink-0 text-[var(--taupe)] group-open:rotate-180" />
      </summary>
      <div className="enter border-t border-[var(--line)] px-5">{children}</div>
    </details>
  );
}

function Field({ title, children }: { title: string; children: string }) {
  if (!children) return null;
  return (
    <div>
      <h4 className="text-[12px] font-semibold text-[var(--sage)]">{title}</h4>
      <p className={`mt-0.5 ${soft}`}>{noWidow(children)}</p>
    </div>
  );
}

function Notes({ items }: { items: string[] }) {
  return (
    <Disclosure title="Safety & clinical notes">
      <ul className="divide-y divide-[var(--line)]">
        {[...items, DISCLAIMER].map((note, i) => (
          <li key={i} className={`py-3 ${soft}`}>
            {noWidow(note)}
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

/* -------------------------------------------------------- capture screens */

function Stage({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-30 overflow-y-auto bg-[var(--canvas)]">
      <div className="mx-auto flex min-h-full w-full max-w-[430px] flex-col px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <header className="flex items-center justify-between">
          <button type="button" onClick={onClose} aria-label="Cancel" className="press card flex h-11 w-11 items-center justify-center !rounded-full">
            <Icon d={ICONS.close} />
          </button>
          <p className="text-[15px] font-semibold">{title}</p>
          <span className="w-11" />
        </header>
        {children}
      </div>
    </div>
  );
}

function Portrait({ src, children }: { src: string; children?: ReactNode }) {
  return (
    <div
      className="relative mx-auto mt-4 aspect-[4/5] shrink-0 overflow-hidden rounded-[32px] bg-[var(--well)] shadow-[0_20px_50px_-20px_rgba(28,25,23,0.35)]"
      style={{ width: "min(100%, max(220px, calc((100dvh - 330px) * 0.8)))" }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Your selfie" className="h-full w-full object-cover" style={{ viewTransitionName: "selfie" } as CSSProperties} />
      {children}
    </div>
  );
}

function ReviewScreen({
  draft,
  onAnalyze,
  onRetake,
  onClose,
}: {
  draft: Draft;
  onAnalyze: () => void;
  onRetake: () => void;
  onClose: () => void;
}) {
  const { label, hint } = QUALITY[draft.quality];
  const good = draft.quality === "optimal";
  const retakeFirst = draft.quality === "soft";
  const retake = draft.source === "camera" ? "Retake Photo" : "Choose Another";
  return (
    <Stage title="Check your photo" onClose={onClose}>
      <Portrait src={draft.dataUrl}>
        <p
          role="status"
          className="pop frost absolute inset-x-3 bottom-3 flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-[13px] font-semibold leading-snug"
        >
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: good ? "var(--sage)" : "var(--terra)" }}
          />
          {label}
        </p>
      </Portrait>
      <p className={`mt-4 text-center ${soft}`}>{noWidow(hint)}</p>
      <p className="mt-1 text-center text-[12px] text-[var(--taupe)]">
        {noWidow("Brightness and sharpness are checked on your phone. Nothing has been sent yet.")}
      </p>
      <div className="mt-auto space-y-2 pt-4">
        <button type="button" onClick={retakeFirst ? onRetake : onAnalyze} className="btn btn-ink w-full">
          {retakeFirst ? retake : "Analyze Photo"}
        </button>
        <button type="button" onClick={retakeFirst ? onAnalyze : onRetake} className="btn btn-soft w-full">
          {retakeFirst ? "Analyze Anyway" : retake}
        </button>
      </div>
    </Stage>
  );
}

function ScanScreen({ photo, onCancel }: { photo: string | null; onCancel: () => void }) {
  const [progress, setProgress] = useState(0);
  const [step, setStep] = useState(0);

  useEffect(() => {
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const seconds = (now - start) / 1000;
      setProgress(0.92 * (1 - Math.exp(-seconds / 7)));
      setStep(seconds > 6 ? 2 : seconds > 2.5 ? 1 : 0);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const steps = ["Reading your photo", "Separating light from skin", "Scoring clarity"];

  return (
    <Stage title="Analyzing" onClose={onCancel}>
      {photo && <Portrait src={photo} />}
      <div className="mx-auto mt-8 h-1 w-full max-w-[280px] overflow-hidden rounded-full bg-[var(--well)]" aria-hidden="true">
        <div className="h-full w-full origin-left rounded-full bg-[var(--sage)]" style={{ transform: `scaleX(${progress})` }} />
      </div>
      <p role="status" key={step} className="enter display mt-5 text-center text-[24px]">
        {steps[step]}
      </p>
      <p className="mt-2 text-center text-[13px] text-[var(--taupe)]">Your score appears first, then your routine.</p>
    </Stage>
  );
}

/* ------------------------------------------------------------------- home */

function Week({ log }: { log: Log }) {
  return (
    <ul className="grid grid-cols-7 text-center" aria-label="Check-ins over the last seven days">
      {[6, 5, 4, 3, 2, 1, 0].map((n) => {
        const date = daysAgo(n);
        const day = log[dayKey(date)];
        const name = date.toLocaleDateString(undefined, { weekday: "narrow" });
        const full = date.toLocaleDateString(undefined, { weekday: "long" });
        return (
          <li key={n} className="flex flex-col items-center gap-1.5">
            <span className={`text-[11px] ${n === 0 ? "font-bold" : "text-[var(--taupe)]"}`} aria-hidden="true">
              {name}
            </span>
            <svg viewBox="0 0 24 24" className="h-7 w-7" role="img" aria-label={`${full}: morning ${day?.am ? "done" : "not done"}, evening ${day?.pm ? "done" : "not done"}`}>
              <path d="M2 11.25a10 10 0 0 1 20 0z" style={{ fill: day?.am ? "var(--sage)" : "var(--well)" }} />
              <path d="M2 12.75a10 10 0 0 0 20 0z" style={{ fill: day?.pm ? "var(--sage)" : "var(--well)" }} />
            </svg>
          </li>
        );
      })}
    </ul>
  );
}

function Journey({ history, log, onOpen }: { history: Entry[] | null; log: Log; onOpen: (e: Entry) => void }) {
  const latest = history?.[0];
  const comparable = latest ? history!.filter((e) => e.scale === latest.scale) : [];
  const baseline = comparable[comparable.length - 1];
  const delta = latest && baseline.id !== latest.id ? latest.result.clarity_index - baseline.result.clarity_index : null;
  const streak = streakOf(log);

  return (
    <section className="card rise p-5" style={vars({ "--i": 1 })} aria-label="Your skin journey">
      <div className="flex items-center justify-between gap-3">
        <h2 className={overline}>Your skin journey</h2>
        <p
          className={`rounded-full px-3 py-1 text-[12px] font-semibold tabular-nums ${
            streak ? "bg-[var(--sage-wash)] text-[var(--sage)]" : "bg-[var(--well)] text-[var(--taupe)]"
          }`}
        >
          {streak ? `${streak}-day streak` : "No streak yet"}
        </p>
      </div>
      {latest ? (
        <button type="button" onClick={() => onOpen(latest)} className="press mt-3 flex min-h-[72px] w-full items-center gap-4 text-left">
          <span className="display text-[68px]" style={{ color: scoreTone(latest.result.clarity_index) }}>
            {latest.result.clarity_index}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-semibold tabular-nums">
              {delta === null
                ? comparable.length < history!.length
                  ? "New scoring baseline"
                  : "Your baseline"
                : delta === 0
                  ? "Level with your baseline"
                  : `${delta > 0 ? "Up" : "Down"} ${Math.abs(delta)} ${Math.abs(delta) === 1 ? "point" : "points"} from baseline`}
            </span>
            <span className="block text-[12px] text-[var(--taupe)]">Clarity Index on {shortDate(latest.date)}</span>
          </span>
          <Icon d={ICONS.chevron} className="h-4 w-4 shrink-0 text-[var(--taupe)]" />
        </button>
      ) : (
        <p className={`my-4 ${soft}`}>
          {history ? "Your first scan sets the baseline you’ll measure against." : "Loading your scans…"}
        </p>
      )}
      <div className="mt-3 border-t border-[var(--line)] pt-4">
        <Week log={log} />
        <p className="mt-3 text-[12px] text-[var(--taupe)]">
          {noWidow("Top half is your morning, bottom half your evening. One checked step keeps the streak.")}
        </p>
      </div>
    </section>
  );
}

function FilterPanel({ selected, onChange }: { selected: Filter[]; onChange: (f: Filter[]) => void }) {
  const title = selected.length
    ? `Allergens & Safety Filters (${selected.length} on)`
    : "Allergens & Safety Filters";
  return (
    <Disclosure title={title}>
      <ul className="divide-y divide-[var(--line)]">
        {FILTERS.map(([id, hint]) => (
          <li key={id}>
            <label className="flex min-h-[58px] cursor-pointer items-center gap-3 py-2">
              <input
                type="checkbox"
                checked={selected.includes(id)}
                onChange={() =>
                  onChange(selected.includes(id) ? selected.filter((f) => f !== id) : [...selected, id])
                }
                className="h-5 w-5 shrink-0 accent-[var(--sage)]"
              />
              <span>
                <span className="block text-[14px] font-semibold">{id}</span>
                <span className="block text-[12px] leading-snug text-[var(--taupe)]">{hint}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="border-t border-[var(--line)] py-3 text-[12px] text-[var(--taupe)]">
        Filters guide the AI and are not a guarantee. Check every ingredient list.
      </p>
    </Disclosure>
  );
}

/* ---------------------------------------------------------------- history */

function Trend({ history }: { history: Entry[] }) {
  const series = history
    .filter((e) => e.scale === history[0].scale)
    .slice(0, 24)
    .reverse();
  const scores = series.map((e) => e.result.clarity_index);
  const high = Math.min(100, Math.max(40, Math.ceil((Math.max(...scores) + 8) / 10) * 10));
  const low = Math.max(0, Math.min(high - 40, Math.floor((Math.min(...scores) - 8) / 10) * 10));
  const x = (i: number) => (scores.length === 1 ? 172 : 30 + (i * 280) / (scores.length - 1));
  const y = (s: number) => 18 + (1 - (s - low) / (high - low)) * 82;
  const line = scores.map((s, i) => `${i ? "L" : "M"}${x(i)} ${y(s)}`).join(" ");
  const last = scores.length - 1;

  return (
    <figure className="card p-5">
      <figcaption className={overline}>Clarity Index over time</figcaption>
      <svg
        viewBox="0 0 320 112"
        className="mt-3 w-full"
        role="img"
        aria-label={`Scores from oldest to newest: ${scores.join(", ")}`}
      >
        <defs>
          <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--sage)", stopOpacity: 0.18 }} />
            <stop offset="1" style={{ stopColor: "var(--sage)", stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        {[high, low].map((v) => (
          <g key={v}>
            <line x1="30" x2="310" y1={y(v)} y2={y(v)} style={{ stroke: "var(--line)" }} />
            <text x="0" y={y(v) + 3} fontSize="9" style={{ fill: "var(--taupe)" }}>
              {v}
            </text>
          </g>
        ))}
        {scores.length > 1 && (
          <>
            <line x1="30" x2="310" y1={y(scores[0])} y2={y(scores[0])} strokeDasharray="3 4" style={{ stroke: "var(--taupe)" }} opacity="0.5" />
            <path d={`${line} L${x(last)} 100 L${x(0)} 100 Z`} fill="url(#trend-fill)" />
            <path d={line} fill="none" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--sage)" }} />
          </>
        )}
        {scores.map((s, i) => (
          <circle key={series[i].id} cx={x(i)} cy={y(s)} r={i === last ? 4.5 : 2.75} strokeWidth="2" style={{ fill: i === last ? "var(--sage)" : "var(--surface)", stroke: "var(--sage)" }} />
        ))}
        <text x={x(last)} y={y(scores[last]) - 9} textAnchor="end" fontSize="12" fontWeight="600" style={{ fill: "var(--ink)" }}>
          {scores[last]}
        </text>
      </svg>
      <div className="mt-1 flex justify-between pl-[9%] text-[11px] text-[var(--taupe)]">
        <span>{stamp(series[0].date, series.map((e) => e.date))}</span>
        {series.length > 1 && <span>{stamp(series[last].date, series.map((e) => e.date))}</span>}
      </div>
      <p className="mt-2 text-[12px] text-[var(--taupe)]">
        {series.length > 1
          ? "The dashed line is your first score. Lighting can move a score between scans."
          : "Scan again to draw your line."}
      </p>
    </figure>
  );
}

const stepName = (step: AnyStep) => ("step_title" in step ? step.step_title : step.product);
const stepActive = (step: AnyStep) => ("step_title" in step ? step.active_ingredient : step.active);

function RoutineColumn({ steps, against, tag }: { steps: AnyStep[]; against: AnyStep[]; tag: string }) {
  const known = new Set(against.map((s) => stepActive(s).toLowerCase()));
  if (!steps.length) return <p className="text-[12px] text-[var(--taupe)]">No routine saved.</p>;
  return (
    <ol className="space-y-2">
      {steps.map((step, i) => (
        <li key={i} className="well px-3 py-2">
          <p className="text-[13px] font-semibold leading-snug">{stepName(step)}</p>
          <p className="text-[12px] leading-snug text-[var(--taupe)]">{stepActive(step)}</p>
          {against.length > 0 && !known.has(stepActive(step).toLowerCase()) && (
            <p className="mt-1 text-[11px] font-semibold text-[var(--terra-ink)]">{tag}</p>
          )}
        </li>
      ))}
    </ol>
  );
}

function CompareView({
  older,
  newer,
  onOpen,
  onBack,
  onDone,
}: {
  older: Entry;
  newer: Entry;
  onOpen: (e: Entry) => void;
  onBack: () => void;
  onDone: () => void;
}) {
  const comparable = older.scale === newer.scale;
  return (
    <div className="space-y-3">
      <header className="flex items-center justify-between pt-1">
        <h1 className="display text-[34px]">Side by side</h1>
        <button type="button" onClick={onDone} className={quiet}>
          Done
        </button>
      </header>

      <div className="grid grid-cols-2 gap-3">
        {[older, newer].map((entry, i) => (
          <button key={entry.id} type="button" onClick={() => onOpen(entry)} className="card press rise flex flex-col p-4 text-left" style={vars({ "--i": i })}>
            <span className="text-[12px] font-semibold text-[var(--taupe)]">{stamp(entry.date, [older.date, newer.date])}</span>
            <span className="display mt-1 text-[52px]" style={{ color: scoreTone(entry.result.clarity_index) }}>
              {entry.result.clarity_index}
            </span>
            <span className="mt-1 text-[13px] leading-snug">{noWidow(entry.result.headline)}</span>
            <span className="mt-2 text-[11px] leading-snug text-[var(--taupe)]">{entry.goal}</span>
          </button>
        ))}
      </div>

      <section className="card p-4" aria-label="Scores compared">
        {!comparable && (
          <p className={`mb-2 ${soft}`}>These two used different scoring scales, so the change isn’t calculated.</p>
        )}
        <table className="w-full text-center tabular-nums">
          <caption className="sr-only">Older scan on the left, newer scan on the right</caption>
          <tbody className="divide-y divide-[var(--line)]">
            {[["Clarity Index", older.result.clarity_index, newer.result.clarity_index, false] as const,
              ...METRICS.map(([key, name, isRisk]) => [name, older.result.metrics[key].score, newer.result.metrics[key].score, isRisk] as const),
            ].map(([name, before, after, isRisk]) => {
              const change = after - before;
              const better = isRisk ? change < 0 : change > 0;
              return (
                <tr key={name}>
                  <td className="display w-14 py-3 text-[22px]">{before}</td>
                  <th scope="row" className="py-3 text-[12px] font-medium text-[var(--taupe)]">
                    {name}
                    {comparable && (
                      <span className={`block text-[12px] font-semibold ${change === 0 ? "" : better ? "text-[var(--sage)]" : "text-[var(--terra-ink)]"}`}>
                        {change === 0 ? "No change" : `${signed(change)}, ${better ? "better" : "worse"}`}
                      </span>
                    )}
                  </th>
                  <td className="display w-14 py-3 text-[22px]">{after}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {(["am_routine", "pm_routine"] as const).map((slot) => (
        <section key={slot} className="card p-4">
          <h2 className="mb-3 text-[15px] font-semibold">{slot === "am_routine" ? "Morning routines" : "Evening routines"}</h2>
          <div className="grid grid-cols-2 items-start gap-3">
            <RoutineColumn steps={older.result[slot]} against={newer.result[slot]} tag="Since dropped" />
            <RoutineColumn steps={newer.result[slot]} against={older.result[slot]} tag="New" />
          </div>
        </section>
      ))}

      <button type="button" onClick={onBack} className="btn btn-soft w-full">
        Pick Two Other Scans
      </button>
    </div>
  );
}

function HistoryView({
  history,
  onOpen,
  onClear,
}: {
  history: Entry[];
  onOpen: (e: Entry) => void;
  onClear: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picks, setPicks] = useState<string[]>([]);

  const chosen = history.filter((e) => picks.includes(e.id));
  if (picking && chosen.length === 2) {
    return (
      <CompareView
        newer={chosen[0]}
        older={chosen[1]}
        onOpen={onOpen}
        onBack={() => setPicks([])}
        onDone={() => {
          setPicks([]);
          setPicking(false);
        }}
      />
    );
  }

  function choose(entry: Entry) {
    if (!picking) return onOpen(entry);
    setPicks((current) =>
      current.includes(entry.id) ? current.filter((id) => id !== entry.id) : [...current, entry.id].slice(-2),
    );
    if (picks.length === 1 && !picks.includes(entry.id)) window.scrollTo(0, 0);
  }

  return (
    <div className="space-y-3">
      <header className="flex items-center justify-between pt-1">
        <h1 className="display text-[34px]">History</h1>
        {history.length > 1 && (
          <button
            type="button"
            onClick={() => {
              setPicking(!picking);
              setPicks([]);
            }}
            className={quiet}
          >
            {picking ? "Cancel" : "Compare Scans"}
          </button>
        )}
      </header>

      {history.length === 0 ? (
        <p className={`card p-5 ${soft}`}>No scans saved on this device yet. Your first one will appear here.</p>
      ) : (
        <>
          <Trend history={history} />
          {picking && (
            <p role="status" className="enter rounded-2xl bg-[var(--sage-wash)] px-4 py-3 text-[14px] font-semibold text-[var(--sage)]">
              {picks.length ? "Now tap one more scan." : "Tap any two scans to compare."}
            </p>
          )}
          <ul className="card divide-y divide-[var(--line)] overflow-hidden">
            {history.map((entry, i) => {
              const previous = history[i + 1];
              const picked = picks.includes(entry.id);
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => choose(entry)}
                    aria-pressed={picking ? picked : undefined}
                    className="flex min-h-[76px] w-full items-center gap-3 px-4 py-3 text-left active:bg-[var(--well)]"
                  >
                    <span className="display w-12 shrink-0 text-[32px]" style={{ color: scoreTone(entry.result.clarity_index) }}>
                      {entry.result.clarity_index}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold">{entry.result.headline}</span>
                      <span className="block text-[12px] tabular-nums text-[var(--taupe)]">
                        {longDate(entry.date)}
                        {previous &&
                          previous.scale === entry.scale &&
                          `, ${signed(entry.result.clarity_index - previous.result.clarity_index)} pts`}
                      </span>
                    </span>
                    {picking ? (
                      <span
                        aria-hidden="true"
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[13px] ${
                          picked ? "border-[var(--sage)] bg-[var(--sage)] text-[var(--surface)]" : "border-[var(--line)]"
                        }`}
                      >
                        {picked ? "✓" : ""}
                      </span>
                    ) : (
                      <Icon d={ICONS.chevron} className="h-4 w-4 shrink-0 text-[var(--taupe)]" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {confirming ? (
            <div className="card enter p-4">
              <p className="text-[14px] leading-relaxed">
                Delete all saved scans, checkmarks, streak and settings from this device? This can’t be undone.
              </p>
              <div className="mt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setConfirming(false)} className={quiet}>
                  Keep
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClear();
                    setConfirming(false);
                  }}
                  className="press min-h-[44px] px-3 text-[14px] font-semibold text-[var(--terra-ink)]"
                >
                  Delete All
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className={`${quiet} w-full`}>
              Clear history
            </button>
          )}
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- results */

function Hero({ entry, photo, covered }: { entry: Entry; photo: string | null; covered: boolean }) {
  const { result } = entry;
  return (
    <section className="card rise p-5">
      <div className="flex items-center gap-3">
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo}
            alt="Your selfie"
            width={56}
            height={70}
            className="h-[70px] w-14 rounded-2xl object-cover"
            style={{ viewTransitionName: covered ? "none" : "selfie" } as CSSProperties}
          />
        )}
        <div className="min-w-0">
          <p className="text-[15px] font-semibold" style={{ color: scoreTone(result.clarity_index) }}>
            {TIER_LABEL[tierOf(result)]}
          </p>
          <p className="text-[13px] leading-snug text-[var(--taupe)]">{entry.goal}</p>
          <p className="text-[13px] leading-snug text-[var(--taupe)]">{entry.skinFeel} skin</p>
        </div>
      </div>

      <div className="mt-3 flex justify-center">
        <CountingRing score={result.clarity_index} />
      </div>
      <h1 className="display mt-4 text-center text-[28px]">{noWidow(result.headline)}</h1>

      <ul className="mt-6 space-y-3.5">
        {METRICS.map(([key, name, isRisk], i) => {
          const score = result.metrics[key].score;
          const good = onTrack(score, isRisk);
          return (
            <li key={key}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] font-semibold">
                  {name}
                  {isRisk && <span className="font-normal text-[var(--taupe)]"> (lower is better)</span>}
                </span>
                <span className="display text-[20px]">
                  {score}
                  <span className="sr-only">{good ? ", on track" : ", focus area"}</span>
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--well)]" aria-hidden="true">
                <div
                  className="grow h-full rounded-full"
                  style={vars({ width: `${score}%`, background: good ? "var(--sage)" : "var(--terra)", "--i": i })}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-[12px] text-[var(--taupe)]">Sage is on track. Terracotta is worth your attention.</p>
    </section>
  );
}

function RefineCard({
  questions,
  onSubmit,
}: {
  questions: Question[];
  onSubmit: (answers: Answer[]) => void;
}) {
  const [picked, setPicked] = useState<Record<number, string>>({});
  const answers = questions.flatMap((q, i) => (picked[i] ? [{ question: q.question, answer: picked[i] }] : []));
  return (
    <section className="card rise space-y-5 p-5" style={vars({ "--i": 1 })} aria-label="Clarify and recalculate">
      <div>
        <h2 className={heading}>Help us read it right</h2>
        <p className={`mt-1 ${soft}`}>A photo can’t tell everything. Answer what you can.</p>
      </div>
      {questions.map((q, i) => (
        <fieldset key={q.question}>
          <legend className="text-[14px] font-semibold leading-snug">{noWidow(q.question)}</legend>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {q.options.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={picked[i] === option}
                onClick={() => setPicked({ ...picked, [i]: option })}
                className={`press min-h-[44px] rounded-full border px-4 text-[13px] font-semibold ${
                  picked[i] === option
                    ? "border-[var(--sage)] bg-[var(--sage)] text-[var(--surface)]"
                    : "border-[var(--line)] bg-[var(--surface)]"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <button type="button" disabled={!answers.length} onClick={() => onSubmit(answers)} className="btn btn-ink w-full">
        Update Score & Routine
      </button>
    </section>
  );
}

function ReadNotes({ result }: { result: StoredResult }) {
  const features = result.natural_features ?? [];
  if (!result.photo_note && !features.length && !result.see_professional) return null;
  return (
    <section className="card space-y-3 p-5" aria-label="About this read">
      {result.see_professional && (
        <p className="rounded-2xl bg-[var(--terra-wash)] p-4 text-[14px] font-medium leading-relaxed text-[var(--terra-ink)]">
          {noWidow(result.see_professional)}
        </p>
      )}
      {result.photo_note && (
        <p className={soft}>
          <span className="font-semibold text-[var(--ink)]">About this photo. </span>
          {noWidow(result.photo_note)}
        </p>
      )}
      {features.length > 0 && (
        <p className={soft}>
          <span className="font-semibold text-[var(--sage)]">Not counted against you: </span>
          {features.join(", ")}.
        </p>
      )}
    </section>
  );
}

function FaceMap({
  result,
  selected,
  onSelect,
}: {
  result: StoredResult;
  selected: ZoneKey;
  onSelect: (key: ZoneKey) => void;
}) {
  return (
    <svg viewBox="0 0 200 244" className="mx-auto mt-2 block w-full max-w-[236px]" aria-hidden="true">
      <path
        d="M100 18 C148 18 166 56 165 100 C165 128 163 147 156 167 C147 193 124 227 100 228 C76 227 53 193 44 167 C37 147 35 128 35 100 C34 56 52 18 100 18 Z"
        style={{ fill: "var(--surface)" }}
      />
      {ZONES.map(([key]) => {
        const status = zoneStatus(result, key);
        const active = key === selected;
        return ZONE_PATHS[key].map((d, i) => (
          <path
            key={`${key}-${i}`}
            d={d}
            onClick={() => onSelect(key)}
            className="zone"
            strokeWidth="1.2"
            strokeDasharray={status === "hidden" ? "3 3" : undefined}
            fillOpacity={status === "hidden" ? (active ? 0.14 : 0.03) : active ? 0.42 : 0.12}
            strokeOpacity={active ? 1 : status === "hidden" ? 0.55 : 0.3}
            style={{ fill: STATUS_STYLE[status].color, stroke: STATUS_STYLE[status].color }}
          />
        ));
      })}
      <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.1" style={{ stroke: "var(--ink)", pointerEvents: "none" }}>
        <path d="M100 18 C148 18 166 56 165 100 C165 128 163 147 156 167 C147 193 124 227 100 228 C76 227 53 193 44 167 C37 147 35 128 35 100 C34 56 52 18 100 18 Z" opacity="0.55" />
        <path d="M36 108 C27 104 25 122 31 134 C34 141 38 142 41 140 M164 108 C173 104 175 122 169 134 C166 141 162 142 159 140" opacity="0.4" />
        <path d="M59 97 C67 90 79 89 89 95 M111 95 C121 89 133 90 141 97" opacity="0.6" />
        <path d="M62 108 C69 101 80 101 87 108 C80 113 69 113 62 108 Z M113 108 C120 101 131 101 138 108 C131 113 120 113 113 108 Z" opacity="0.6" />
        <circle cx="74.5" cy="107" r="2.6" opacity="0.5" />
        <circle cx="125.5" cy="107" r="2.6" opacity="0.5" />
        <path d="M97 104 C96 120 92 134 89 143 C93 148 96 147 100 150 C104 147 107 148 111 143" opacity="0.45" />
        <path d="M80 179 C87 176 93 172 100 176 C107 172 113 176 120 179 C113 186 107 189 100 189 C93 189 87 186 80 179 Z M80 179 C91 181 109 181 120 179" opacity="0.55" />
      </g>
    </svg>
  );
}

function ZoneExplorer({ result }: { result: StoredResult }) {
  const first = ZONES.find(([key]) => zoneStatus(result, key) === "focus")?.[0] ?? "forehead_tzone";
  const [selected, setSelected] = useState<ZoneKey>(first);
  const zone = result.zone_analysis![selected];
  const status = zoneStatus(result, selected);
  const name = ZONES.find(([key]) => key === selected)![1];

  return (
    <section className="card p-5" aria-label="Facial zone map">
      <h2 className={heading}>Zone by zone</h2>
      <p className={`mt-1 ${soft}`}>Tap the face or a zone name.</p>
      <FaceMap result={result} selected={selected} onSelect={setSelected} />
      <div className="mt-3 grid grid-cols-2 gap-2">
        {ZONES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === selected}
            onClick={() => setSelected(key)}
            className={`press flex min-h-[48px] items-center gap-2 rounded-2xl border px-3 text-left text-[12.5px] font-semibold leading-tight ${
              key === selected ? "border-[var(--ink)]" : "border-[var(--line)]"
            }`}
          >
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_STYLE[zoneStatus(result, key)].color }} />
            <span>{keepWords(label)}</span>
          </button>
        ))}
      </div>
      <div key={selected} className="well enter mt-3 p-4" aria-live="polite">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-[15px] font-semibold">{name}</h3>
          <span className="shrink-0 text-[12px] font-semibold" style={{ color: status === "focus" ? "var(--terra-ink)" : STATUS_STYLE[status].color }}>
            {STATUS_STYLE[status].word}
          </span>
        </div>
        <p className={`mt-1.5 ${soft}`}>{noWidow(zone.observation)}</p>
        <p className="mt-2 text-[14px] leading-relaxed">
          <span className="font-semibold text-[var(--sage)]">Care: </span>
          {noWidow(zone.care_note)}
        </p>
      </div>
    </section>
  );
}

function Since({ data }: { data: ProgressComparison }) {
  const changes: [string, number][] = [
    ["Clarity", data.clarity_delta],
    ...METRICS.map(([key, name]) => [name, data.metric_deltas[key]] as [string, number]),
  ];
  return (
    <section className="card space-y-3 p-5" aria-label="Since your last scan">
      <h2 className={overline}>Since your scan on {shortDate(data.previous_date)}</h2>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-1">
        {changes.map(([name, delta]) => (
          <div key={name} className="flex justify-between gap-2 text-[13px]">
            <dt className="text-[var(--taupe)]">{name}</dt>
            <dd className="font-semibold tabular-nums">{signed(delta)}</dd>
          </div>
        ))}
      </dl>
      {data.summary && <p className="text-[14px] leading-relaxed">{noWidow(data.summary)}</p>}
      {data.notes.length > 0 && (
        <ul className={`list-disc space-y-1 pl-5 ${soft}`}>
          {data.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      <p className="text-[12px] text-[var(--taupe)]">Compares scores and notes, not the photos. Small changes can be lighting.</p>
    </section>
  );
}

function StepCard({
  step,
  number,
  budget,
  checked,
  onToggle,
}: {
  step: AnyStep;
  number: number;
  budget?: Budget;
  checked: boolean;
  onToggle: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailed = "step_title" in step ? step : null;
  const title = stepName(step);
  const usage = "step_title" in step ? step.usage || firstSentence(step.application_protocol) : step.how;

  return (
    <li className="card rise overflow-hidden" style={vars({ "--i": number - 1 })}>
      <div className="flex gap-3 p-4">
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={`Step ${number} done today: ${title}`}
          onClick={onToggle}
          className="press -m-1.5 flex h-12 w-12 shrink-0 items-center justify-center"
        >
          <span
            className={`relative flex h-9 w-9 items-center justify-center rounded-full border text-[13px] font-semibold tabular-nums ${
              checked ? "border-[var(--sage)] bg-[var(--sage)]" : "border-[var(--line)] bg-[var(--surface)]"
            }`}
          >
            <span className={checked ? "opacity-0" : ""}>{number}</span>
            <svg viewBox="0 0 24 24" className="absolute h-5 w-5" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--surface)" }} aria-hidden="true">
              <path className="draw" d="M5 12.5 10 17l9-10" />
            </svg>
          </span>
        </button>
        <div className="min-w-0 flex-1">
          {detailed && <p className="text-[12px] text-[var(--taupe)]">{detailed.vehicle_type}</p>}
          <h3 className={`text-[16px] font-semibold leading-snug ${checked ? "text-[var(--sage)]" : ""}`}>{title}</h3>
          <p className="mt-2 inline-block rounded-full bg-[var(--sage-wash)] px-2.5 py-1 text-[12px] font-semibold leading-snug text-[var(--sage)]">
            {stepActive(step)}
          </p>
          <p className="mt-2 text-[14px] leading-relaxed">{noWidow(usage)}</p>
        </div>
      </div>
      {detailed && (
        <>
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            className="flex min-h-[48px] w-full items-center justify-between border-t border-[var(--line)] px-4 text-[13px] font-semibold text-[var(--taupe)] active:bg-[var(--well)]"
          >
            Formula & Science Details
            <Icon d={ICONS.down} className={`thumb h-4 w-4 ${expanded ? "rotate-180" : ""}`} />
          </button>
          {expanded && (
            <div className="enter space-y-3 px-4 pb-4">
              <Field title="Mechanism of action">{detailed.mechanism}</Field>
              <Field title="Application rules">{detailed.application_protocol}</Field>
              {detailed.example_products.length > 0 && (
                <div>
                  <h4 className="text-[12px] font-semibold text-[var(--sage)]">
                    {budget ? `${budget} examples` : "Examples"}
                  </h4>
                  <ul className="mt-0.5 space-y-0.5 text-[14px] leading-relaxed">
                    {detailed.example_products.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[12px] text-[var(--taupe)]">
                    AI-suggested and not verified. Formulas change, so check the label.
                  </p>
                </div>
              )}
              <Field title="Irritation guardrail">{detailed.irritation_guardrail}</Field>
            </div>
          )}
        </>
      )}
    </li>
  );
}

function AvoidList({ result, reading }: { result: StoredResult; reading: boolean }) {
  return (
    <div className="space-y-3">
      <section className="card enter divide-y divide-[var(--line)] px-5">
        <h3 className="py-3.5 text-[15px] font-semibold">Habits to stop</h3>
        {result.stop_doing.length === 0 && (
          <p className={`py-4 ${soft}`}>{reading ? "Still reading your photo…" : "Nothing stood out. Keep doing what works."}</p>
        )}
        {result.stop_doing.map((s, i) => (
          <div key={i} className="py-4">
            <h4 className="text-[14px] font-semibold">{noWidow(s.habit)}</h4>
            <p className={`mt-1 ${soft}`}>{noWidow(s.why)}</p>
            <p className="mt-2 text-[14px] leading-relaxed">
              <span className="font-semibold text-[var(--sage)]">Instead: </span>
              {noWidow(s.instead)}
            </p>
          </div>
        ))}
      </section>
      {!!result.avoid_ingredients?.length && (
        <section className="card enter divide-y divide-[var(--line)] px-5">
          <h3 className="py-3.5 text-[15px] font-semibold">Ingredients to avoid</h3>
          {result.avoid_ingredients.map((a, i) => (
            <div key={i} className="py-3.5">
              <h4 className="text-[14px] font-semibold text-[var(--terra-ink)]">{a.ingredient}</h4>
              <p className={`mt-1 ${soft}`}>{noWidow(a.why)}</p>
            </div>
          ))}
        </section>
      )}
      {!!result.clash_rules?.length && (
        <section className="card enter divide-y divide-[var(--line)] px-5">
          <h3 className="py-3.5 text-[15px] font-semibold">Don’t combine</h3>
          {result.clash_rules.map((c, i) => (
            <div key={i} className="py-3.5">
              <h4 className="text-[14px] font-semibold text-[var(--terra-ink)]">{noWidow(c.combination)}</h4>
              <p className={`mt-1 ${soft}`}>{noWidow(c.why)}</p>
              <p className="mt-1 text-[14px] leading-relaxed">
                <span className="font-semibold text-[var(--sage)]">Instead: </span>
                {noWidow(c.instead)}
              </p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function Protocol({
  result,
  budget,
  done,
  streak,
  planning,
  reading,
  failed,
  onRetry,
  onToggle,
}: {
  result: StoredResult;
  budget?: Budget;
  done: string[];
  streak: number;
  planning: boolean;
  reading: boolean;
  failed: boolean;
  onRetry?: () => void;
  onToggle: (key: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("am");
  const keys = (slot: Slot) => (slot === "am" ? result.am_routine : result.pm_routine).map((_, i) => `${slot}-${i}`);
  const relevant = tab === "avoid" ? [...keys("am"), ...keys("pm")] : keys(tab);
  const completed = relevant.filter((k) => done.includes(k)).length;
  const ratio = relevant.length ? completed / relevant.length : 0;
  const scope = tab === "am" ? "Morning" : tab === "pm" ? "Evening" : "Today";

  return (
    <section aria-label="Your protocol">
      <h2 className={`${heading} mb-3 px-1`}>Your protocol</h2>
      <div className="frost sticky top-[calc(env(safe-area-inset-top)+0.5rem)] z-10 rounded-[22px] border border-[var(--line)] p-1.5 shadow-[0_12px_28px_-14px_rgba(28,25,23,0.3)]">
        <Segmented<Tab>
          label="Routine"
          options={[
            ["am", "AM Protocol"],
            ["pm", "PM Protocol"],
            ["avoid", "Avoid"],
          ]}
          value={tab}
          onChange={setTab}
        />
        <div className="flex items-center gap-3 px-2.5 pb-1 pt-2">
          <div
            role="progressbar"
            aria-label={`${scope} progress`}
            aria-valuemin={0}
            aria-valuemax={relevant.length}
            aria-valuenow={completed}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--well)]"
          >
            <div className="fill h-full w-full rounded-full bg-[var(--sage)]" style={{ transform: `scaleX(${ratio})` }} />
          </div>
          <p className="shrink-0 text-[12px] font-semibold tabular-nums">
            {completed} of {relevant.length}
          </p>
        </div>
      </div>

      <p role="status" className="my-3 px-1 text-[13px] text-[var(--taupe)]">
        {relevant.length > 0 && completed === relevant.length
          ? `${scope} complete. ${streak}-day streak.`
          : streak
            ? `${streak}-day streak. Check off steps as you go.`
            : "Check off a step to start your streak."}
      </p>

      {planning && !result.am_routine.length && tab !== "avoid" && (
        <div role="status" className="space-y-2">
          <p className="sr-only">Writing your routine</p>
          {[0, 1, 2].map((i) => (
            <div key={i} className="card breathe flex gap-3 p-4" aria-hidden="true">
              <span className="h-9 w-9 rounded-full bg-[var(--well)]" />
              <span className="flex-1 space-y-2 py-1">
                <span className="block h-3 w-1/3 rounded-full bg-[var(--well)]" />
                <span className="block h-3 w-3/4 rounded-full bg-[var(--well)]" />
              </span>
            </div>
          ))}
        </div>
      )}
      {!planning && !failed && !result.am_routine.length && tab !== "avoid" && (
        <div className={`card p-5 text-center ${soft}`}>
          <p>The routine for this scan didn’t finish.</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className="press min-h-[44px] font-semibold text-[var(--sage)]">
              Try again
            </button>
          )}
        </div>
      )}

      <div key={tab}>
        {tab === "avoid" ? (
          <AvoidList result={result} reading={reading} />
        ) : (
          <ol className="space-y-2.5">
            {(tab === "am" ? result.am_routine : result.pm_routine).map((step, i) => (
              <StepCard
                key={`${tab}-${i}`}
                step={step}
                number={i + 1}
                budget={budget}
                checked={done.includes(`${tab}-${i}`)}
                onToggle={() => onToggle(`${tab}-${i}`)}
              />
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

function ShareSection({ entry, photo }: { entry: Entry; photo: string | null }) {
  const [includePhoto, setIncludePhoto] = useState(false);
  const [card, setCard] = useState<{ file: File; url: string; withPhoto: boolean } | null>(null);
  const [message, setMessage] = useState("");
  const urlRef = useRef("");
  const selfie = includePhoto ? photo : null;
  const ready = card?.withPhoto === Boolean(selfie);

  useEffect(() => {
    let live = true;
    drawShareCard(entry, selfie).then(
      (file) => {
        if (!live) return;
        const url = URL.createObjectURL(file);
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = url;
        setCard({ file, url, withPhoto: Boolean(selfie) });
      },
      () => live && setMessage("This browser could not create the image."),
    );
    return () => {
      live = false;
    };
  }, [entry, selfie]);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  async function share() {
    if (!card || !ready) return;
    setMessage("");
    const touch = window.matchMedia("(pointer: coarse)").matches;
    if (touch && navigator.canShare?.({ files: [card.file] })) {
      try {
        await navigator.share({ files: [card.file] });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    downloadFile(card.file);
    setMessage("Image downloaded.");
  }

  return (
    <section id="share" className="card scroll-mt-4 p-5" aria-label="Share card">
      <h2 className={heading}>Share card</h2>
      <div className="mt-4 flex items-center gap-4">
        <div className="aspect-[4/5] w-[128px] shrink-0 overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--well)]">
          {card && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={card.url} alt="Preview of your share card" className="h-full w-full object-cover" />
          )}
        </div>
        <div className="min-w-0">
          <label className={`flex min-h-[44px] items-center gap-3 text-[14px] font-semibold ${photo ? "cursor-pointer" : "opacity-50"}`}>
            <input
              type="checkbox"
              checked={includePhoto}
              disabled={!photo}
              onChange={() => setIncludePhoto(!includePhoto)}
              className="h-5 w-5 shrink-0 accent-[var(--sage)]"
            />
            Include my selfie
          </label>
          <p className="mt-1 text-[12px] leading-snug text-[var(--taupe)]">
            {photo
              ? "Off by default. It appears only on the image you choose to share."
              : "Photos aren’t saved, so this is only available right after a scan."}
          </p>
        </div>
      </div>
      <button type="button" onClick={share} disabled={!ready} className="btn btn-ink mt-4 w-full">
        <Icon d={ICONS.share} />
        Share Card
      </button>
      {message && (
        <p role="status" className="mt-2 text-center text-[13px] text-[var(--taupe)]">
          {message}
        </p>
      )}
    </section>
  );
}

function Deeper({ entry }: { entry: Entry }) {
  const { result } = entry;
  const profile = result.skin_profile_summary;
  const roadmap: Record<string, Phase> | undefined = result.roadmap;
  const clear = tierOf(result) === "clear";
  return (
    <>
      <Disclosure title="Skin profile">
        <div className="space-y-4 py-4">
          {profile && (
            <>
              <Field title="Apparent skin type">{profile.apparent_skin_type}</Field>
              <Field title="Barrier status">{profile.barrier_status}</Field>
              <Field title="Tone considerations">{profile.tone_considerations}</Field>
              <Field title="Likely contributors">{profile.root_causes}</Field>
            </>
          )}
          {METRICS.map(([key, name]) => (
            <Field key={key} title={name}>
              {result.metrics[key].observation}
            </Field>
          ))}
        </div>
      </Disclosure>

      {(roadmap || !!result.timeline?.length) && (
        <Disclosure title={roadmap ? `8-Week ${clear ? "Maintenance" : "Transformation"} Roadmap` : "What to expect"}>
          <ol className="divide-y divide-[var(--line)]">
            {roadmap
              ? PHASES.map(([key, when, name, upkeep]) => (
                  <li key={key} className="space-y-2 py-4">
                    <h3 className="text-[15px] font-semibold">{when}</h3>
                    <p className="!mt-0 text-[13px] text-[var(--taupe)]">{clear ? upkeep : name}</p>
                    <Field title="Expect">{roadmap[key].expect}</Field>
                    <Field title="Do">{roadmap[key].do_this}</Field>
                    <Field title="Watch for">{roadmap[key].watch_for}</Field>
                  </li>
                ))
              : result.timeline?.map((t, i) => (
                  <li key={i} className="py-3">
                    <Field title={t.weeks}>{t.expect}</Field>
                  </li>
                ))}
          </ol>
        </Disclosure>
      )}

      {!!result.lifestyle_factors?.length && (
        <Disclosure title="Daily Lifestyle & Habit Protocol">
          <ul className="divide-y divide-[var(--line)]">
            {result.lifestyle_factors.map((f, i) => (
              <li key={i} className="py-3.5">
                <h3 className="text-[15px] font-semibold">{f.title}</h3>
                <p className="mt-1 text-[14px] leading-relaxed">{noWidow(f.action)}</p>
                <p className={`mt-1 ${soft}`}>{noWidow(f.why)}</p>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}

      <Notes
        items={[
          ...(entry.filters?.length ? [`Filters used: ${entry.filters.join(", ")}.`] : []),
          ...result.cautions,
        ]}
      />
    </>
  );
}

function ResultView({
  entry,
  photo,
  saved,
  done,
  streak,
  covered,
  planning,
  reading,
  problem,
  onRefine,
  onRetry,
  onToggle,
  onBack,
}: {
  entry: Entry;
  photo: string | null;
  saved: boolean;
  done: string[];
  streak: number;
  covered: boolean;
  planning: boolean;
  reading: boolean;
  problem: string;
  onRefine: (answers: Answer[]) => void;
  onRetry: () => void;
  onToggle: (key: string) => void;
  onBack: () => void;
}) {
  const { result } = entry;

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between">
        <button type="button" onClick={onBack} aria-label="Back" className="press card flex h-11 w-11 items-center justify-center !rounded-full">
          <Icon d={ICONS.back} className="h-5 w-5 -translate-x-px" />
        </button>
        <p className="text-[14px] font-semibold">{longDate(entry.date)}</p>
        <button
          type="button"
          aria-label="Go to share card"
          onClick={() => document.getElementById("share")?.scrollIntoView({ behavior: "smooth" })}
          className="press card flex h-11 w-11 items-center justify-center !rounded-full"
        >
          <Icon d={ICONS.share} />
        </button>
      </header>

      {!saved && (
        <p role="alert" className="card p-4 text-[14px]">
          This result couldn’t be saved on this device. Share or download the card before you leave.
        </p>
      )}

      <Hero entry={entry} photo={photo} covered={covered} />

      {problem && (
        <div role="alert" className="rounded-3xl bg-[var(--terra-wash)] p-4 text-[14px] text-[var(--terra-ink)]">
          <p>{problem}</p>
          {photo && (
            <button type="button" onClick={onRetry} className="press min-h-[44px] font-semibold underline">
              Try again
            </button>
          )}
        </div>
      )}

      {entry.answers?.length ? (
        <section className="card p-5" aria-label="Your answers">
          <h2 className="text-[15px] font-semibold">
            Updated with your answers
            {entry.before !== undefined && `: ${entry.before} → ${result.clarity_index}`}
          </h2>
          <ul className={`mt-2 space-y-1 ${soft}`}>
            {entry.answers.map((a) => (
              <li key={a.question}>
                {a.question} <span className="font-semibold text-[var(--ink)]">{a.answer}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : photo && result.clarifying_questions?.length ? (
        <RefineCard questions={result.clarifying_questions} onSubmit={onRefine} />
      ) : null}

      <ReadNotes result={result} />

      {result.zone_analysis ? (
        <ZoneExplorer result={result} />
      ) : reading ? (
        <p role="status" className={`card breathe p-5 text-center ${soft}`}>
          Mapping your zones…
        </p>
      ) : null}

      {result.progress_comparison && <Since data={result.progress_comparison} />}

      <Protocol
        result={result}
        budget={entry.budget}
        done={done}
        streak={streak}
        planning={planning}
        reading={reading}
        failed={Boolean(problem)}
        onRetry={photo ? onRetry : undefined}
        onToggle={onToggle}
      />

      <ShareSection entry={entry} photo={photo} />

      <Deeper entry={entry} />
    </div>
  );
}

/* ------------------------------------------------------------------- page */

export default function Page() {
  const [context, setContext] = useState<Context>(DEFAULT_CONTEXT);
  const [view, setView] = useState<View>("scan");
  const [status, setStatus] = useState<Status>("idle");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [history, setHistory] = useState<Entry[] | null>(null);
  const [checks, setChecks] = useState<Checks>({ day: "", done: {} });
  const [log, setLog] = useState<Log>({});
  const [open, setOpen] = useState<{ entry: Entry; saved: boolean } | null>(null);
  const [planningId, setPlanningId] = useState("");
  const [readingId, setReadingId] = useState("");
  const [problem, setProblem] = useState<{ id: string; text: string }>({ id: "", text: "" });
  const [error, setError] = useState("");
  const photos = useRef(new Map<string, Shot>());
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const runRef = useRef(0);
  const covered = status !== "idle";

  useEffect(() => {
    const sync = () => {
      const current = loadChecks();
      let streaks = loadLog();
      for (const slot of ["am", "pm"] as const) {
        const checked = Object.values(current.done).some((list) => list.some((k) => k.startsWith(slot)));
        if (checked && !streaks[dayKey(new Date())]?.[slot]) {
          streaks = checkIn(streaks, current, slot);
          write(STREAK_KEY, streaks);
        }
      }
      setLog(streaks);
      setChecks(current);
      setHistory(loadHistory());
      setContext(loadPrefs());
    };
    sync();
    window.addEventListener("storage", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("storage", sync);
      document.removeEventListener("visibilitychange", sync);
      requestRef.current?.abort();
    };
  }, []);

  function choose(patch: Partial<Context>) {
    const next = { ...context, ...patch };
    setContext(next);
    write(PREFS_KEY, next);
  }

  function save(entry: Entry, isNew: boolean): boolean {
    const stored = loadHistory();
    const exists = stored.some((e) => e.id === entry.id);
    if (!exists && !isNew) return false;
    const next = exists
      ? stored.map((e) => (e.id === entry.id ? entry : e))
      : [entry, ...stored].slice(0, HISTORY_LIMIT);
    const saved = write(HISTORY_KEY, next);
    setHistory(saved ? next : [entry, ...stored.filter((e) => e.id !== entry.id)]);
    setOpen((current) => (current?.entry.id === entry.id ? { entry, saved } : current));
    return saved;
  }

  function resetChecks(id: string) {
    const current = loadChecks();
    delete current.done[id];
    write(CHECKS_KEY, current);
    setChecks(current);
  }

  async function scan(shot: Shot, base?: Entry, answers: Answer[] = []) {
    const run = ++runRef.current;
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    if (base) setDraft(null);
    setStatus("scanning");
    setError("");
    setProblem({ id: "", text: "" });

    const settings: Context = base
      ? {
          goal: base.goal as Goal,
          skinFeel: base.skinFeel as SkinFeel,
          routine: base.routine as Routine,
          budget: base.budget ?? context.budget,
          filters: base.filters ?? context.filters,
        }
      : context;
    const id = base?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const date = base?.date ?? new Date().toISOString();
    const previous = loadHistory().find((e) => e.scale === SCALE && e.id !== id && e.date < date);
    let entry: Entry | null = null;

    function reveal(result: StoredResult) {
      const first: Entry = {
        ...settings,
        id,
        date,
        scale: SCALE,
        quality: shot.quality,
        answers: answers.length ? answers : base?.answers,
        before: answers.length ? base?.result.clarity_index : base?.before,
        result,
      };
      if (!isEntry(first)) throw new Error("The analysis was incomplete. Please try again.");
      entry = first;
      photos.current.set(id, shot);
      const saved = save(first, !base);
      void morph(() => {
        setOpen({ entry: entry ?? first, saved });
        setDraft(null);
        setPlanningId(id);
        setStatus("idle");
      });
      window.scrollTo(0, 0);
    }

    function update(patch: Partial<ScanResult>) {
      if (!entry) return;
      entry = { ...entry, result: { ...entry.result, ...patch } };
      save(entry, false);
    }

    function handle(event: ScanEvent) {
      if (run !== runRef.current) return;
      const empty = { cautions: [], am_routine: [], pm_routine: [] };
      switch (event.type) {
        case "preview":
          if (base || entry) return;
          setReadingId(id);
          reveal({ ...event.data, ...empty, stop_doing: [], see_professional: "" });
          return;
        case "assessment": {
          const data: Assessment = event.data;
          setReadingId("");
          if (entry) update(data);
          else reveal({ ...data, ...empty });
          return;
        }
        case "routine":
          if (base && entry) resetChecks(id);
          update(event.data);
          return;
        case "guide":
          update(event.data);
          return;
        case "comparison":
          update({ progress_comparison: event.data });
          return;
        case "error":
          if (!entry) throw new Error(event.message);
          setProblem({ id, text: event.message });
      }
    }

    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          image: shot.dataUrl.split(",")[1],
          quality: shot.quality,
          ...settings,
          previous: summarize(previous),
          refine: base?.result.tier && {
            answers: answers.length ? answers : (base.answers ?? []),
            prior: {
              tier: base.result.tier,
              clarity_index: base.result.clarity_index,
              concerns: base.result.concerns?.map((c) => `${c.zone}: ${c.finding}`) ?? [],
            },
          },
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Analysis failed. Please try again.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const text of lines) if (text) handle(JSON.parse(text) as ScanEvent);
        if (done) break;
      }
      if (!entry) throw new Error("The connection dropped. Please try again.");
    } catch (e) {
      if (controller.signal.aborted || run !== runRef.current) return;
      const message =
        e instanceof TypeError ? "Network error. Check your connection and retry." : (e as Error).message;
      if (entry || base) setProblem({ id, text: message });
      else setError(message);
    } finally {
      const latest = entry as Entry | null;
      if (base?.result.am_routine.length && latest && !latest.result.am_routine.length) save(base, false);
      if (run === runRef.current) {
        setPlanningId("");
        setReadingId("");
        setStatus("idle");
      }
    }
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>, source: Source) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const run = ++runRef.current;
    requestRef.current?.abort();
    setDraft(null);
    setError("");
    setStatus("preparing");
    try {
      const shot = await prepare(file);
      if (run !== runRef.current) return;
      setDraft({ ...shot, source });
      setStatus("review");
    } catch {
      if (run !== runRef.current) return;
      setError("That file could not be read. Try a JPEG, PNG or HEIC photo.");
      setStatus("idle");
    }
  }

  function cancelScan() {
    runRef.current++;
    requestRef.current?.abort();
    setPlanningId("");
    setReadingId("");
    setStatus(draft ? "review" : "idle");
  }

  function discard() {
    runRef.current++;
    setDraft(null);
    setStatus("idle");
  }

  function show(entry: Entry) {
    setOpen({ entry, saved: true });
    window.scrollTo(0, 0);
  }

  function go(next: View) {
    setOpen(null);
    setView(next);
    window.scrollTo(0, 0);
  }

  function toggle(key: string) {
    if (!open) return;
    const current = loadChecks();
    const unsaved = checks.day === current.day ? checks.done[open.entry.id] : undefined;
    const list = current.done[open.entry.id] ?? unsaved ?? [];
    const next: Checks = {
      day: current.day,
      done: {
        ...current.done,
        [open.entry.id]: list.includes(key) ? list.filter((k) => k !== key) : [...list, key],
      },
    };
    const streaks = checkIn(loadLog(), next, key.startsWith("am") ? "am" : "pm");
    setChecks(next);
    setLog(streaks);
    write(CHECKS_KEY, next);
    write(STREAK_KEY, streaks);
  }

  function clear() {
    runRef.current++;
    requestRef.current?.abort();
    photos.current.clear();
    setPlanningId("");
    setReadingId("");
    setDraft(null);
    try {
      [HISTORY_KEY, CHECKS_KEY, STREAK_KEY, PREFS_KEY].forEach((key) => window.localStorage.removeItem(key));
    } catch {}
    setHistory([]);
    setChecks({ day: today(), done: {} });
    setLog({});
    setContext(DEFAULT_CONTEXT);
  }

  const activePhoto = open ? (photos.current.get(open.entry.id) ?? null) : null;

  return (
    <main onTouchStart={() => {}} className="min-h-screen min-h-[100dvh] text-[var(--ink)]">
      <input ref={cameraRef} type="file" accept="image/*" capture="user" onChange={(e) => onFile(e, "camera")} className="hidden" />
      <input ref={libraryRef} type="file" accept="image/*" onChange={(e) => onFile(e, "library")} className="hidden" />

      {status === "preparing" && (
        <Stage title="Checking your photo" onClose={discard}>
          <p role="status" className={`breathe m-auto ${soft}`}>
            Checking light and sharpness…
          </p>
        </Stage>
      )}
      {status === "review" && draft && (
        <ReviewScreen
          draft={draft}
          onAnalyze={() => scan(draft)}
          onRetake={() => (draft.source === "camera" ? cameraRef : libraryRef).current?.click()}
          onClose={discard}
        />
      )}
      {status === "scanning" && (
        <ScanScreen photo={draft?.dataUrl ?? activePhoto?.dataUrl ?? null} onCancel={cancelScan} />
      )}

      <div
        className="mx-auto w-full max-w-[430px] pb-[calc(6.5rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[calc(1rem+env(safe-area-inset-top))]"
        inert={covered}
      >
        {open ? (
          <ResultView
            key={open.entry.id}
            entry={open.entry}
            photo={activePhoto?.dataUrl ?? null}
            saved={open.saved}
            done={checks.day === today() ? (checks.done[open.entry.id] ?? []) : []}
            streak={streakOf(log)}
            covered={covered}
            planning={planningId === open.entry.id}
            reading={readingId === open.entry.id}
            problem={problem.id === open.entry.id ? problem.text : ""}
            onRefine={(answers) => scan(activePhoto!, open.entry, answers)}
            onRetry={() => scan(activePhoto!, open.entry)}
            onToggle={toggle}
            onBack={() => setOpen(null)}
          />
        ) : view === "history" ? (
          <HistoryView history={history ?? []} onOpen={show} onClear={clear} />
        ) : (
          <div className="space-y-4">
            <header className="rise px-1">
              <p className="display text-[22px]">clearprotocol</p>
              <h1 className="display mt-6 text-[42px]">Know your skin, over&nbsp;time.</h1>
              <p className={`mt-3 max-w-[34ch] !text-[15px] ${soft}`}>
                {noWidow("One photo gives you a Clarity Index and a routine for morning and evening.")}
              </p>
            </header>

            <Journey history={history} log={log} onOpen={show} />

            <section className="card rise space-y-5 p-4" style={vars({ "--i": 2 })} aria-label="About your skin">
              <fieldset>
                <legend className={`${overline} mb-2 px-1`}>Main goal</legend>
                <div className="grid grid-cols-2 gap-1.5">
                  {GOALS.map((goal) => (
                    <button
                      key={goal}
                      type="button"
                      aria-pressed={context.goal === goal}
                      onClick={() => choose({ goal })}
                      className={`press min-h-[48px] rounded-2xl border px-3 py-1.5 text-left text-[12.5px] font-semibold leading-tight ${
                        context.goal === goal
                          ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]"
                          : "border-[var(--line)] bg-[var(--surface)]"
                      }`}
                    >
                      <span>{keepWords(goal)}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
              <div>
                <p className={`${overline} mb-2 px-1`}>Skin feel</p>
                <Segmented<SkinFeel> label="Skin feel" options={same(FEELS)} value={context.skinFeel} onChange={(skinFeel) => choose({ skinFeel })} />
              </div>
              <div>
                <p className={`${overline} mb-2 px-1`}>Routine level</p>
                <Segmented<Routine>
                  label="Routine level"
                  options={[
                    ["None", "No routine"],
                    ["Basic", "Basic"],
                    ["Heavy", "Heavy"],
                  ]}
                  value={context.routine}
                  onChange={(routine) => choose({ routine })}
                />
              </div>
              <div>
                <p className={`${overline} mb-2 px-1`}>Budget</p>
                <Segmented<Budget> label="Budget" options={same(BUDGETS)} value={context.budget} onChange={(budget) => choose({ budget })} />
                <p className="mt-2 px-1 text-[12px] text-[var(--taupe)]">{BUDGET_HINTS[context.budget]}</p>
              </div>
            </section>

            <FilterPanel selected={context.filters} onChange={(filters) => choose({ filters })} />

            {error && (
              <div role="alert" className="rounded-3xl bg-[var(--terra-wash)] p-4 text-[14px] text-[var(--terra-ink)]">
                <p>{noWidow(error)}</p>
                {draft && (
                  <button type="button" onClick={() => scan(draft)} className="press min-h-[44px] font-semibold underline">
                    Retry this photo
                  </button>
                )}
              </div>
            )}

            <div className="frost sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-10 flex gap-2 rounded-full p-1.5 shadow-[0_14px_34px_-16px_rgba(28,25,23,0.35)]">
              <button type="button" onClick={() => cameraRef.current?.click()} className="btn btn-ink flex-1 !px-3 !text-[14px]">
                <Icon d={ICONS.camera} />
                Take Selfie & Scan
              </button>
              <button type="button" onClick={() => libraryRef.current?.click()} className="btn btn-soft !px-3.5 !text-[14px]">
                <Icon d={ICONS.upload} />
                <span>
                  <span className="max-[374px]:sr-only">Upload </span>Photo
                </span>
              </button>
            </div>

            <p className="px-3 text-center text-[12px] leading-relaxed text-[var(--taupe)]">
              {noWidow("When you analyze, your photo, selections and last scan’s scores are sent to Anthropic. This app doesn’t save the photo. Results and streaks stay on this device.")}
            </p>
            <Notes items={["Face a window and turn off beauty filters for a more consistent read."]} />
          </div>
        )}
      </div>

      <nav
        aria-label="Main"
        inert={covered}
        className="frost fixed inset-x-0 bottom-0 z-20 border-t border-[var(--line)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto grid max-w-[430px] grid-cols-2">
          {(
            [
              ["scan", "Scan", ICONS.camera],
              ["history", "History", ICONS.history],
            ] as const
          ).map(([id, text, icon]) => (
            <button
              key={id}
              type="button"
              aria-current={view === id ? "page" : undefined}
              onClick={() => go(id)}
              className={`press flex min-h-[58px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                view === id ? "text-[var(--sage)]" : "text-[var(--taupe)]"
              }`}
            >
              <Icon d={icon} />
              {text}
            </button>
          ))}
        </div>
      </nav>
    </main>
  );
}
