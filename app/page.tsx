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
  Question,
  Routine,
  ScanEvent,
  ScanResult,
  SkinFeel,
  Step,
  Zone,
} from "./api/scan/route";

const DISCLAIMER =
  "AI cosmetic estimate from one photo. Not medical advice or a diagnosis. Lighting and camera affect scores.";

type Context = { goal: Goal; skinFeel: SkinFeel; routine: Routine; budget: Budget; filters: Filter[] };
type Status = "idle" | "preparing" | "scanning";
type View = "scan" | "history";
type LegacyStep = { product: string; active: string; how: string };
type AnyStep = Step | LegacyStep;
type Core = "headline" | "clarity_index" | "metrics" | "stop_doing" | "cautions" | "see_professional";
type Dossier =
  | "skin_profile_summary"
  | "zone_analysis"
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
  before?: number;
  answers?: Answer[];
  result: StoredResult;
};
type Checks = { day: string; done: Record<string, string[]> };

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
const SCALE = 2;

const HISTORY_KEY = "clearprotocol.history.v1";
const CHECKS_KEY = "clearprotocol.checks.v1";
const HISTORY_LIMIT = 50;

const METRICS = [
  ["redness_pie", "Redness / PIE", false],
  ["texture_pores", "Texture & Pores", false],
  ["hydration_barrier", "Hydration Barrier", false],
  ["congestion_risk", "Congestion Risk", true],
] as const;

async function compress(file: File): Promise<string> {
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
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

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
  return stored
    .filter(isEntry)
    .map((e) => (e.budget ? { ...e, budget: toBudget(e.budget) } : e));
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

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

const noWidow = (text: string) => text.trim().replace(/\s+(\S{1,14})$/, "\u00a0$1");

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

function drawShareCard(entry: Entry): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas is unavailable."));

  const sans = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const serif = 'ui-serif, "New York", Georgia, serif';
  const text = (value: string, x: number, y: number, font: string, color = "#111111") => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  };
  const box = (x: number, y: number, w: number, h: number) => {
    ctx.beginPath();
    ctx.moveTo(x + 32, y);
    ctx.arcTo(x + w, y, x + w, y + h, 32);
    ctx.arcTo(x + w, y + h, x, y + h, 32);
    ctx.arcTo(x, y + h, x, y, 32);
    ctx.arcTo(x, y, x + w, y, 32);
    ctx.closePath();
    ctx.fillStyle = "#FFFFFF";
    ctx.fill();
    ctx.strokeStyle = "#ECEAE4";
    ctx.lineWidth = 2;
    ctx.stroke();
  };
  const { result } = entry;

  ctx.fillStyle = "#FAF9F6";
  ctx.fillRect(0, 0, 1080, 1350);
  text("clearprotocol", 80, 116, `600 40px ${sans}`);
  ctx.textAlign = "right";
  text(longDate(entry.date), 1000, 116, `400 30px ${sans}`, "#6B6963");
  ctx.textAlign = "center";

  ctx.lineCap = "round";
  ctx.lineWidth = 22;
  ctx.strokeStyle = "#ECEAE4";
  ctx.beginPath();
  ctx.arc(540, 390, 188, 0, Math.PI * 2);
  ctx.stroke();
  if (result.clarity_index > 0) {
    ctx.strokeStyle = "#2D5A43";
    ctx.beginPath();
    ctx.arc(540, 390, 188, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * result.clarity_index) / 100);
    ctx.stroke();
  }
  text(String(result.clarity_index), 540, 420, `400 150px ${serif}`);
  text("Clarity Score", 540, 478, `500 28px ${sans}`, "#6B6963");

  ctx.font = `400 44px ${serif}`;
  wrap(ctx, result.headline, 880, 2).forEach((line, i) =>
    text(line, 540, 660 + i * 56, `400 44px ${serif}`),
  );

  ctx.textAlign = "left";
  METRICS.forEach(([key, name, isRisk], i) => {
    const x = 80 + (i % 2) * 470;
    const y = 760 + Math.floor(i / 2) * 170;
    box(x, y, 450, 150);
    text(name, x + 36, y + 52, `500 28px ${sans}`, "#6B6963");
    text(String(result.metrics[key].score), x + 36, y + 118, `400 60px ${serif}`);
    if (isRisk) {
      ctx.textAlign = "right";
      text("lower is better", x + 414, y + 116, `400 22px ${sans}`, "#6B6963");
      ctx.textAlign = "left";
    }
  });

  box(80, 1110, 920, 160);
  const habit = result.stop_doing[0]?.habit;
  text(habit ? "One habit to stop" : "Keep doing", 116, 1158, `600 26px ${sans}`, "#2D5A43");
  ctx.font = `400 32px ${sans}`;
  wrap(ctx, habit ?? "Daily broad-spectrum SPF 30 or higher", 848, 2).forEach((line, i) =>
    text(line, 116, 1204 + i * 42, `400 32px ${sans}`),
  );

  ctx.textAlign = "center";
  text("AI cosmetic estimate from one photo · not medical advice", 540, 1316, `400 24px ${sans}`, "#6B6963");

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(new File([blob], `clearprotocol-${new Date(entry.date).toLocaleDateString("en-CA")}.png`, { type: "image/png" }))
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

const ICONS = {
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  history: "M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4l3 2",
  back: "m15 5-7 7 7 7",
  chevron: "m9 5 7 7-7 7",
  down: "m6 9 6 6 6-6",
  share: "M12 15V4m0 0L8 8m4-4 4 4M6 12H5v8h14v-8h-1",
};

const primary =
  "press flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[var(--ink)] text-[16px] font-semibold text-white disabled:opacity-50";
const quiet = "press min-h-[44px] text-[14px] font-medium text-[var(--muted)]";
const sectionTitle = "text-[13px] font-semibold text-[var(--muted)]";

function Ring({ value, size, children }: { value: number; size: number; children?: ReactNode }) {
  const length = 2 * Math.PI * 54;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r="54" fill="none" stroke="#ECEAE4" strokeWidth="6" />
        <circle
          cx="60"
          cy="60"
          r="54"
          fill="none"
          stroke="#2D5A43"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - value / 100)}
          opacity={value > 0 ? 1 : 0}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

function CountingRing({ score }: { score: number }) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const t = still ? 1 : Math.min(1, (now - start) / 900);
      setValue(score * (1 - Math.pow(1 - t, 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [score]);

  return (
    <div role="img" aria-label={`Clarity Score ${score} out of 100`}>
      <Ring value={value} size={152}>
        <span className="serif text-[52px] tabular-nums" aria-hidden="true">
          {Math.round(value)}
        </span>
        <span className="text-[12px] text-[var(--muted)]" aria-hidden="true">
          Clarity Score
        </span>
      </Ring>
    </div>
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
      setProgress(92 * (1 - Math.exp(-seconds / 9)));
      setStep(seconds > 7 ? 1 : 0);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const steps = ["Reviewing skin clarity", "Personalizing your routine"];

  return (
    <div className="fixed inset-0 z-30 overflow-hidden bg-[var(--canvas)]">
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="absolute inset-0 h-full w-full scale-110 object-cover" />
      )}
      <div className="absolute inset-0 bg-[#FAF9F6]/80 backdrop-blur-2xl" />
      <div className="relative flex h-full flex-col items-center justify-center px-6 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
        <Ring value={progress} size={232}>
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photo}
              alt="Your selfie"
              width={200}
              height={200}
              className="h-[196px] w-[196px] rounded-full object-cover"
              style={{ viewTransitionName: "selfie" } as CSSProperties}
            />
          )}
        </Ring>
        <p role="status" className="serif mt-10 text-center text-[24px]">
          {steps[step]}
        </p>
        <div className="mt-4 flex gap-1.5" aria-hidden="true">
          {steps.map((s, i) => (
            <span key={s} className={`h-1.5 w-6 rounded-full ${i <= step ? "bg-[var(--accent)]" : "bg-[var(--line)]"}`} />
          ))}
        </div>
        <p className="mt-4 text-[13px] text-[var(--muted)]">Your score appears first, then your routine.</p>
        <button type="button" onClick={onCancel} className={`${quiet} mt-6 px-6`}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function Segments<T extends string>({
  label,
  options,
  value,
  onChange,
  columns = "grid-cols-3",
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
  columns?: "grid-cols-2" | "grid-cols-3" | "grid-cols-4";
}) {
  return (
    <div role="group" aria-label={label} className={`grid ${columns} gap-1 rounded-2xl bg-[#F1EFE9] p-1`}>
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className={`press min-h-[44px] rounded-xl px-1 text-[13px] font-medium leading-tight ${
            id === value ? "bg-white text-[var(--ink)] shadow-[0_1px_3px_rgba(17,17,17,0.1)]" : "text-[#5F5D57]"
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const same = <T extends string>(list: readonly T[]) => list.map((v) => [v, v] as const);

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="card group">
      <summary className="flex min-h-[54px] cursor-pointer list-none items-center justify-between gap-3 px-4 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <Icon d={ICONS.down} className="h-4 w-4 shrink-0 text-[var(--muted)] group-open:rotate-180" />
      </summary>
      <div className="border-t border-[var(--line)] px-4">{children}</div>
    </details>
  );
}

function Notes({ items }: { items: string[] }) {
  return (
    <Disclosure title="Safety & clinical notes">
      <ul className="divide-y divide-[var(--line)]">
        {[...items, DISCLAIMER].map((note, i) => (
          <li key={i} className="py-3 text-[14px] leading-relaxed text-[var(--muted)]">
            {noWidow(note)}
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

function ProgressCard({ history, onOpen }: { history: Entry[] | null; onOpen: (e: Entry) => void }) {
  const latest = history?.[0];
  const delta =
    history && history.length > 1 && history[0].scale === history[1].scale
      ? history[0].result.clarity_index - history[1].result.clarity_index
      : null;

  return (
    <section className="card flex h-[176px] flex-col p-4" aria-label="Your progress">
      <h2 className={sectionTitle}>Your progress</h2>
      {latest ? (
        <>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="serif text-[40px] tabular-nums">{latest.result.clarity_index}</span>
            {delta === null ? (
              <span className="text-[13px] text-[var(--muted)]">
                {history && history.length > 1 ? "New scoring scale" : "First scan saved"}
              </span>
            ) : (
              <span className={`text-[14px] font-semibold tabular-nums ${delta > 0 ? "text-[var(--accent)]" : "text-[var(--muted)]"}`}>
                {signed(delta)} pts <span className="font-normal text-[var(--muted)]">vs. previous</span>
              </span>
            )}
          </div>
          <ul className="no-scrollbar -mx-4 mt-auto flex gap-2 overflow-x-auto px-4">
            {history.slice(0, 8).map((entry) => (
              <li key={entry.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onOpen(entry)}
                  className="press flex min-h-[54px] min-w-[72px] flex-col items-center justify-center rounded-2xl border border-[var(--line)] px-3"
                >
                  <span className="text-[17px] font-semibold tabular-nums">{entry.result.clarity_index}</span>
                  <span className="text-[11px] text-[var(--muted)]">{shortDate(entry.date)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="m-auto max-w-[26ch] text-center text-[14px] leading-relaxed text-[var(--muted)]">
          {history ? "Your scores will appear here after your first scan." : "Loading your scans…"}
        </p>
      )}
    </section>
  );
}

function Trend({ history }: { history: Entry[] }) {
  const scores = history
    .filter((e) => e.scale === history[0].scale)
    .slice(0, 12)
    .map((e) => e.result.clarity_index)
    .reverse();
  const points = scores
    .map((s, i) => `${8 + (i * 304) / (scores.length - 1)},${88 - s * 0.8}`)
    .join(" ");
  return (
    <figure className="card p-4">
      <figcaption className={sectionTitle}>Clarity Score, last {scores.length} scans</figcaption>
      <svg viewBox="0 0 320 96" className="mt-3 w-full" role="img" aria-label={`Scores from oldest to newest: ${scores.join(", ")}`}>
        <path d="M8 8H312M8 48H312M8 88H312" stroke="#ECEAE4" fill="none" />
        <polyline points={points} fill="none" stroke="#2D5A43" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {points.split(" ").map((p, i) => {
          const [x, y] = p.split(",");
          return <circle key={i} cx={x} cy={y} r="3.5" fill="#FFFFFF" stroke="#2D5A43" strokeWidth="2" />;
        })}
      </svg>
      <p className="mt-2 text-[12px] text-[var(--muted)]">Lighting and camera can move a score between scans.</p>
    </figure>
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
  return (
    <div className="space-y-3">
      <h1 className="serif pt-2 text-[34px]">History</h1>
      {history.length === 0 ? (
        <p className="card p-5 text-[14px] text-[var(--muted)]">No scans saved on this device yet.</p>
      ) : (
        <>
          {history.filter((e) => e.scale === history[0].scale).length > 1 && <Trend history={history} />}
          <ul className="card divide-y divide-[var(--line)] overflow-hidden">
            {history.map((entry, i) => {
              const previous = history[i + 1];
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(entry)}
                    className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-left active:bg-[#F6F5F0]"
                  >
                    <span className="serif w-11 shrink-0 text-[28px] tabular-nums">{entry.result.clarity_index}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{entry.result.headline}</span>
                      <span className="block text-[12px] tabular-nums text-[var(--muted)]">
                        {longDate(entry.date)}
                        {previous &&
                          previous.scale === entry.scale &&
                          ` · ${signed(entry.result.clarity_index - previous.result.clarity_index)} pts`}
                      </span>
                    </span>
                    <Icon d={ICONS.chevron} className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                  </button>
                </li>
              );
            })}
          </ul>
          {confirming ? (
            <div className="card p-4">
              <p className="text-[14px]">Delete all saved scans, checkmarks and filter settings from this device? This can’t be undone.</p>
              <div className="mt-2 flex justify-end gap-4">
                <button type="button" onClick={() => setConfirming(false)} className={`${quiet} px-3`}>
                  Keep
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClear();
                    setConfirming(false);
                  }}
                  className="press min-h-[44px] px-3 text-[14px] font-semibold text-[#A3261F]"
                >
                  Delete all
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

const label = "text-[12px] font-semibold text-[var(--accent)]";
const body = "text-[14px] leading-relaxed text-[var(--muted)]";

function Field({ title, children }: { title: string; children: string }) {
  if (!children) return null;
  return (
    <div>
      <h4 className={label}>{title}</h4>
      <p className={`mt-0.5 ${body}`}>{noWidow(children)}</p>
    </div>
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
            <label className="flex min-h-[54px] cursor-pointer items-center gap-3 py-2">
              <input
                type="checkbox"
                checked={selected.includes(id)}
                onChange={() =>
                  onChange(selected.includes(id) ? selected.filter((f) => f !== id) : [...selected, id])
                }
                className="h-5 w-5 shrink-0 accent-[var(--accent)]"
              />
              <span>
                <span className="block text-[14px] font-medium">{id}</span>
                <span className="block text-[12px] leading-snug text-[var(--muted)]">{hint}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="border-t border-[var(--line)] py-3 text-[12px] text-[var(--muted)]">
        Filters guide the AI and are not a guarantee. Check every ingredient list.
      </p>
    </Disclosure>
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
  const legacy = "step_title" in step ? null : step;
  const title = detailed ? detailed.step_title : legacy!.product;
  const active = detailed ? detailed.active_ingredient : legacy!.active;

  return (
    <li className="card">
      <div className="flex items-center gap-1 p-2">
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={`Done today: ${title}`}
          onClick={onToggle}
          className="press flex h-11 w-11 shrink-0 items-center justify-center"
        >
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full border text-[12px] font-semibold ${
              checked
                ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                : "border-[var(--line)] text-[var(--muted)]"
            }`}
          >
            {checked ? "✓" : number}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={detailed ? expanded : undefined}
          disabled={!detailed}
          className="flex min-h-[54px] flex-1 items-center justify-between gap-2 py-1 pr-2 text-left"
        >
          <span>
            <span className="block text-[15px] font-semibold leading-snug">{title}</span>
            <span className="block text-[13px] leading-snug text-[var(--muted)]">
              {detailed ? `${detailed.vehicle_type} · ${active}` : active}
            </span>
          </span>
          {detailed && (
            <Icon
              d={ICONS.down}
              className={`h-4 w-4 shrink-0 text-[var(--muted)] ${expanded ? "rotate-180" : ""}`}
            />
          )}
        </button>
      </div>
      {legacy && <p className={`px-4 pb-4 ${body}`}>{noWidow(legacy.how)}</p>}
      {detailed && expanded && (
        <div className="enter space-y-3 border-t border-[var(--line)] p-4">
          <Field title="How it works">{detailed.mechanism}</Field>
          <Field title="How to apply">{detailed.application_protocol}</Field>
          {detailed.example_products.length > 0 && (
            <div>
              <h4 className={label}>{budget ? `${budget} examples` : "Examples"}</h4>
              <ul className="mt-0.5 space-y-0.5 text-[14px] leading-relaxed">
                {detailed.example_products.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              <p className="mt-1 text-[12px] text-[var(--muted)]">
                AI-suggested and not verified. Formulas change, so check the label.
              </p>
            </div>
          )}
          <Field title="Irritation guardrail">{detailed.irritation_guardrail}</Field>
        </div>
      )}
    </li>
  );
}

const ZONES = [
  ["forehead_tzone", "Forehead & T-Zone"],
  ["cheeks_midface", "Cheeks & Mid-Face"],
  ["jawline_chin", "Jawline & Chin"],
  ["under_eye", "Under-Eye Area"],
] as const;

function ProfileDrawer({ result }: { result: StoredResult }) {
  const profile = result.skin_profile_summary;
  const zones: Record<string, Zone> | undefined = result.zone_analysis;
  return (
    <Disclosure title={profile ? "Full skin profile & zones" : "What we saw"}>
      <div className="space-y-4 py-4">
        {profile && (
          <>
            <Field title="Apparent skin type">{profile.apparent_skin_type}</Field>
            <Field title="Barrier status">{profile.barrier_status}</Field>
            <Field title="Tone considerations">{profile.tone_considerations}</Field>
            <Field title="Likely contributors">{profile.root_causes}</Field>
          </>
        )}
        {zones &&
          ZONES.map(([key, name]) => (
            <section key={key} className="rounded-2xl border border-[var(--line)] p-3">
              <h3 className="text-[15px] font-semibold">{name}</h3>
              <p className={`mt-1 ${body}`}>{noWidow(zones[key].observation)}</p>
              <p className="mt-2 text-[14px] leading-relaxed">
                <span className="font-semibold text-[var(--accent)]">Care: </span>
                {noWidow(zones[key].care_note)}
              </p>
            </section>
          ))}
        {METRICS.map(([key, name]) => (
          <Field key={key} title={name}>
            {result.metrics[key].observation}
          </Field>
        ))}
      </div>
    </Disclosure>
  );
}

function Comparison({ data }: { data: ProgressComparison }) {
  const changes: [string, number][] = [
    ["Clarity", data.clarity_delta],
    ...METRICS.map(([key, name]) => [name, data.metric_deltas[key]] as [string, number]),
  ];
  return (
    <section className="card space-y-3 p-4" aria-label="Since your last scan">
      <h2 className={sectionTitle}>Since your scan on {shortDate(data.previous_date)}</h2>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        {changes.map(([name, delta]) => (
          <div key={name} className="flex justify-between gap-2 text-[13px]">
            <dt className="text-[var(--muted)]">{name}</dt>
            <dd className="font-semibold tabular-nums">{signed(delta)}</dd>
          </div>
        ))}
      </dl>
      {data.summary && <p className="text-[14px] leading-relaxed">{noWidow(data.summary)}</p>}
      {data.notes.length > 0 && (
        <ul className={`list-disc space-y-1 pl-5 ${body}`}>
          {data.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      <p className="text-[12px] text-[var(--muted)]">
        Compares scores and notes, not the photos. Small changes can be lighting.
      </p>
    </section>
  );
}

const PHASES = [
  ["days_1_7", "Days 1–7", "Reset & Barrier Prep"],
  ["weeks_2_4", "Weeks 2–4", "Active Adaptation & Purge Check"],
  ["weeks_5_8", "Weeks 5–8", "Visible Clarity & Tone Results"],
] as const;

const UPKEEP = ["Settle In", "Stay Consistent", "Protect Long-Term"];

function Roadmap({ result }: { result: StoredResult }) {
  const roadmap: Record<string, Phase> | undefined = result.roadmap;
  const clear = result.tier === "clear";
  if (!roadmap && !result.timeline?.length) return null;
  return (
    <Disclosure
      title={roadmap ? `8-Week ${clear ? "Maintenance" : "Transformation"} Roadmap` : "What to expect"}
    >
      <ol className="divide-y divide-[var(--line)]">
        {roadmap
          ? PHASES.map(([key, when, name], i) => (
              <li key={key} className="space-y-2 py-4">
                <h3 className="text-[15px] font-semibold">
                  {when} <span className="font-normal text-[var(--muted)]">· {clear ? UPKEEP[i] : name}</span>
                </h3>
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
  );
}

function AvoidList({ result }: { result: StoredResult }) {
  return (
    <div className="space-y-3">
      <section className="card divide-y divide-[var(--line)] px-4">
        <h3 className={`py-3 ${sectionTitle}`}>Habits to stop</h3>
        {result.stop_doing.length === 0 && <p className={`py-4 ${body}`}>Nothing stood out. Keep doing what works.</p>}
        {result.stop_doing.map((s, i) => (
          <div key={i} className="py-4">
            <h4 className="text-[15px] font-semibold">{noWidow(s.habit)}</h4>
            <p className={`mt-1 ${body}`}>{noWidow(s.why)}</p>
            <p className="mt-2 text-[14px] leading-relaxed">
              <span className="font-semibold text-[var(--accent)]">Instead: </span>
              {noWidow(s.instead)}
            </p>
          </div>
        ))}
      </section>
      {!!result.avoid_ingredients?.length && (
        <section className="card divide-y divide-[var(--line)] px-4">
          <h3 className={`py-3 ${sectionTitle}`}>Ingredients to avoid</h3>
          {result.avoid_ingredients.map((a, i) => (
            <div key={i} className="py-3">
              <h4 className="text-[15px] font-semibold">{a.ingredient}</h4>
              <p className={`mt-1 ${body}`}>{noWidow(a.why)}</p>
            </div>
          ))}
        </section>
      )}
      {!!result.clash_rules?.length && (
        <section className="card divide-y divide-[var(--line)] px-4">
          <h3 className={`py-3 ${sectionTitle}`}>Don’t combine</h3>
          {result.clash_rules.map((c, i) => (
            <div key={i} className="py-3">
              <h4 className="text-[15px] font-semibold">{noWidow(c.combination)}</h4>
              <p className={`mt-1 ${body}`}>{noWidow(c.why)}</p>
              <p className="mt-1 text-[14px] leading-relaxed">
                <span className="font-semibold text-[var(--accent)]">Instead: </span>
                {noWidow(c.instead)}
              </p>
            </div>
          ))}
        </section>
      )}
    </div>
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
    <section className="card space-y-4 p-4" aria-label="Refine your audit">
      <div>
        <h2 className="text-[16px] font-semibold">Refine Your Audit</h2>
        <p className="text-[13px] text-[var(--muted)]">A photo can’t tell everything. Answer what you can.</p>
      </div>
      {questions.map((q, i) => (
        <fieldset key={q.question}>
          <legend className="text-[14px] font-medium leading-snug">{noWidow(q.question)}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {q.options.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={picked[i] === option}
                onClick={() => setPicked({ ...picked, [i]: option })}
                className={`press min-h-[44px] rounded-full border px-4 text-[13px] font-medium ${
                  picked[i] === option
                    ? "border-[var(--accent)] bg-[var(--accent-wash)] text-[var(--accent)]"
                    : "border-[var(--line)]"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <button type="button" disabled={!answers.length} onClick={() => onSubmit(answers)} className={primary}>
        Recalculate Score & Routine
      </button>
    </section>
  );
}

type Tab = "am" | "pm" | "avoid";

function ResultView({
  entry,
  photo,
  saved,
  done,
  covered,
  planning,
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
  covered: boolean;
  planning: boolean;
  problem: string;
  onRefine: (answers: Answer[]) => void;
  onRetry: () => void;
  onToggle: (key: string) => void;
  onBack: () => void;
}) {
  const [tab, setTab] = useState<Tab>("am");
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const { result } = entry;

  useEffect(() => {
    let live = true;
    drawShareCard(entry).then(
      (f) => live && setFile(f),
      () => live && setMessage("This browser could not create the image."),
    );
    return () => {
      live = false;
    };
  }, [entry]);

  async function saveImage() {
    if (!file) return;
    setMessage("");
    const touch = window.matchMedia("(pointer: coarse)").matches;
    if (touch && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    downloadFile(file);
    setMessage("Image downloaded.");
  }

  return (
    <div className="space-y-3">
      <header className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="press card flex h-11 w-11 items-center justify-center !rounded-full"
        >
          <Icon d={ICONS.back} className="h-5 w-5 -translate-x-px" />
        </button>
        <p className="text-[14px] font-medium">{longDate(entry.date)}</p>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo}
            alt="Your selfie"
            width={44}
            height={44}
            className="h-11 w-11 rounded-full object-cover"
            style={{ viewTransitionName: covered ? "none" : "selfie" } as CSSProperties}
          />
        ) : (
          <span className="w-11" />
        )}
      </header>

      {!saved && (
        <p role="alert" className="card p-4 text-[14px]">
          This result couldn’t be saved on this device. Save the image before you leave.
        </p>
      )}

      <section className="card flex flex-col items-center p-4 text-center">
        <CountingRing score={result.clarity_index} />
        <h1 className="serif mt-3 text-[24px]">{noWidow(result.headline)}</h1>
        <p className="mt-2 text-[12px] text-[var(--muted)]">
          {entry.goal} · {entry.skinFeel} skin
        </p>
        <dl className="mt-3 grid w-full grid-cols-2 gap-2 text-left">
          {METRICS.map(([key, name, isRisk]) => (
            <div key={key} className="rounded-2xl border border-[var(--line)] px-3 py-2">
              <dt className="text-[12px] text-[var(--muted)]">{name}</dt>
              <dd className="flex items-baseline justify-between">
                <span className="serif text-[24px] tabular-nums">{result.metrics[key].score}</span>
                {isRisk && <span className="text-[10px] text-[var(--muted)]">lower is better</span>}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <button type="button" onClick={saveImage} disabled={!file} className={primary}>
        <Icon d={ICONS.share} />
        Save Image
      </button>
      {message && (
        <p role="status" className="text-center text-[13px] text-[var(--muted)]">
          {message}
        </p>
      )}

      {problem && (
        <div role="alert" className="rounded-2xl border border-[#F1C9CC] bg-[#FFF5F5] p-4 text-[14px] text-[#8E1C27]">
          <p>{problem}</p>
          {photo && (
            <button type="button" onClick={onRetry} className="press min-h-[44px] font-semibold underline">
              Try again
            </button>
          )}
        </div>
      )}

      {entry.answers?.length ? (
        <section className="card p-4" aria-label="Your answers">
          <h2 className={sectionTitle}>
            Updated with your answers
            {entry.before !== undefined && `: ${entry.before} → ${result.clarity_index}`}
          </h2>
          <ul className={`mt-2 space-y-1 ${body}`}>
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

      {result.photo_note && (
        <p className="card p-4 text-[13px] leading-relaxed text-[var(--muted)]">
          <span className="font-semibold text-[var(--ink)]">About this photo: </span>
          {noWidow(result.photo_note)}
        </p>
      )}

      {!!result.natural_features?.length && (
        <p className="card p-4 text-[13px] leading-relaxed text-[var(--muted)]">
          <span className="font-semibold text-[var(--accent)]">Not counted against you: </span>
          {result.natural_features.join(", ")}.
        </p>
      )}

      {result.see_professional && (
        <p className="rounded-2xl border border-[#EBD9A8] bg-[#FFFBF0] p-4 text-[14px] leading-relaxed text-[#6B4E0E]">
          {noWidow(result.see_professional)}
        </p>
      )}

      {result.progress_comparison && <Comparison data={result.progress_comparison} />}

      <ProfileDrawer result={result} />

      <h2 className="serif pt-2 text-[24px]">Your routine</h2>
      <Segments<Tab>
        label="Routine"
        options={[
          ["am", "Morning"],
          ["pm", "Evening"],
          ["avoid", "Avoid"],
        ]}
        value={tab}
        onChange={setTab}
      />
      {planning && !result.am_routine.length && (
        <p role="status" className="card animate-pulse p-5 text-center text-[14px] text-[var(--muted)]">
          Personalizing your routine…
        </p>
      )}
      {!planning && !problem && !result.am_routine.length && (
        <div className="card p-4 text-center text-[14px] text-[var(--muted)]">
          <p>The routine for this scan didn’t finish.</p>
          {photo && (
            <button type="button" onClick={onRetry} className="press min-h-[44px] font-semibold text-[var(--accent)]">
              Try again
            </button>
          )}
        </div>
      )}
      <div key={tab} className="enter">
        {tab === "avoid" ? (
          <AvoidList result={result} />
        ) : (
          <ol className="space-y-2">
            {(tab === "am" ? result.am_routine : result.pm_routine).map((step, i) => (
              <StepCard
                key={`${tab}-${i}`}
                step={step}
                number={i + 1}
                budget={entry.budget}
                checked={done.includes(`${tab}-${i}`)}
                onToggle={() => onToggle(`${tab}-${i}`)}
              />
            ))}
          </ol>
        )}
      </div>

      <Roadmap result={result} />
      {!!result.lifestyle_factors?.length && (
        <Disclosure title="Daily Lifestyle & Habit Protocol">
          <ul className="divide-y divide-[var(--line)]">
            {result.lifestyle_factors.map((f, i) => (
              <li key={i} className="py-3">
                <h3 className="text-[15px] font-semibold">{f.title}</h3>
                <p className="mt-1 text-[14px] leading-relaxed">{noWidow(f.action)}</p>
                <p className={`mt-1 ${body}`}>{noWidow(f.why)}</p>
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
    </div>
  );
}

export default function Page() {
  const [context, setContext] = useState<Context>(DEFAULT_CONTEXT);
  const [view, setView] = useState<View>("scan");
  const [status, setStatus] = useState<Status>("idle");
  const [photo, setPhoto] = useState<string | null>(null);
  const [history, setHistory] = useState<Entry[] | null>(null);
  const [checks, setChecks] = useState<Checks>({ day: "", done: {} });
  const [open, setOpen] = useState<{ entry: Entry; saved: boolean } | null>(null);
  const [planningId, setPlanningId] = useState("");
  const [problem, setProblem] = useState<{ id: string; text: string }>({ id: "", text: "" });
  const photos = useRef(new Map<string, string>());
  const [error, setError] = useState("");
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const runRef = useRef(0);
  const busy = status !== "idle";

  useEffect(() => {
    const sync = () => {
      setHistory(loadHistory());
      setChecks(loadChecks());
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

  async function scan(dataUrl: string, base?: Entry, answers: Answer[] = []) {
    const run = ++runRef.current;
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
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

    function handle(event: ScanEvent) {
      if (run !== runRef.current) return;
      if (event.type === "assessment") {
        const data: Assessment = event.data;
        entry = {
          ...settings,
          id,
          date,
          scale: SCALE,
          answers: answers.length ? answers : base?.answers,
          before: answers.length ? base?.result.clarity_index : base?.before,
          result: { ...data, cautions: [], am_routine: [], pm_routine: [] },
        };
        if (!isEntry(entry)) throw new Error("The analysis was incomplete. Please try again.");
        const first: Entry = entry;
        photos.current.set(id, dataUrl);
        const saved = save(first, !base);
        void morph(() => {
          setOpen({ entry: entry ?? first, saved });
          setPlanningId(id);
          setStatus("idle");
        });
        window.scrollTo(0, 0);
      } else if (event.type === "error") {
        if (!entry) throw new Error(event.message);
        setProblem({ id, text: event.message });
      } else if (entry && event.type !== "ping" && event.type !== "done") {
        const patch: Partial<ScanResult> =
          event.type === "comparison" ? { progress_comparison: event.data } : event.data;
        entry = { ...entry, result: { ...entry.result, ...patch } };
        if (event.type === "routine" && base) resetChecks(id);
        save(entry, false);
      }
    }

    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          image: dataUrl.split(",")[1],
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
        setStatus("idle");
      }
    }
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const run = ++runRef.current;
    setPhoto(null);
    setError("");
    setStatus("preparing");
    try {
      const dataUrl = await compress(file);
      if (run !== runRef.current) return;
      setPhoto(dataUrl);
      await scan(dataUrl);
    } catch {
      setError("That file could not be read. Try a JPEG, PNG or HEIC photo.");
      setStatus("idle");
    }
  }

  function cancel() {
    runRef.current++;
    requestRef.current?.abort();
    setPlanningId("");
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
    write(CHECKS_KEY, next);
    setChecks(next);
  }

  function clear() {
    runRef.current++;
    requestRef.current?.abort();
    photos.current.clear();
    setPlanningId("");
    setPhoto(null);
    try {
      window.localStorage.removeItem(HISTORY_KEY);
      window.localStorage.removeItem(CHECKS_KEY);
      window.localStorage.removeItem(PREFS_KEY);
    } catch {}
    setHistory([]);
    setChecks({ day: today(), done: {} });
    setContext(DEFAULT_CONTEXT);
  }

  return (
    <main onTouchStart={() => {}} className="min-h-screen min-h-[100dvh] bg-[var(--canvas)] text-[var(--ink)]">
      <input ref={cameraRef} type="file" accept="image/*" capture="user" onChange={onFile} className="hidden" />
      <input ref={libraryRef} type="file" accept="image/*" onChange={onFile} className="hidden" />

      {busy && <ScanScreen photo={photo} onCancel={cancel} />}

      <div
        className="mx-auto w-full max-w-[430px] pb-[calc(6rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[calc(1rem+env(safe-area-inset-top))]"
        aria-hidden={busy}
      >
        {open ? (
          <ResultView
            key={open.entry.id}
            entry={open.entry}
            photo={photos.current.get(open.entry.id) ?? null}
            saved={open.saved}
            done={checks.day === today() ? (checks.done[open.entry.id] ?? []) : []}
            covered={busy}
            planning={planningId === open.entry.id}
            problem={problem.id === open.entry.id ? problem.text : ""}
            onRefine={(answers) => scan(photos.current.get(open.entry.id)!, open.entry, answers)}
            onRetry={() => scan(photos.current.get(open.entry.id)!, open.entry)}
            onToggle={toggle}
            onBack={() => setOpen(null)}
          />
        ) : view === "history" ? (
          <HistoryView history={history ?? []} onOpen={show} onClear={clear} />
        ) : (
          <div className="space-y-3">
            <header>
              <p className="text-[14px] font-semibold text-[var(--accent)]">clearprotocol</p>
              <h1 className="serif mt-1 text-[34px]">Know your skin, over&nbsp;time.</h1>
            </header>

            <ProgressCard history={history} onOpen={show} />

            <section className="card space-y-3 p-3" aria-label="About your skin">
              <div>
                <p className={`${sectionTitle} mb-1.5 px-1`}>Main goal</p>
                <Segments<Goal>
                  label="Main goal"
                  columns="grid-cols-2"
                  options={same(GOALS)}
                  value={context.goal}
                  onChange={(goal) => choose({ goal })}
                />
              </div>
              <div>
                <p className={`${sectionTitle} mb-1.5 px-1`}>Skin feel</p>
                <Segments<SkinFeel>
                  label="Skin feel"
                  columns="grid-cols-4"
                  options={same(FEELS)}
                  value={context.skinFeel}
                  onChange={(skinFeel) => choose({ skinFeel })}
                />
              </div>
              <div>
                <p className={`${sectionTitle} mb-1.5 px-1`}>Current routine</p>
                <Segments<Routine>
                  label="Current routine"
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
                <p className={`${sectionTitle} mb-1.5 px-1`}>Product budget</p>
                <Segments<Budget>
                  label="Product budget"
                  options={same(BUDGETS)}
                  value={context.budget}
                  onChange={(budget) => choose({ budget })}
                />
              </div>
            </section>

            <FilterPanel selected={context.filters} onChange={(filters) => choose({ filters })} />

            {error && (
              <div role="alert" className="rounded-2xl border border-[#F1C9CC] bg-[#FFF5F5] p-4 text-[14px] text-[#8E1C27]">
                <p>{noWidow(error)}</p>
                {photo && (
                  <button type="button" onClick={() => scan(photo)} className="press min-h-[44px] font-semibold underline">
                    Retry this photo
                  </button>
                )}
              </div>
            )}

            <div className="sticky bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] z-10 -mx-4 bg-[var(--canvas)] px-4 pt-2">
              <button type="button" onClick={() => cameraRef.current?.click()} className={primary}>
                <Icon d={ICONS.camera} />
                Take a photo
              </button>
              <button type="button" onClick={() => libraryRef.current?.click()} className={`${quiet} w-full`}>
                Choose from library
              </button>
            </div>

            <p className="mx-auto text-center text-[12px] leading-relaxed text-[var(--muted)]">
              {noWidow("Your photo, selections and last scan’s scores are sent to Anthropic for analysis. This app doesn’t save the photo. Results and filters are stored on this device.")}
            </p>
            <Notes items={["Face a window and skip filters for a more consistent read."]} />
          </div>
        )}
      </div>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--line)] bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl"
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
              className={`press flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                view === id ? "text-[var(--accent)]" : "text-[var(--muted)]"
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
