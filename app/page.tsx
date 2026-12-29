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
  Tier,
  Zone,
  ZoneStatus,
} from "./api/scan/route";
import {
  BUDGETS,
  DERM_NOTE,
  MEMORY_KEY,
  PROTOCOLS,
  buildMemoryContextSummary,
  buildWeeklySchedule,
  emptyMemory,
  estimateMonthlyCost,
  flagIrritant,
  gentlerSubstitute,
  irritantFor,
  isFlagged,
  isSchedule,
  loadSkinMemory,
  recordScan,
  recordUse,
  saveSkinMemory,
  unflagIrritant,
  warrantsDermatologist,
  type Cadence,
  type CostEstimate,
  type Irritant,
  type SkinMemoryProfile,
  type WeeklySchedule,
} from "../lib/skin-engine";
import { analyzeAndPreparePhoto, photoStatus, type PreparedPhoto } from "../lib/vision-prep";
import { SAMPLE_CONTEXT, sampleAudit } from "../lib/sample-audit";

/* ------------------------------------------------------------------ types */

type Context = { goal: Goal; skinFeel: SkinFeel; routine: Routine; budget: Budget; filters: Filter[] };
type Status = "idle" | "preparing" | "review" | "scanning";
type View = "scan" | "history";
type Source = "camera" | "library";
type Slot = "am" | "pm";
type Tab = Slot | "avoid";
type Shot = PreparedPhoto;
/* `held` stops the automatic start after the user has cancelled or asked to retake. */
type Draft = Shot & { source: Source; held?: boolean };
type LegacyStep = { product: string; active: string; how: string };
type StoredStep = Omit<Step, "usage"> & { usage?: string; swapped_from?: string };
type AnyStep = StoredStep | LegacyStep;
type ZoneKey = keyof ScanResult["zone_analysis"];
/* "watch" is a zone whose only findings are minor. */
type ZoneLook = ZoneStatus | "watch" | "neutral";
type Tone = "good" | "mid" | "low";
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
  | "clarifying_questions"
  | "compatibility_notes"
  | "weekly_schedule";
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
  before?: number;
  answers?: Answer[];
  result: StoredResult;
};
type Checks = { day: string; done: Record<string, string[]> };
type Log = Record<string, { am?: boolean; pm?: boolean }>;
/* Enough to put a routine back after a swap. */
type Swap = {
  id: string;
  am: AnyStep[];
  pm: AnyStep[];
  notes: string[];
  schedule?: WeeklySchedule;
  done: string[];
  irritant: Irritant;
  wasFlagged: boolean;
  message: string;
};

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
  ["Fungal-Acne Safe", "Skips common oils, esters and ferments"],
  ["Pregnancy/Nursing Safe", "Strict: skips retinoids, salicylic acid and more. Still ask your provider"],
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
/* Bumped when the score bands change, so scores from different scales are never compared. */
const SCALE = 3;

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

const ZONES: readonly (readonly [ZoneKey, string, RegExp])[] = [
  ["forehead_tzone", "Forehead", /forehead|t.?zone|nose|brow|temple/i],
  ["cheeks_midface", "Cheeks", /cheek|mid/i],
  ["jawline_chin", "Jawline", /jaw|chin|mouth|lip|neck|beard|mustache/i],
  ["under_eye", "Under-Eye", /eye/i],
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

const STATUS_STYLE: Record<ZoneLook, { color: string; ink: string; word: string }> = {
  focus: { color: "var(--terra)", ink: "var(--terra-ink)", word: "Focus area" },
  watch: { color: "var(--amber)", ink: "var(--amber-ink)", word: "Worth watching" },
  clear: { color: "var(--emerald)", ink: "var(--emerald)", word: "Looks clear" },
  hidden: { color: "var(--taupe)", ink: "var(--taupe)", word: "Not scored" },
  neutral: { color: "var(--taupe)", ink: "var(--taupe)", word: "Observed" },
};

/* Three tones everywhere: emerald is healthy, amber wants watching, terracotta needs work. */
const TONE_INK: Record<Tone, string> = { good: "var(--emerald)", mid: "var(--amber-ink)", low: "var(--terra-ink)" };
const TONE_LIGHT: Record<Tone, string> = { good: "var(--emerald-light)", mid: "var(--amber-light)", low: "var(--terra-light)" };
const TONE_WORD: Record<Tone, string> = { good: "on track", mid: "worth watching", low: "focus area" };

const DAY_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

const PHASES = [
  ["days_1_7", "Days 1–7", "Reset & Barrier Prep", "Settle In"],
  ["weeks_2_4", "Weeks 2–4", "Active Adaptation & Purge Check", "Stay Consistent"],
  ["weeks_5_8", "Weeks 5–8", "Visible Clarity & Tone Results", "Protect Long-Term"],
] as const;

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

/* Scans saved before skin memory existed still set the baseline and latest score. */
function loadMemory(history: Entry[]): SkinMemoryProfile {
  const stored = loadSkinMemory(window.localStorage);
  if (stored.baseline) return stored;
  return history
    .filter((e) => e.scale === SCALE)
    .reverse()
    .reduce(
      (memory, e) => recordScan(memory, { id: e.id, score: e.result.clarity_index, date: e.date, scale: SCALE }),
      stored,
    );
}

const detailed = (steps: AnyStep[]): Step[] =>
  steps.flatMap((s) => ("step_title" in s ? [{ ...s, usage: s.usage ?? "" }] : []));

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

/* Green for clear and mostly clear, gold for mild and moderate, terracotta for severe. */
const toneOfScore = (score: number): Tone => (score >= 76 ? "good" : score >= 45 ? "mid" : "low");

/* A risk metric reads the other way round: lower is better. */
const toneOfMetric = (score: number, isRisk: boolean): Tone =>
  isRisk ? (score <= 25 ? "good" : score <= 45 ? "mid" : "low") : score >= 75 ? "good" : score >= 55 ? "mid" : "low";

/* Monday is 0, the same numbering as the weekly schedule. */
const weekdayIndex = (date: Date) => (date.getDay() + 6) % 7;

const vars = (values: Record<string, string | number>) => values as CSSProperties;

function tierOf(result: StoredResult): Tier {
  if (result.tier) return result.tier;
  const score = result.clarity_index;
  return score >= 90 ? "clear" : score >= 80 ? "mostly_clear" : score >= 65 ? "mild" : score >= 45 ? "moderate" : "severe";
}

/* The saved schedule, or one worked out from the routine. Early scans had plain daily steps. */
function scheduleFor(entry: Entry): WeeklySchedule {
  const { result } = entry;
  const am = detailed(result.am_routine);
  const pm = detailed(result.pm_routine);
  if (am.length !== result.am_routine.length || pm.length !== result.pm_routine.length) return { am: [], pm: [] };
  if (isSchedule(result.weekly_schedule, am.length, pm.length)) return result.weekly_schedule;
  return buildWeeklySchedule(am, pm, { skinFeel: entry.skinFeel, routine: entry.routine, tier: result.tier });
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

function zoneLook(result: StoredResult, key: ZoneKey): ZoneLook {
  const status = zoneStatus(result, key);
  if (status !== "focus") return status;
  const words = ZONES.find(([id]) => id === key)![2];
  const here = (result.concerns ?? []).filter((c) => words.test(c.zone));
  return here.length > 0 && here.every((c) => c.severity === "minor") ? "watch" : "focus";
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
  surface: "#FFFDF9",
  well: "#F1ECE4",
  line: "#E6DFD4",
  ink: "#141923",
  taupe: "#5F5952",
  onNight: "#FFFDF9",
  onNightSoft: "#C3C8D4",
  nightTrack: "#2E3546",
  good: "#1F513F",
  mid: "#B87333",
  low: "#B84A39",
  goodInk: "#1F513F",
  midInk: "#8A531F",
  lowInk: "#9C3A2B",
  goodLight: "#A9D3BD",
  midLight: "#E9B77F",
  lowLight: "#F0A08F",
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

async function drawShareCard(entry: Entry, selfie: string | null, sample = false): Promise<File> {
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
  const { result } = entry;
  const level = toneOfScore(result.clarity_index);
  const light = { good: INK.goodLight, mid: INK.midLight, low: INK.lowLight }[level];
  const accent = { good: INK.goodInk, mid: INK.midInk, low: INK.lowInk }[level];
  const heading = (value: string, x: number, y: number, align: CanvasTextAlign) => {
    ctx.font = `400 50px ${serif}`;
    wrap(ctx, value, 880, 2).forEach((line, i) => text(line, x, y + i * 60, `400 50px ${serif}`, INK.onNight, align));
  };
  const ring = (cx: number, cy: number, r: number) => {
    ctx.lineCap = "round";
    ctx.lineWidth = 18;
    ctx.strokeStyle = INK.nightTrack;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    if (result.clarity_index > 0) {
      ctx.strokeStyle = light;
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * result.clarity_index) / 100);
      ctx.stroke();
    }
  };

  ctx.fillStyle = INK.canvas;
  ctx.fillRect(0, 0, 1080, 1350);
  rounded(ctx, 40, 40, 1000, 850, 56);
  ctx.fillStyle = INK.ink;
  ctx.fill();

  text("clearprotocol", 96, 130, `400 50px ${serif}`, INK.onNight);
  if (sample) text("Sample, not a real scan", 984, 128, `600 30px ${sans}`, INK.midLight, "right");
  else text(longDate(entry.date), 984, 128, `400 28px ${sans}`, INK.onNightSoft, "right");
  ctx.fillStyle = INK.midLight;
  rounded(ctx, 96, 156, 72, 6, 3);
  ctx.fill();

  if (image) {
    const box = { x: 96, y: 200, w: 420, h: 520 };
    const scale = Math.max(box.w / image.naturalWidth, box.h / image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    ctx.save();
    rounded(ctx, box.x, box.y, box.w, box.h, 40);
    ctx.clip();
    ctx.drawImage(image, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
    ctx.restore();
    ring(762, 402, 158);
    text(String(result.clarity_index), 762, 446, `400 134px ${serif}`, INK.onNight, "center");
    text("Clarity Index", 762, 624, `500 30px ${sans}`, INK.onNightSoft, "center");
    text(TIER_LABEL[tierOf(result)], 762, 686, `400 40px ${serif}`, light, "center");
    heading(result.headline, 96, 794, "left");
  } else {
    ring(540, 410, 184);
    text(String(result.clarity_index), 540, 446, `400 166px ${serif}`, INK.onNight, "center");
    text("Clarity Index", 540, 512, `500 28px ${sans}`, INK.onNightSoft, "center");
    text(TIER_LABEL[tierOf(result)], 540, 674, `400 38px ${serif}`, light, "center");
    heading(result.headline, 540, 752, "center");
  }

  METRICS.forEach(([key, name, isRisk], i) => {
    const y = 950 + i * 62;
    const score = result.metrics[key].score;
    text(isRisk ? `${name} (lower is better)` : name, 80, y, `500 26px ${sans}`, INK.taupe);
    text(String(score), 1000, y, `400 34px ${serif}`, INK.ink, "right");
    ctx.fillStyle = INK.well;
    rounded(ctx, 80, y + 12, 920, 10, 5);
    ctx.fill();
    ctx.fillStyle = INK[toneOfMetric(score, isRisk)];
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
  text("Top focus", 114, 1215 + nudge, `600 24px ${sans}`, accent);
  focus.forEach((line, i) => text(line, 114, 1252 + nudge + i * 34, `400 28px ${sans}`));

  const small = sample
    ? "Illustrative sample. Not a real scan or medical advice."
    : "AI cosmetic estimate from one photo. Not medical advice.";
  text(small, 540, 1330, `400 22px ${sans}`, INK.taupe, "center");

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

/* Sits on the midnight cards, so it uses the light accents. */
function CountingRing({ score, size = 184 }: { score: number; size?: number }) {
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
    <div role="img" aria-label={`Clarity Index ${score} out of 100`} className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r="54" fill="none" strokeWidth="6" style={{ stroke: "var(--night-track)" }} />
        <circle
          cx="60"
          cy="60"
          r="54"
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={length}
          strokeDashoffset={length * (1 - value / 100)}
          opacity={value > 0 ? 1 : 0}
          style={{ stroke: TONE_LIGHT[toneOfScore(score)] }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span className="display" style={{ fontSize: Math.round(size * 0.35) }}>
          {Math.round(value)}
        </span>
        <span className="text-[var(--on-night-soft)]" style={{ fontSize: Math.max(10.5, Math.round(size * 0.066)) }}>
          Clarity Index
        </span>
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
        className="thumb absolute bottom-1 left-1 top-1 rounded-xl bg-[var(--night)] shadow-[0_2px_8px_rgba(20,25,35,0.28)]"
        style={{ width: `calc((100% - 0.5rem) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className={`press relative min-h-[44px] px-1 text-[13px] font-semibold leading-tight ${
            id === value ? "text-[var(--surface)]" : "text-[var(--taupe)]"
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
      <h4 className="text-[12px] font-semibold text-[var(--emerald)]">{title}</h4>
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

const AUTO_START_MS = 1600;

/* The measured badge appears as soon as the photo is taken. A clean read starts on its own;
   a problem waits so the user can retake first. */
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
  const { label, tone, pause } = photoStatus(draft.telemetry);
  const [held, setHeld] = useState(Boolean(draft.held));
  const auto = !pause && !held;
  const retake = draft.source === "camera" ? "Retake Photo" : "Choose Another";
  const analyze = useRef(onAnalyze);

  useEffect(() => {
    analyze.current = onAnalyze;
  });
  useEffect(() => {
    if (!auto) return;
    const timer = setTimeout(() => analyze.current(), AUTO_START_MS);
    return () => clearTimeout(timer);
  }, [auto, draft.dataUrl]);

  function again() {
    setHeld(true);
    onRetake();
  }

  return (
    <Stage title="Photo check" onClose={onClose}>
      <Portrait src={draft.dataUrl}>
        <p
          role="status"
          className="pop frost absolute inset-x-3 bottom-3 flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-[13px] font-semibold leading-snug"
        >
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: tone === "good" ? "var(--emerald)" : tone === "note" ? "var(--amber)" : "var(--terra)" }}
          />
          {label}
        </p>
      </Portrait>
      <p className={`mt-4 text-center ${soft}`}>{noWidow(draft.telemetry.userHint)}</p>
      {auto && (
        <div className="mx-auto mt-3 h-1 w-full max-w-[180px] overflow-hidden rounded-full bg-[var(--well)]" aria-hidden="true">
          <div className="countdown h-full w-full rounded-full bg-[var(--emerald)]" style={vars({ "--ms": `${AUTO_START_MS}ms` })} />
        </div>
      )}
      <p className="mt-2 text-center text-[12px] text-[var(--taupe)]">
        {noWidow(
          auto
            ? "Checked on your phone. Sending for analysis now."
            : "Checked on your phone. Nothing has been sent yet.",
        )}
      </p>
      <div className="mt-auto space-y-2 pt-4">
        <button type="button" onClick={pause ? again : onAnalyze} className="btn btn-ink w-full">
          {pause ? retake : "Analyze Now"}
        </button>
        <button type="button" onClick={pause ? onAnalyze : again} className="btn btn-soft w-full">
          {pause ? "Analyze Anyway" : retake}
        </button>
      </div>
    </Stage>
  );
}

function ScanScreen({ shot, onCancel }: { shot: Shot | null; onCancel: () => void }) {
  const [progress, setProgress] = useState(0);
  const [step, setStep] = useState(0);

  useEffect(() => {
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const seconds = (now - start) / 1000;
      setProgress(0.92 * (1 - Math.exp(-seconds / 7)));
      setStep(seconds > 7 ? 2 : seconds > 2.5 ? 1 : 0);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const t = shot?.telemetry;
  const allowance = !t
    ? "Separating light from skin"
    : t.glareDetected
      ? "Allowing for glare"
      : t.lightingQuality !== "optimal"
        ? "Allowing for the lighting"
        : t.colorCast !== "neutral"
          ? "Correcting for the color cast"
          : "Separating light from skin";
  const steps = ["Reading your photo", allowance, "Scoring clarity"];

  const status = (
    <div className="frost-in absolute inset-0 flex flex-col items-center justify-end p-6">
      <p role="status" key={step} className="enter display text-center text-[26px]">
        {steps[step]}
      </p>
      <div className="mt-4 h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-white/70" aria-hidden="true">
        <div className="h-full w-full origin-left rounded-full bg-[var(--night)]" style={{ transform: `scaleX(${progress})` }} />
      </div>
    </div>
  );

  return (
    <Stage title="Analyzing" onClose={onCancel}>
      {shot ? (
        <Portrait src={shot.dataUrl}>{status}</Portrait>
      ) : (
        <div className="relative mt-4 h-[320px]">{status}</div>
      )}
      <p className="mt-5 text-center text-[13px] text-[var(--taupe)]">Your score appears first, then your routine.</p>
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
              <path d="M2 11.25a10 10 0 0 1 20 0z" style={{ fill: day?.am ? "var(--emerald)" : "var(--well)" }} />
              <path d="M2 12.75a10 10 0 0 0 20 0z" style={{ fill: day?.pm ? "var(--emerald)" : "var(--well)" }} />
            </svg>
          </li>
        );
      })}
    </ul>
  );
}

const ZONE_READS: Record<ZoneKey, string> = {
  forehead_tzone: "Shine, congestion and fine lines. Window glare isn’t read as flaking.",
  cheeks_midface: "Redness, marks and texture. A natural flush isn’t counted as spots.",
  jawline_chin: "Breakouts and shaving irritation. Stubble isn’t counted as congestion.",
  under_eye: "Puffiness and shadow. The lighting is allowed for first.",
};

/* Before the first scan the hero is a working preview: tap a zone to see what gets read. */
function ZonePreview() {
  const [zone, setZone] = useState<ZoneKey>("cheeks_midface");
  const name = ZONES.find(([key]) => key === zone)![1];
  const looks = Object.fromEntries(ZONES.map(([key]) => [key, "neutral"])) as Record<ZoneKey, ZoneLook>;
  return (
    <>
      <div className="mt-3 flex items-center gap-3">
        <FaceMap looks={looks} selected={zone} onSelect={setZone} night />
        <div key={zone} className="enter min-h-[96px] flex-1" aria-live="polite">
          <p className="text-[15px] font-semibold text-[var(--amber-light)]">{name}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--on-night-soft)]">{noWidow(ZONE_READS[zone])}</p>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1" role="group" aria-label="What gets read">
        {ZONES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === zone}
            onClick={() => setZone(key)}
            className={`press min-h-[44px] rounded-full px-1 text-[12px] font-semibold ${
              key === zone ? "bg-white/[0.14] text-white" : "text-[var(--on-night-soft)]"
            }`}
          >
            <span className="whitespace-nowrap">{label}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/* Today's strong actives from the latest routine, in one line. */
function todayPlan(entry: Entry): string {
  const { am, pm } = scheduleFor(entry);
  if (!am.length && !pm.length) return "";
  const day = weekdayIndex(new Date());
  const names = (list: Cadence[]) => [...new Set(list.flatMap((c) => (c.active && c.days.includes(day) ? [c.active] : [])))];
  const morning = names(am);
  const evening = names(pm);
  if (evening.length) return `Tonight: ${evening.join(" and ")}`;
  if (morning.length) return `This morning: ${morning.join(" and ")}`;
  return "Today: gentle care, no strong actives";
}

function HomeHero({
  history,
  log,
  onOpen,
  onCamera,
  onLibrary,
  onSample,
  error,
  onRetry,
}: {
  history: Entry[];
  log: Log;
  onOpen: (e: Entry) => void;
  onCamera: () => void;
  onLibrary: () => void;
  onSample: () => void;
  error: string;
  onRetry?: () => void;
}) {
  const latest = history[0];
  const comparable = latest ? history.filter((e) => e.scale === latest.scale) : [];
  const baseline = comparable[comparable.length - 1];
  const delta = latest && baseline.id !== latest.id ? latest.result.clarity_index - baseline.result.clarity_index : null;
  const streak = streakOf(log);
  const plan = latest ? todayPlan(latest) : "";
  const progress =
    delta === null
      ? comparable.length < history.length
        ? "New scoring baseline"
        : "Your baseline"
      : delta === 0
        ? "Level with first scan"
        : `${delta > 0 ? "Up" : "Down"} ${Math.abs(delta)} since first scan`;

  return (
    <section className="card-night rise p-5" style={vars({ "--i": 1 })} aria-label="Your skin journey">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] font-semibold text-[var(--on-night-soft)]">
          {latest ? `Latest scan, ${shortDate(latest.date)}` : "Your first scan"}
        </p>
        <p
          className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold tabular-nums ${
            streak ? "bg-[var(--amber-light)] text-[var(--night)]" : "bg-white/10 text-[var(--on-night-soft)]"
          }`}
        >
          {streak ? `${streak}-day streak` : "No streak yet"}
        </p>
      </div>

      {latest ? (
        <>
          <h1 className="sr-only">Know your skin, over time.</h1>
          <button
            type="button"
            onClick={() => onOpen(latest)}
            aria-label={`Clarity Index ${latest.result.clarity_index}, ${progress}. Open your latest scan.`}
            className="press mt-3 flex w-full items-center gap-4 text-left"
          >
            <CountingRing score={latest.result.clarity_index} size={124} />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold" style={{ color: TONE_LIGHT[toneOfScore(latest.result.clarity_index)] }}>
                {TIER_LABEL[tierOf(latest.result)]}
              </span>
              <span className="display mt-1 line-clamp-3 text-[21px] max-[359px]:text-[17px]">{latest.result.headline}</span>
              <span className="mt-2 inline-block rounded-full bg-white/10 px-2.5 py-1 text-[12px] font-semibold tabular-nums">
                {progress}
              </span>
            </span>
          </button>
          {plan && (
            <p className="mt-4 rounded-2xl bg-white/[0.07] px-3.5 py-3 text-[13px] font-semibold leading-snug">{plan}</p>
          )}
        </>
      ) : (
        <>
          <h1 className="display mt-3 text-[32px]">Know your skin, over&nbsp;time.</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--on-night-soft)]">
            {noWidow("One photo gives you a Clarity Index and a routine for morning and evening.")}
          </p>
          <ZonePreview />
        </>
      )}

      {error && (
        <div role="alert" className="mt-4 rounded-2xl bg-[var(--terra-wash)] px-4 py-3 text-[14px] text-[var(--terra-ink)]">
          <p>{noWidow(error)}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className="press min-h-[44px] font-semibold underline">
              Retry this photo
            </button>
          )}
        </div>
      )}

      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onCamera} className="btn btn-ivory flex-1 !px-3 !text-[14.5px]">
          <Icon d={ICONS.camera} />
          Take Selfie & Scan
        </button>
        <button type="button" onClick={onLibrary} aria-label="Upload Photo" className="btn btn-ghost !px-4 !text-[14.5px]">
          <Icon d={ICONS.upload} />
          <span className="max-[359px]:sr-only">Upload</span>
        </button>
      </div>
      <button
        type="button"
        onClick={onSample}
        className="press -mb-2.5 mt-1 min-h-[44px] w-full text-[13px] font-semibold text-[var(--on-night-soft)] underline decoration-white/30 underline-offset-4"
      >
        View Sample Audit
      </button>
    </section>
  );
}

function GoalBar({ value, onChange }: { value: Goal; onChange: (goal: Goal) => void }) {
  const rail = useRef<HTMLDivElement>(null);
  /* Brings the chosen goal into view without moving the page. */
  useEffect(() => {
    const track = rail.current;
    const chip = track?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!track || !chip) return;
    const left = chip.offsetLeft - 16;
    const visible = chip.offsetLeft >= track.scrollLeft && chip.offsetLeft + chip.offsetWidth <= track.scrollLeft + track.clientWidth;
    if (!visible) track.scrollTo({ left });
  }, [value]);

  return (
    <section className="rise" style={vars({ "--i": 2 })} aria-label="Main goal">
      <h2 className={`${overline} mb-1.5 px-1`}>Main goal</h2>
      <div ref={rail} className="no-scrollbar relative -mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 py-1">
        {GOALS.map((goal) => (
          <button
            key={goal}
            type="button"
            aria-pressed={value === goal}
            onClick={() => onChange(goal)}
            className={`press min-h-[44px] shrink-0 snap-start whitespace-nowrap rounded-full border px-4 text-[13px] font-semibold ${
              value === goal
                ? "border-[var(--night)] bg-[var(--night)] text-[var(--surface)]"
                : "border-[var(--line)] bg-[var(--surface)]"
            }`}
          >
            {goal}
          </button>
        ))}
      </div>
    </section>
  );
}

/* Everything that rarely changes sits behind one summary row. */
function ProfileRow({
  context,
  harsh,
  onChoose,
  onForget,
}: {
  context: Context;
  harsh: Irritant[];
  onChoose: (patch: Partial<Context>) => void;
  onForget: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const count = context.filters.length;
  const summary = [
    context.skinFeel,
    context.routine === "None" ? "No routine" : context.routine,
    context.budget,
    `${count}\u00a0${count === 1 ? "Allergen" : "Allergens"}`,
  ];

  return (
    <section className="card rise overflow-hidden" style={vars({ "--i": 3 })} aria-label="Skin profile">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="profile-panel"
        className="press flex min-h-[64px] w-full items-center gap-3 px-4 py-2.5 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[12px] text-[var(--taupe)]">Skin profile, budget and allergens</span>
          <span className="block text-[14px] font-semibold leading-snug">{summary.join(" · ")}</span>
        </span>
        <Icon d={ICONS.down} className={`thumb h-4 w-4 shrink-0 text-[var(--taupe)] ${open ? "rotate-180" : ""}`} />
      </button>

      <div id="profile-panel" className="expander" data-open={open}>
        <div inert={!open}>
          <div className="space-y-4 border-t border-[var(--line)] p-4">
            <div>
              <p className={`${overline} mb-2`}>Skin feel</p>
              <Segmented<SkinFeel> label="Skin feel" options={same(FEELS)} value={context.skinFeel} onChange={(skinFeel) => onChoose({ skinFeel })} />
            </div>
            <div>
              <p className={`${overline} mb-2`}>Routine level</p>
              <Segmented<Routine>
                label="Routine level"
                options={[
                  ["None", "No routine"],
                  ["Basic", "Basic"],
                  ["Heavy", "Heavy"],
                ]}
                value={context.routine}
                onChange={(routine) => onChoose({ routine })}
              />
            </div>
            <div>
              <p className={`${overline} mb-2`}>Budget</p>
              <Segmented<Budget> label="Budget" options={same(BUDGETS)} value={context.budget} onChange={(budget) => onChoose({ budget })} />
              <p className="mt-2 text-[12px] text-[var(--taupe)]">{BUDGET_HINTS[context.budget]}</p>
            </div>
            <FilterList
              selected={context.filters}
              harsh={harsh}
              onChange={(filters) => onChoose({ filters })}
              onForget={onForget}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function FilterList({
  selected,
  harsh,
  onChange,
  onForget,
}: {
  selected: Filter[];
  harsh: Irritant[];
  onChange: (f: Filter[]) => void;
  onForget: (key: string) => void;
}) {
  return (
    <fieldset>
      <legend className={overline}>Allergens & safety filters</legend>
      <ul className="mt-1 divide-y divide-[var(--line)]">
        {FILTERS.map(([id, hint]) => (
          <li key={id}>
            <label className="flex min-h-[56px] cursor-pointer items-center gap-3 py-2">
              <input
                type="checkbox"
                checked={selected.includes(id)}
                onChange={() =>
                  onChange(selected.includes(id) ? selected.filter((f) => f !== id) : [...selected, id])
                }
                className="h-5 w-5 shrink-0 accent-[var(--night)]"
              />
              <span>
                <span className="block text-[14px] font-semibold">{id}</span>
                <span className="block text-[12px] leading-snug text-[var(--taupe)]">{hint}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {harsh.length > 0 && (
        <div className="border-t border-[var(--line)] py-3">
          <p className="text-[14px] font-semibold">Marked too harsh</p>
          <p className="text-[12px] text-[var(--taupe)]">Left out of new routines. Tap one to allow it again.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {harsh.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => onForget(item.key)}
                aria-label={`Allow ${item.label} again`}
                className="press flex min-h-[44px] items-center gap-2 rounded-full bg-[var(--terra-wash)] px-4 text-[13px] font-semibold text-[var(--terra-ink)]"
              >
                {item.label}
                <Icon d={ICONS.close} className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="border-t border-[var(--line)] pt-3 text-[12px] text-[var(--taupe)]">
        {noWidow("Routine steps are checked by ingredient name. Read each product’s full ingredient list too.")}
      </p>
    </fieldset>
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
            <stop offset="0" style={{ stopColor: "var(--emerald)", stopOpacity: 0.18 }} />
            <stop offset="1" style={{ stopColor: "var(--emerald)", stopOpacity: 0 }} />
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
            <path d={line} fill="none" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--emerald)" }} />
          </>
        )}
        {scores.map((s, i) => (
          <circle key={series[i].id} cx={x(i)} cy={y(s)} r={i === last ? 4.5 : 2.75} strokeWidth="2" style={{ fill: i === last ? "var(--emerald)" : "var(--surface)", stroke: "var(--emerald)" }} />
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
            <span className="display mt-1 text-[52px]" style={{ color: TONE_INK[toneOfScore(entry.result.clarity_index)] }}>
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
                      <span className={`block text-[12px] font-semibold ${change === 0 ? "" : better ? "text-[var(--emerald)]" : "text-[var(--terra-ink)]"}`}>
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
  log,
  onOpen,
  onClear,
}: {
  history: Entry[];
  log: Log;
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
          <section className="card p-5" aria-label="This week">
            <h2 className={`${overline} mb-3`}>This week’s check-ins</h2>
            <Week log={log} />
            <p className="mt-3 text-[12px] text-[var(--taupe)]">
              {noWidow("Top half is your morning, bottom half your evening. One checked step keeps the streak.")}
            </p>
          </section>
          {picking && (
            <p role="status" className="enter rounded-2xl bg-[var(--emerald-wash)] px-4 py-3 text-[14px] font-semibold text-[var(--emerald)]">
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
                    <span className="display w-12 shrink-0 text-[32px]" style={{ color: TONE_INK[toneOfScore(entry.result.clarity_index)] }}>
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
                          picked ? "border-[var(--emerald)] bg-[var(--emerald)] text-[var(--surface)]" : "border-[var(--line)]"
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
                Delete all saved scans, checkmarks, streak, skin memory and settings from this device? This can’t be undone.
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
    <section className="card-night rise p-5">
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
          <p className="text-[15px] font-semibold" style={{ color: TONE_LIGHT[toneOfScore(result.clarity_index)] }}>
            {TIER_LABEL[tierOf(result)]}
          </p>
          <p className="text-[13px] leading-snug text-[var(--on-night-soft)]">{entry.goal}</p>
          <p className="text-[13px] leading-snug text-[var(--on-night-soft)]">{entry.skinFeel} skin</p>
        </div>
      </div>

      <div className="mt-3 flex justify-center">
        <CountingRing score={result.clarity_index} />
      </div>
      <h1 className="display mt-4 text-center text-[28px]">{noWidow(result.headline)}</h1>

      {warrantsDermatologist(tierOf(result), result.concerns) && (
        <div role="note" className="mt-4 rounded-2xl bg-[var(--surface)] p-4 text-[var(--ink)]">
          <p className="text-[14px] font-semibold text-[var(--terra-ink)]">Worth a dermatologist visit</p>
          <p className="mt-1 text-[13.5px] leading-relaxed">{noWidow(result.see_professional || DERM_NOTE)}</p>
        </div>
      )}

      <ul className="mt-6 space-y-3.5">
        {METRICS.map(([key, name, isRisk], i) => {
          const score = result.metrics[key].score;
          const tone = toneOfMetric(score, isRisk);
          return (
            <li key={key}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] font-semibold">
                  {name}
                  {isRisk && <span className="font-normal text-[var(--on-night-soft)]"> (lower is better)</span>}
                </span>
                <span className="display text-[20px]">
                  {score}
                  <span className="sr-only">, {TONE_WORD[tone]}</span>
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--night-track)]" aria-hidden="true">
                <div
                  className="grow h-full rounded-full"
                  style={vars({ width: `${score}%`, background: TONE_LIGHT[tone], "--i": i })}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-[12px] text-[var(--on-night-soft)]">
        {noWidow("Green is on track, gold is worth watching, terracotta needs work.")}
      </p>
    </section>
  );
}

function RefineCard({
  question,
  onSubmit,
}: {
  question: Question;
  onSubmit: (answers: Answer[]) => void;
}) {
  const [picked, setPicked] = useState("");
  return (
    <section className="card rise p-5" style={vars({ "--i": 1 })} aria-label="Refine your audit">
      <h2 className={heading}>Refine Your Audit</h2>
      <p className={`mt-1 ${soft}`}>One answer a photo can’t give.</p>
      <fieldset className="mt-4">
        <legend className="text-[15px] font-semibold leading-snug">{noWidow(question.question)}</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {question.options.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={picked === option}
              onClick={() => setPicked(option)}
              className={`press min-h-[44px] flex-1 whitespace-nowrap rounded-full border px-4 text-[13px] font-semibold ${
                picked === option
                  ? "border-[var(--night)] bg-[var(--night)] text-[var(--surface)]"
                  : "border-[var(--line)] bg-[var(--surface)]"
              }`}
            >
              {option}
            </button>
          ))}
        </div>
      </fieldset>
      <button
        type="button"
        disabled={!picked}
        onClick={() => onSubmit([{ question: question.question, answer: picked }])}
        className="btn btn-ink mt-4 w-full"
      >
        Recalculate Score & Routine
      </button>
    </section>
  );
}

function ReadNotes({ result }: { result: StoredResult }) {
  const features = result.natural_features ?? [];
  /* A dermatologist recommendation sits with the score, so it isn't repeated here. */
  const remark = warrantsDermatologist(tierOf(result), result.concerns) ? "" : result.see_professional;
  if (!result.photo_note && !features.length && !remark) return null;
  return (
    <section className="card space-y-3 p-5" aria-label="About this read">
      {remark && (
        <p className="rounded-2xl bg-[var(--terra-wash)] p-4 text-[14px] font-medium leading-relaxed text-[var(--terra-ink)]">
          {noWidow(remark)}
        </p>
      )}
      {features.length > 0 && (
        <div>
          <h2 className="text-[14px] font-semibold text-[var(--emerald)]">Not counted against you</h2>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {features.map((feature) => (
              <li key={feature} className="rounded-full bg-[var(--emerald-wash)] px-3 py-1.5 text-[12.5px] leading-snug text-[var(--emerald)]">
                {capitalize(feature)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.photo_note && (
        <p className={soft}>
          <span className="font-semibold text-[var(--ink)]">About this photo. </span>
          {noWidow(result.photo_note)}
        </p>
      )}
    </section>
  );
}

const FACE_OUTLINE =
  "M100 18 C148 18 166 56 165 100 C165 128 163 147 156 167 C147 193 124 227 100 228 C76 227 53 193 44 167 C37 147 35 128 35 100 C34 56 52 18 100 18 Z";

function FaceLines({ stroke }: { stroke: string }) {
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.1" style={{ stroke, pointerEvents: "none" }}>
      <path d={FACE_OUTLINE} opacity="0.55" />
      <path d="M36 108 C27 104 25 122 31 134 C34 141 38 142 41 140 M164 108 C173 104 175 122 169 134 C166 141 162 142 159 140" opacity="0.4" />
      <path d="M59 97 C67 90 79 89 89 95 M111 95 C121 89 133 90 141 97" opacity="0.6" />
      <path d="M62 108 C69 101 80 101 87 108 C80 113 69 113 62 108 Z M113 108 C120 101 131 101 138 108 C131 113 120 113 113 108 Z" opacity="0.6" />
      <circle cx="74.5" cy="107" r="2.6" opacity="0.5" />
      <circle cx="125.5" cy="107" r="2.6" opacity="0.5" />
      <path d="M97 104 C96 120 92 134 89 143 C93 148 96 147 100 150 C104 147 107 148 111 143" opacity="0.45" />
      <path d="M80 179 C87 176 93 172 100 176 C107 172 113 176 120 179 C113 186 107 189 100 189 C93 189 87 186 80 179 Z M80 179 C91 181 109 181 120 179" opacity="0.55" />
    </g>
  );
}

/* The four-zone diagram. `night` is the version on the dark home card. */
function FaceMap({
  looks,
  selected,
  onSelect,
  night = false,
}: {
  looks: Record<ZoneKey, ZoneLook>;
  selected: ZoneKey;
  onSelect: (key: ZoneKey) => void;
  night?: boolean;
}) {
  return (
    <svg
      viewBox="20 12 160 222"
      className={night ? "block w-[118px] shrink-0" : "mx-auto mt-2 block w-full max-w-[200px]"}
      aria-hidden="true"
    >
      <path d={FACE_OUTLINE} style={{ fill: night ? "rgba(255,255,255,0.05)" : "var(--surface)" }} />
      {ZONES.map(([key]) => {
        const look = looks[key];
        const active = key === selected;
        const color = night ? (active ? "var(--amber-light)" : "#ffffff") : STATUS_STYLE[look].color;
        const opacity = night ? (active ? 0.7 : 0.1) : look === "hidden" ? (active ? 0.14 : 0.03) : active ? 0.46 : 0.14;
        return ZONE_PATHS[key].map((d, i) => (
          <path
            key={`${key}-${i}`}
            d={d}
            onClick={() => onSelect(key)}
            className="zone"
            strokeWidth="1.2"
            strokeDasharray={look === "hidden" ? "3 3" : undefined}
            fillOpacity={opacity}
            strokeOpacity={active ? 1 : look === "hidden" ? 0.55 : 0.34}
            style={{ fill: color, stroke: color }}
          />
        ));
      })}
      <FaceLines stroke={night ? "#ffffff" : "var(--ink)"} />
    </svg>
  );
}

function ZoneExplorer({ result }: { result: StoredResult }) {
  const looks = Object.fromEntries(ZONES.map(([key]) => [key, zoneLook(result, key)])) as Record<ZoneKey, ZoneLook>;
  const first =
    ZONES.find(([key]) => looks[key] === "focus")?.[0] ??
    ZONES.find(([key]) => looks[key] === "watch")?.[0] ??
    "forehead_tzone";
  const [selected, setSelected] = useState<ZoneKey>(first);
  const zone = result.zone_analysis![selected];
  const look = looks[selected];
  const name = ZONES.find(([key]) => key === selected)![1];

  return (
    <section className="card p-5" aria-label="Facial zone map">
      <h2 className={heading}>Zone by zone</h2>
      <p className={`mt-1 ${soft}`}>Tap the face or a zone name.</p>
      <FaceMap looks={looks} selected={selected} onSelect={setSelected} />
      <div className="mt-3 grid grid-cols-2 gap-2">
        {ZONES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === selected}
            onClick={() => setSelected(key)}
            className={`press flex min-h-[48px] items-center gap-2 rounded-2xl border px-3 text-left text-[12.5px] font-semibold leading-tight ${
              key === selected ? "border-[var(--night)] bg-[var(--well)]" : "border-[var(--line)]"
            }`}
          >
            <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: STATUS_STYLE[looks[key]].color }} />
            <span>{keepWords(label)}</span>
          </button>
        ))}
      </div>
      <div key={selected} className="well enter mt-3 p-4" aria-live="polite">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-[15px] font-semibold">{name}</h3>
          <span className="shrink-0 text-[12px] font-semibold" style={{ color: STATUS_STYLE[look].ink }}>
            {STATUS_STYLE[look].word}
          </span>
        </div>
        <p className={`mt-1.5 ${soft}`}>{noWidow(zone.observation)}</p>
        <p className="mt-2 text-[14px] leading-relaxed">
          <span className="font-semibold text-[var(--emerald)]">Care: </span>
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
  cadence,
  day,
  isToday,
  checked,
  onToggle,
  onSwap,
}: {
  step: AnyStep;
  number: number;
  budget?: Budget;
  cadence?: Cadence;
  day: number;
  isToday: boolean;
  checked: boolean;
  onToggle: () => void;
  onSwap?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailed = "step_title" in step ? step : null;
  const title = stepName(step);
  const usage = "step_title" in step ? step.usage || firstSentence(step.application_protocol) : step.how;
  const scheduled = !cadence || cadence.days.includes(day);
  const rest = !scheduled && cadence?.offDay === "rest";
  const plain = !scheduled && cadence?.offDay === "plain";
  const on = checked && isToday && !rest;
  const next = rest && cadence ? DAY_LONG[[1, 2, 3, 4, 5, 6, 7].map((n) => (day + n) % 7).find((d) => cadence.days.includes(d)) ?? day] : "";

  return (
    <li className="card rise overflow-hidden" style={vars({ "--i": number - 1 })}>
      <div className="flex gap-3 p-4">
        <button
          type="button"
          role="checkbox"
          aria-checked={on}
          aria-label={`Step ${number} done today: ${title}`}
          disabled={!isToday || rest}
          onClick={onToggle}
          className="press -m-1.5 flex h-12 w-12 shrink-0 items-center justify-center disabled:opacity-45"
        >
          <span
            className={`relative flex h-9 w-9 items-center justify-center rounded-full border text-[13px] font-semibold tabular-nums ${
              on ? "border-[var(--emerald)] bg-[var(--emerald)]" : "border-[var(--line)] bg-[var(--surface)]"
            }`}
          >
            <span className={on ? "opacity-0" : ""}>{number}</span>
            <svg viewBox="0 0 24 24" className="absolute h-5 w-5" fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: "var(--surface)" }} aria-hidden="true">
              <path className="draw" d="M5 12.5 10 17l9-10" />
            </svg>
          </span>
        </button>
        <div className="min-w-0 flex-1">
          {detailed && <p className="text-[12px] text-[var(--taupe)]">{detailed.vehicle_type}</p>}
          <h3 className={`text-[16px] font-semibold leading-snug ${on ? "text-[var(--emerald)]" : rest ? "text-[var(--taupe)]" : ""}`}>
            {title}
          </h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <p className="rounded-full bg-[var(--olive-wash)] px-2.5 py-1 text-[12px] font-semibold leading-snug text-[var(--olive)]">
              {stepActive(step)}
            </p>
            {cadence?.active && (
              <p className="rounded-full bg-[var(--amber-wash)] px-2.5 py-1 text-[12px] font-semibold leading-snug text-[var(--amber-ink)]">
                {cadence.label}
              </p>
            )}
          </div>
          {rest ? (
            <p className="mt-2 text-[14px] leading-relaxed text-[var(--taupe)]">
              Rest {isToday ? "today" : "that day"}. Next: {next}.
            </p>
          ) : (
            <p className="mt-2 text-[14px] leading-relaxed">{noWidow(usage)}</p>
          )}
          {plain && (
            <p className="mt-1.5 text-[12.5px] font-semibold leading-snug text-[var(--amber-ink)]">
              {noWidow(`Use a plain version ${isToday ? "today" : "that day"}, without ${cadence!.active}.`)}
            </p>
          )}
          {detailed?.swapped_from && (
            <p className="mt-1.5 text-[12px] font-semibold text-[var(--emerald)]">Gentler swap for {detailed.swapped_from}</p>
          )}
        </div>
      </div>
      {detailed && (
        <>
          <div className="flex items-stretch border-t border-[var(--line)]">
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              aria-expanded={expanded}
              className="flex min-h-[48px] flex-1 items-center justify-between gap-2 px-4 text-[13px] font-semibold text-[var(--taupe)] active:bg-[var(--well)] max-[359px]:px-3 max-[359px]:text-[12px]"
            >
              Formula & Science
              <Icon d={ICONS.down} className={`thumb h-4 w-4 ${expanded ? "rotate-180" : ""}`} />
            </button>
            {onSwap && (
              <button
                type="button"
                onClick={onSwap}
                aria-label={`Too harsh, swap step ${number}: ${title}`}
                className="min-h-[48px] shrink-0 border-l border-[var(--line)] px-4 text-[13px] font-semibold text-[var(--terra-ink)] active:bg-[var(--terra-wash)] max-[359px]:px-3 max-[359px]:text-[12px]"
              >
                Too Harsh / Swap
              </button>
            )}
          </div>
          {expanded && (
            <div className="enter space-y-3 px-4 pb-4 pt-1">
              <Field title="Mechanism of action">{detailed.mechanism}</Field>
              <Field title="Application rules">{detailed.application_protocol}</Field>
              {detailed.example_products.length > 0 && (
                <div>
                  <h4 className="text-[12px] font-semibold text-[var(--emerald)]">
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

/* Seven days of the current week. A dot marks a day with a strong active. */
function WeekStrip({ schedule, day, onDay }: { schedule: WeeklySchedule; day: number; onDay: (d: number) => void }) {
  const now = new Date();
  const today = weekdayIndex(now);
  const active = (d: number, list: Cadence[]) => list.flatMap((c) => (c.active && c.days.includes(d) ? [c.active] : []));
  const morning = [...new Set(active(day, schedule.am))];
  const evening = [...new Set(active(day, schedule.pm))];
  const paced = [...schedule.am, ...schedule.pm].some((c) => c.active);
  const parts = [
    morning.length ? `${morning.join(" and ")} in the morning` : "",
    evening.length ? `${evening.join(" and ")} at night` : "",
  ].filter(Boolean);
  const when = day === today ? "Today" : DAY_LONG[day];
  const summary = !paced
    ? "Every step in this routine is daily."
    : parts.length
      ? `${when}: ${parts.join(", ")}.`
      : `${when}: no strong actives. Cleanse, hydrate and protect.`;

  return (
    <div className="card mt-3 p-3">
      <div className="grid grid-cols-7 gap-1" role="group" aria-label="This week’s plan">
        {DAY_LONG.map((name, d) => {
          const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d - today, 12);
          const strong = active(d, schedule.am).length + active(d, schedule.pm).length > 0;
          const selected = d === day;
          return (
            <button
              key={name}
              type="button"
              aria-pressed={selected}
              aria-label={`${name}${d === today ? ", today" : ""}${strong ? ", strong active day" : ""}`}
              onClick={() => onDay(d)}
              className={`press flex min-h-[58px] flex-col items-center justify-center gap-0.5 rounded-full border ${
                selected
                  ? "border-[var(--night)] bg-[var(--night)] text-[var(--surface)]"
                  : d === today
                    ? "border-[var(--night)]"
                    : "border-transparent bg-[var(--well)]"
              }`}
            >
              <span className={`text-[10.5px] ${selected ? "" : "text-[var(--taupe)]"}`}>{name.slice(0, 1)}</span>
              <span className="text-[14px] font-semibold tabular-nums">{date.getDate()}</span>
              <span className={`h-1.5 w-1.5 rounded-full ${strong ? "bg-[var(--amber)]" : "bg-transparent"}`} />
            </button>
          );
        })}
      </div>
      <p className="mt-2.5 px-1 text-[13px] leading-snug" aria-live="polite">
        {noWidow(summary)}
      </p>
    </div>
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
              <span className="font-semibold text-[var(--emerald)]">Instead: </span>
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
                <span className="font-semibold text-[var(--emerald)]">Instead: </span>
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
  onSwap,
  swapped,
  onUndo,
  schedule,
  note,
}: {
  note?: string;
  schedule: WeeklySchedule;
  result: StoredResult;
  budget?: Budget;
  done: string[];
  streak: number;
  planning: boolean;
  reading: boolean;
  failed: boolean;
  onRetry?: () => void;
  onToggle: (key: string) => void;
  onSwap?: (slot: Slot, index: number) => void;
  swapped: string;
  onUndo: () => void;
}) {
  const [tab, setTab] = useState<Tab>("am");
  const protocol = PROTOCOLS[tierOf(result)];
  const easing = [...schedule.am, ...schedule.pm].some((c) => c.active && c.days.length <= 2);
  const todayIndex = weekdayIndex(new Date());
  /* Null follows today, even if the app stays open past midnight. */
  const [picked, setPicked] = useState<number | null>(null);
  const day = picked ?? todayIndex;
  const isToday = day === todayIndex;
  /* Steps that rest today don't count against today's progress. */
  const keys = (slot: Slot) =>
    (slot === "am" ? result.am_routine : result.pm_routine).flatMap((_, i) => {
      const c = schedule[slot][i];
      return !c || c.days.includes(todayIndex) || c.offDay !== "rest" ? [`${slot}-${i}`] : [];
    });
  const relevant = tab === "avoid" ? [...keys("am"), ...keys("pm")] : keys(tab);
  const completed = relevant.filter((k) => done.includes(k)).length;
  const ratio = relevant.length ? completed / relevant.length : 0;
  const scope = tab === "am" ? "Morning" : tab === "pm" ? "Evening" : "Today";
  const scheduled = schedule.am.length + schedule.pm.length > 0;

  return (
    <section aria-label="Your protocol">
      <h2 className={`${heading} px-1`}>Your protocol</h2>
      <div className="mb-3 mt-1.5 px-1">
        <p className="text-[15px] font-semibold text-[var(--emerald)]">{protocol.name}</p>
        <p className="mt-0.5 text-[13px] leading-snug text-[var(--taupe)]">{noWidow(protocol.note)}</p>
      </div>
      <div className="frost sticky top-[calc(env(safe-area-inset-top)+3.9rem)] z-10 rounded-[22px] border border-[var(--line)] p-1.5 shadow-[0_12px_28px_-14px_rgba(20,25,35,0.3)]">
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
            <div className="fill h-full w-full rounded-full bg-[var(--emerald)]" style={{ transform: `scaleX(${ratio})` }} />
          </div>
          <p className="shrink-0 text-[12px] font-semibold tabular-nums">
            {completed} of {relevant.length}
          </p>
        </div>
      </div>

      {scheduled && tab !== "avoid" && <WeekStrip schedule={schedule} day={day} onDay={(d) => setPicked(d === todayIndex ? null : d)} />}
      {scheduled && tab !== "avoid" && easing && (
        <p className="mt-2 px-1 text-[13px] leading-snug text-[var(--taupe)]">
          {noWidow("Stronger steps start on two days a week. Add a third only after two calm weeks.")}
        </p>
      )}

      <p role="status" className="my-3 px-1 text-[13px] text-[var(--taupe)]">
        {!isToday && tab !== "avoid"
          ? `Previewing ${DAY_LONG[day]}. Check-offs are for today.`
          : note
          ? note
          : relevant.length > 0 && completed === relevant.length
          ? `${scope} complete. ${streak}-day streak.`
          : streak
            ? `${streak}-day streak. Check off steps as you go.`
            : "Check off a step to start your streak."}
      </p>

      {swapped && (
        <div role="status" className="enter mb-3 flex items-center gap-3 rounded-2xl bg-[var(--night)] py-2 pl-4 pr-2 text-[var(--surface)]">
          <p className="flex-1 py-1 text-[13px] leading-snug">{noWidow(swapped)}</p>
          <button type="button" onClick={onUndo} className="press min-h-[44px] shrink-0 rounded-xl px-3 text-[13px] font-semibold text-[var(--amber-light)]">
            Undo
          </button>
        </div>
      )}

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
            <button type="button" onClick={onRetry} className="press min-h-[44px] font-semibold text-[var(--emerald)]">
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
                cadence={schedule[tab][i]}
                day={day}
                isToday={isToday}
                checked={done.includes(`${tab}-${i}`)}
                onToggle={() => onToggle(`${tab}-${i}`)}
                onSwap={planning || !onSwap ? undefined : () => onSwap(tab, i)}
              />
            ))}
          </ol>
        )}
      </div>

      {tab !== "avoid" && !!result.compatibility_notes?.length && (
        <div className="mt-2.5">
          <Disclosure title="Compatibility checks">
            <ul className="divide-y divide-[var(--line)]">
              {result.compatibility_notes.map((note) => (
                <li key={note} className={`py-3 ${soft}`}>
                  {noWidow(note)}
                </li>
              ))}
            </ul>
          </Disclosure>
        </div>
      )}
    </section>
  );
}

function ShareSection({ entry, photo, sample = false }: { entry: Entry; photo: string | null; sample?: boolean }) {
  const [includePhoto, setIncludePhoto] = useState(false);
  const [card, setCard] = useState<{ file: File; url: string; withPhoto: boolean } | null>(null);
  const [message, setMessage] = useState("");
  const urlRef = useRef("");
  const selfie = includePhoto ? photo : null;
  const ready = card?.withPhoto === Boolean(selfie);

  useEffect(() => {
    let live = true;
    drawShareCard(entry, selfie, sample).then(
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
  }, [entry, selfie, sample]);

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
        {sample ? (
          <p className="min-w-0 text-[13px] leading-relaxed text-[var(--taupe)]">
            {noWidow("After your own scan you can share or save this as an image, with or without your selfie.")}
          </p>
        ) : (
          <div className="min-w-0">
            <label className={`flex min-h-[44px] items-center gap-3 text-[14px] font-semibold ${photo ? "cursor-pointer" : "opacity-50"}`}>
              <input
                type="checkbox"
                checked={includePhoto}
                disabled={!photo}
                onChange={() => setIncludePhoto(!includePhoto)}
                className="h-5 w-5 shrink-0 accent-[var(--night)]"
              />
              Include my selfie
            </label>
            <p className="mt-1 text-[12px] leading-snug text-[var(--taupe)]">
              {photo
                ? "Off by default. It appears only on the image you choose to share."
                : "Photos aren’t saved, so this is only available right after a scan."}
            </p>
          </div>
        )}
      </div>
      {!sample && (
        <button type="button" onClick={share} disabled={!ready} className="btn btn-ink mt-4 w-full">
          <Icon d={ICONS.share} />
          Share Card
        </button>
      )}
      {message && (
        <p role="status" className="mt-2 text-center text-[13px] text-[var(--taupe)]">
          {message}
        </p>
      )}
    </section>
  );
}

function CostTable({ cost }: { cost: CostEstimate }) {
  return (
    <div className="py-4">
      <h3 className="text-[15px] font-semibold">Monthly cost estimate</h3>
      <dl className="mt-2 space-y-1.5">
        {BUDGETS.map((tier) => (
          <div
            key={tier}
            className={`flex items-baseline justify-between rounded-2xl border px-3.5 py-2.5 ${
              tier === cost.selected ? "border-[var(--night)] bg-[var(--well)]" : "border-[var(--line)]"
            }`}
          >
            <dt className="text-[13px] font-semibold">
              {tier}
              {tier === cost.selected && <span className="font-normal text-[var(--taupe)]"> (your budget)</span>}
            </dt>
            <dd className="display text-[19px]">
              ${cost.tiers[tier].low}–{cost.tiers[tier].high}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[12px] text-[var(--taupe)]">
        {noWidow("A rough US range for one month of these product types. Not live prices.")}
      </p>
    </div>
  );
}

function Deeper({ entry, budget }: { entry: Entry; budget: Budget }) {
  const { result } = entry;
  const profile = result.skin_profile_summary;
  const roadmap: Record<string, Phase> | undefined = result.roadmap;
  const clear = tierOf(result) === "clear";
  const am = detailed(result.am_routine);
  const pm = detailed(result.pm_routine);
  /* Worked out from the routine on screen, so it follows any swap. */
  const cost = am.length || pm.length ? estimateMonthlyCost(am, pm, entry.budget ?? budget) : null;
  const plan = roadmap ? `8-Week ${clear ? "Maintenance " : ""}Roadmap` : result.timeline?.length ? "What to expect" : "";
  return (
    <>
      {(plan || cost) && (
        <Disclosure title={plan ? (cost ? `${plan} & Monthly Cost` : plan) : "Monthly cost estimate"}>
          <div className="divide-y divide-[var(--line)]">
            {cost && <CostTable cost={cost} />}
            {roadmap
              ? PHASES.map(([key, when, name, upkeep]) => (
                  <div key={key} className="space-y-2 py-4">
                    <h3 className="text-[15px] font-semibold">{when}</h3>
                    <p className="!mt-0 text-[13px] text-[var(--taupe)]">{clear ? upkeep : name}</p>
                    <Field title="Expect">{roadmap[key].expect}</Field>
                    <Field title="Do">{roadmap[key].do_this}</Field>
                    <Field title="Watch for">{roadmap[key].watch_for}</Field>
                  </div>
                ))
              : result.timeline?.map((t, i) => (
                  <div key={i} className="py-3">
                    <Field title={t.weeks}>{t.expect}</Field>
                  </div>
                ))}
          </div>
        </Disclosure>
      )}

      <Disclosure title="Skin profile & habits">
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
        {!!result.lifestyle_factors?.length && (
          <ul className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
            {result.lifestyle_factors.map((f, i) => (
              <li key={i} className="py-3.5">
                <h3 className="text-[15px] font-semibold">{f.title}</h3>
                <p className="mt-1 text-[14px] leading-relaxed">{noWidow(f.action)}</p>
                <p className={`mt-1 ${soft}`}>{noWidow(f.why)}</p>
              </li>
            ))}
          </ul>
        )}
      </Disclosure>

      <Notes
        items={[
          ...(entry.filters?.length ? [`Filters used: ${entry.filters.join(", ")}.`] : []),
          ...result.cautions,
        ]}
      />
    </>
  );
}

/* ----------------------------------------------------------------- sample */

const SAMPLE_MARKS: readonly (readonly [string, string])[] = [
  ["var(--amber)", "Light T-zone shine"],
  ["var(--terra-light)", "Natural cheek warmth"],
  ["var(--terra)", "Two small chin spots"],
  ["var(--amber-ink)", "Freckles, not counted"],
];

const FRECKLES = [[73, 127], [79, 133], [84, 126], [90, 131], [94, 123], [106, 122], [111, 127], [116, 132], [121, 124], [128, 130]] as const;

function SampleFace() {
  return (
    <svg
      viewBox="20 12 160 222"
      className="block w-[132px] shrink-0"
      role="img"
      aria-label="Illustration of a face with light shine on the forehead and nose, warm cheeks, freckles and two small spots on the chin"
    >
      <defs>
        <radialGradient id="sample-warmth">
          <stop offset="0" style={{ stopColor: "var(--terra)" }} stopOpacity="0.34" />
          <stop offset="1" style={{ stopColor: "var(--terra)" }} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="sample-shine">
          <stop offset="0" style={{ stopColor: "var(--amber)" }} stopOpacity="0.4" />
          <stop offset="1" style={{ stopColor: "var(--amber)" }} stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d={FACE_OUTLINE} style={{ fill: "var(--well)" }} />
      <ellipse cx="100" cy="60" rx="48" ry="30" fill="url(#sample-shine)" />
      <ellipse cx="100" cy="130" rx="14" ry="32" fill="url(#sample-shine)" />
      <ellipse cx="65" cy="148" rx="30" ry="24" fill="url(#sample-warmth)" />
      <ellipse cx="135" cy="148" rx="30" ry="24" fill="url(#sample-warmth)" />
      <g style={{ fill: "var(--amber-ink)" }} opacity="0.55">
        {FRECKLES.map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r="1.2" />
        ))}
      </g>
      <g style={{ fill: "var(--terra)" }}>
        <circle cx="87" cy="201" r="3" />
        <circle cx="111" cy="207" r="2.5" />
      </g>
      <FaceLines stroke="var(--ink)" />
    </svg>
  );
}

/* A complete report on an illustrated face, so a first visit can look around before taking a selfie.
   Nothing here is read from or written to the device. */
function SampleAudit({
  onBack,
  onCamera,
  onLibrary,
}: {
  onBack: () => void;
  onCamera: () => void;
  onLibrary: () => void;
}) {
  const [entry] = useState<Entry>(() => ({
    ...SAMPLE_CONTEXT,
    filters: [],
    id: "sample",
    date: new Date().toISOString(),
    scale: SCALE,
    result: sampleAudit(),
  }));
  const [done, setDone] = useState<string[]>([]);
  const { result } = entry;
  const question = result.clarifying_questions?.[0];

  return (
    <div className="enter space-y-4">
      <header className="frost sticky top-0 z-20 -mx-4 -mt-[calc(1rem+env(safe-area-inset-top))] flex items-center justify-between border-b border-[var(--line)] px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <button type="button" onClick={onBack} aria-label="Back" className="press card flex h-11 w-11 items-center justify-center !rounded-full">
          <Icon d={ICONS.back} className="h-5 w-5 -translate-x-px" />
        </button>
        <p className="text-[14px] font-semibold">Sample audit</p>
        <button
          type="button"
          onClick={onCamera}
          className="press min-h-[44px] rounded-full bg-[var(--night)] px-4 text-[13px] font-semibold text-[var(--surface)]"
        >
          Scan mine
        </button>
      </header>

      <section className="card rise p-5" aria-label="About this sample">
        <h2 className={heading}>An example report</h2>
        <p className={`mt-1 ${soft}`}>{noWidow("An illustrated face, not a real photo or your skin. Nothing here is saved.")}</p>
        <div className="mt-4 flex items-center gap-4 max-[359px]:flex-col max-[359px]:gap-3">
          <SampleFace />
          <ul className="min-w-0 space-y-2.5">
            {SAMPLE_MARKS.map(([color, text]) => (
              <li key={text} className="flex items-center gap-2 text-[13px] font-semibold leading-snug">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />
                {text}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Hero entry={entry} photo={null} covered={false} />

      {question && (
        <section className="card p-5" aria-label="Refine your audit">
          <h2 className={heading}>Refine Your Audit</h2>
          <p className="mt-3 text-[15px] font-semibold leading-snug">{noWidow(question.question)}</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {question.options.map((option) => (
              <li
                key={option}
                className="flex min-h-[40px] flex-1 items-center justify-center whitespace-nowrap rounded-full border border-dashed border-[var(--line)] px-4 text-[13px] text-[var(--taupe)]"
              >
                {option}
              </li>
            ))}
          </ul>
          <p className={`mt-3 ${soft}`}>{noWidow("After your own scan, one tap on an answer updates the score and routine.")}</p>
        </section>
      )}

      <ReadNotes result={result} />
      <ZoneExplorer result={result} />

      <Protocol
        result={result}
        schedule={scheduleFor(entry)}
        budget={entry.budget}
        done={done}
        streak={0}
        planning={false}
        reading={false}
        failed={false}
        onToggle={(key) => setDone((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]))}
        swapped=""
        onUndo={() => {}}
        note="This is a sample, so check-offs aren’t saved."
      />

      <ShareSection entry={entry} photo={null} sample />
      <Deeper entry={entry} budget={SAMPLE_CONTEXT.budget} />

      <section className="card p-5" aria-label="Scan your own">
        <h2 className={heading}>Ready for yours?</h2>
        <p className={`mt-1 ${soft}`}>Face a window and turn off beauty filters.</p>
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onCamera} className="btn btn-ink flex-1 !px-3 !text-[14.5px]">
            <Icon d={ICONS.camera} />
            Take Selfie & Scan
          </button>
          <button type="button" onClick={onLibrary} aria-label="Upload Photo" className="btn btn-soft !px-4 !text-[14.5px]">
            <Icon d={ICONS.upload} />
            <span className="max-[359px]:sr-only">Upload</span>
          </button>
        </div>
      </section>
    </div>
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
  budget,
  onSwap,
  swapped,
  onUndo,
}: {
  budget: Budget;
  onSwap: (slot: Slot, index: number) => void;
  swapped: string;
  onUndo: () => void;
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
  const question = result.clarifying_questions?.[0];

  return (
    <div className="enter space-y-4">
      <header className="frost sticky top-0 z-20 -mx-4 -mt-[calc(1rem+env(safe-area-inset-top))] flex items-center justify-between border-b border-[var(--line)] px-4 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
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
            Updated with your {entry.answers.length === 1 ? "answer" : "answers"}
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
      ) : photo && question ? (
        <RefineCard key={question.question} question={question} onSubmit={onRefine} />
      ) : null}

      <ReadNotes result={result} />

      {result.zone_analysis ? (
        <ZoneExplorer result={result} />
      ) : reading ? (
        <p role="status" className={`card breathe p-5 text-center ${soft}`}>
          Mapping your zones…
        </p>
      ) : null}

      <Protocol
        result={result}
        schedule={scheduleFor(entry)}
        budget={entry.budget}
        done={done}
        streak={streak}
        planning={planning}
        reading={reading}
        failed={Boolean(problem)}
        onRetry={photo ? onRetry : undefined}
        onToggle={onToggle}
        onSwap={onSwap}
        swapped={swapped}
        onUndo={onUndo}
      />

      {result.progress_comparison && <Since data={result.progress_comparison} />}

      <ShareSection entry={entry} photo={photo} />

      <Deeper entry={entry} budget={budget} />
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
  const [memory, setMemory] = useState<SkinMemoryProfile>(emptyMemory);
  const [swap, setSwap] = useState<Swap | null>(null);
  const [sample, setSample] = useState(false);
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
      const stored = loadHistory();
      setLog(streaks);
      setChecks(current);
      setHistory(stored);
      setContext(loadPrefs());
      setMemory(loadMemory(stored));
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

  /* Reads the latest copy first, so another tab's changes are kept. */
  function remember(change: (current: SkinMemoryProfile) => SkinMemoryProfile) {
    const next = change(loadMemory(loadHistory()));
    saveSkinMemory(window.localStorage, next);
    setMemory(next);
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
    setSwap(null);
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
    const recall = buildMemoryContextSummary({ ...loadMemory(loadHistory()), streak: streakOf(loadLog()) });
    let entry: Entry | null = null;

    function reveal(result: StoredResult) {
      const first: Entry = {
        ...settings,
        id,
        date,
        scale: SCALE,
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
          recordReading();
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

    /* Whatever score history kept joins the skin memory, even if the read stopped partway. */
    function recordReading() {
      const kept = loadHistory().find((e) => e.id === id);
      if (!kept || kept.scale !== SCALE) return;
      remember((current) =>
        recordScan(current, { id, score: kept.result.clarity_index, date, scale: SCALE }),
      );
    }

    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          image: shot.base64,
          telemetry: shot.telemetry,
          memorySummary: recall,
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
        recordReading();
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
    setSample(false);
    const run = ++runRef.current;
    requestRef.current?.abort();
    setDraft(null);
    setError("");
    setStatus("preparing");
    try {
      const shot = await analyzeAndPreparePhoto(file);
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
    if (draft) setDraft({ ...draft, held: true });
    setStatus(draft ? "review" : "idle");
  }

  function discard() {
    runRef.current++;
    setDraft(null);
    setStatus("idle");
  }

  function show(entry: Entry) {
    void morph(() => {
      setOpen({ entry, saved: true });
      window.scrollTo(0, 0);
    });
  }

  function showSample(on: boolean) {
    void morph(() => {
      setSample(on);
      window.scrollTo(0, 0);
    });
  }

  function go(next: View) {
    void morph(() => {
      setSample(false);
      setOpen(null);
      setView(next);
      window.scrollTo(0, 0);
    });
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

    const [slot, index] = key.split("-");
    const step = (slot === "am" ? open.entry.result.am_routine : open.entry.result.pm_routine)[Number(index)];
    const [used] = step ? detailed([step]) : [];
    if (used) {
      remember((current) => ({
        ...recordUse(current, used, dayKey(new Date()), next.done[open.entry.id].includes(key)),
        streak: streakOf(streaks),
      }));
    }
  }

  /* Shows an edited scan even when the device refused to store it. */
  function amend(entry: Entry) {
    save(entry, false);
    setOpen((current) => (current?.entry.id === entry.id ? { ...current, entry } : current));
  }

  function writeChecks(id: string, list: string[]) {
    const current = loadChecks();
    const next: Checks = { day: current.day, done: { ...current.done, [id]: list } };
    setChecks(next);
    write(CHECKS_KEY, next);
  }

  /* "Too harsh": remember the ingredient and replace it everywhere in this routine. */
  function swapStep(slot: Slot, index: number) {
    if (!open) return;
    const { entry } = open;
    const routines = { am: entry.result.am_routine, pm: entry.result.pm_routine };
    const [target] = detailed([routines[slot][index]]);
    if (!target) return;

    const irritant = irritantFor(target, new Date().toISOString());
    const known = loadMemory(loadHistory()).flagged_irritants;
    const flagged = [...known.filter((f) => f.key !== irritant.key), irritant];
    const rules = {
      filters: [...new Set([...(entry.filters ?? []), ...context.filters])],
      flagged,
      tier: entry.result.tier,
    };
    const checked = loadChecks().done[entry.id] ?? [];
    const kept: string[] = [];
    let replacement = "";
    let stayed = false;

    const [am, pm] = (["am", "pm"] as const).map((window) => {
      const steps = routines[window];
      const out: AnyStep[] = [];
      steps.forEach((step, i) => {
        const [candidate] = detailed([step]);
        const pressed = window === slot && i === index;
        if (!candidate || !(pressed || isFlagged(candidate, [irritant]))) {
          if (checked.includes(`${window}-${i}`)) kept.push(`${window}-${out.length}`);
          out.push(step);
          return;
        }
        const others = detailed(steps.filter((_, n) => n !== i));
        const gentler = gentlerSubstitute(candidate, others, rules);
        if (gentler) {
          if (pressed) replacement = gentler.active_ingredient;
          out.push({ ...gentler, swapped_from: irritant.label });
        } else if (/spf|sunscreen/i.test(`${candidate.step_title} ${candidate.vehicle_type} ${candidate.active_ingredient}`)) {
          /* A morning without sunscreen is worse than one that needs a different brand. */
          stayed = true;
          out.push(step);
        }
      });
      return out;
    });

    const message = stayed
      ? `${irritant.label} noted. No other sunscreen fits your filters, so it stays. Try another brand.`
      : replacement
        ? `${irritant.label} marked too harsh. Swapped in ${replacement}.`
        : `${irritant.label} marked too harsh and removed. No gentler stand-in fits here.`;
    const notes = entry.result.compatibility_notes ?? [];
    setSwap({
      id: entry.id,
      am: routines.am,
      pm: routines.pm,
      notes,
      schedule: entry.result.weekly_schedule,
      done: checked,
      irritant,
      wasFlagged: known.some((f) => f.key === irritant.key),
      message,
    });
    remember((current) => flagIrritant(current, irritant));
    const ramp = {
      skinFeel: entry.skinFeel,
      routine: entry.routine,
      tolerated: memory.tolerated_actives,
      tier: entry.result.tier,
    };
    const before = { am: detailed(routines.am), pm: detailed(routines.pm), schedule: scheduleFor(entry) };
    amend({
      ...entry,
      result: {
        ...entry.result,
        am_routine: am,
        pm_routine: pm,
        weekly_schedule: buildWeeklySchedule(detailed(am), detailed(pm), ramp, before),
        compatibility_notes: [message, ...notes],
      },
    });
    writeChecks(entry.id, kept);
  }

  function undoSwap() {
    if (!open || swap?.id !== open.entry.id) return;
    const result = {
      ...open.entry.result,
      am_routine: swap.am,
      pm_routine: swap.pm,
      compatibility_notes: swap.notes,
      weekly_schedule: swap.schedule,
    };
    amend({ ...open.entry, result });
    writeChecks(swap.id, swap.done);
    if (!swap.wasFlagged) remember((current) => unflagIrritant(current, swap.irritant.key));
    setSwap(null);
  }

  function clear() {
    runRef.current++;
    requestRef.current?.abort();
    photos.current.clear();
    setPlanningId("");
    setReadingId("");
    setDraft(null);
    try {
      [HISTORY_KEY, CHECKS_KEY, STREAK_KEY, PREFS_KEY, MEMORY_KEY].forEach((key) => window.localStorage.removeItem(key));
    } catch {}
    setMemory(emptyMemory());
    setSwap(null);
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
        <ScanScreen shot={draft ?? activePhoto} onCancel={cancelScan} />
      )}

      <div
        className="mx-auto w-full max-w-[430px] pb-[calc(6.5rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[calc(1rem+env(safe-area-inset-top))]"
        inert={covered}
      >
        {sample ? (
          <SampleAudit
            onBack={() => showSample(false)}
            onCamera={() => cameraRef.current?.click()}
            onLibrary={() => libraryRef.current?.click()}
          />
        ) : open ? (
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
            budget={context.budget}
            onSwap={swapStep}
            swapped={swap?.id === open.entry.id ? swap.message : ""}
            onUndo={undoSwap}
            onBack={() =>
              void morph(() => {
                setOpen(null);
                setSwap(null);
              })
            }
          />
        ) : view === "history" ? (
          <div className="enter">
            <HistoryView history={history ?? []} log={log} onOpen={show} onClear={clear} />
          </div>
        ) : (
          <div className="space-y-3">
            <header className="px-1">
              <p className="display text-[22px]">clearprotocol</p>
            </header>

            <HomeHero
              history={history ?? []}
              log={log}
              onOpen={show}
              onCamera={() => cameraRef.current?.click()}
              onLibrary={() => libraryRef.current?.click()}
              onSample={() => showSample(true)}
              error={error}
              onRetry={draft ? () => scan(draft) : undefined}
            />

            <GoalBar value={context.goal} onChange={(goal) => choose({ goal })} />

            <ProfileRow
              context={context}
              harsh={memory.flagged_irritants}
              onChoose={choose}
              onForget={(key) => remember((current) => unflagIrritant(current, key))}
            />

            <p className="px-3 pt-1 text-center text-[12px] leading-relaxed text-[var(--taupe)]">
              {noWidow("Your photo, selections, photo-check readings, last scan’s scores and ingredient reactions are sent for analysis by Anthropic. This app doesn’t save the photo. Results, streaks and skin memory stay on this device.")}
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
        <div className="relative mx-auto grid max-w-[430px] grid-cols-2">
          <span
            aria-hidden="true"
            className="thumb pointer-events-none absolute left-0 top-0 flex w-1/2 justify-center"
            style={{ transform: `translateX(${view === "history" ? 100 : 0}%)`, viewTransitionName: "tab-bar" } as CSSProperties}
          >
            <span className="h-[3px] w-12 rounded-b-full bg-[var(--emerald)]" />
          </span>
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
                view === id ? "text-[var(--ink)]" : "text-[var(--taupe)]"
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
