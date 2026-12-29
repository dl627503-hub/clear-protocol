"use client";

import { ChangeEvent, CSSProperties, KeyboardEvent, MouseEvent, ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Goal, Routine, ScanResult, SkinFeel, Step } from "./api/scan/route";

const DISCLAIMER =
  "AI cosmetic estimate from one photo. Not medical advice or a diagnosis. Lighting and camera affect scores.";

type Context = { goal: Goal; skinFeel: SkinFeel; routine: Routine };
type Status = "idle" | "preparing" | "scanning" | "done";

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

function protocolText(r: ScanResult, c: Context): string {
  const steps = (list: Step[]) =>
    list.map((s, i) => `${i + 1}. ${s.product}: ${s.active}\n   ${s.how}`).join("\n");
  const m = r.metrics;
  return [
    "CLEARPROTOCOL SKIN AUDIT",
    new Date().toLocaleDateString(),
    `Goal: ${c.goal} | Skin: ${c.skinFeel} | Routine: ${c.routine}`,
    "",
    `Skin Clarity Index: ${r.clarity_index}/100`,
    `Redness / PIE: ${m.redness_pie.score}/100. ${m.redness_pie.observation}`,
    `Texture & Pores: ${m.texture_pores.score}/100. ${m.texture_pores.observation}`,
    `Hydration Barrier: ${m.hydration_barrier.score}/100. ${m.hydration_barrier.observation}`,
    `Congestion Risk (lower is better): ${m.congestion_risk.score}/100. ${m.congestion_risk.observation}`,
    "",
    "STOP DOING",
    ...r.stop_doing.map((s) => `- ${s.habit}. ${s.why} Instead: ${s.instead}`),
    "",
    "AM ROUTINE",
    steps(r.am_routine),
    "",
    "PM ROUTINE",
    steps(r.pm_routine),
    "",
    "TIMELINE",
    ...r.timeline.map((t) => `${t.weeks}: ${t.expect}`),
    "",
    "CAUTIONS",
    ...r.cautions.map((x) => `- ${x}`),
    ...(r.see_professional ? ["", `SEE A PROFESSIONAL: ${r.see_professional}`] : []),
    "",
    DISCLAIMER,
  ].join("\n");
}

function Icon({ d, className = "h-4 w-4" }: { d: string; className?: string }) {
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
  upload: "M12 16V4m0 0L7 9m5-5 5 5M5 20h14",
  chevron: "m6 9 6 6 6-6",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  download: "M12 4v12m0 0-5-5m5 5 5-5M5 20h14",
};

const TABS = [
  ["am", "AM PROTOCOL"],
  ["pm", "PM PROTOCOL"],
  ["avoid", "AVOID"],
] as const;
type Tab = (typeof TABS)[number][0];

const secondary =
  "press card flex min-h-[52px] items-center justify-center gap-2 !rounded-full text-[14px] font-medium";

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

const noWidow = (text: string) => text.trim().replace(/\s+(\S{1,14})$/, "\u00a0$1");

const two = (n: number) => String(n).padStart(2, "0");

const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const morphTarget = () => document.querySelector<HTMLImageElement>("[data-morph]");

async function morph(update: () => void): Promise<void> {
  if (prefersStill()) {
    flushSync(update);
    return;
  }

  if (typeof document.startViewTransition === "function") {
    const transition = document.startViewTransition(async () => {
      flushSync(update);
      await morphTarget()?.decode().catch(() => {});
    });
    transition.ready.catch(() => {});
    transition.finished.catch(() => {});
    await transition.updateCallbackDone;
    return;
  }

  const first = morphTarget()?.getBoundingClientRect();
  flushSync(update);
  const element = morphTarget();
  if (!first || !element) return;
  const last = element.getBoundingClientRect();
  if (!last.width || !last.height) return;
  element.style.transition = "none";
  element.style.transformOrigin = "0 0";
  element.style.transform = `translate(${first.left - last.left}px, ${first.top - last.top}px) scale(${
    first.width / last.width
  }, ${first.height / last.height})`;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      element.style.transition = "transform 0.6s var(--ease-out)";
      element.style.transform = "";
    });
  });
}

function Selfie({ src, alt, className }: { src: string; alt: string; className: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      data-morph
      src={src}
      alt={alt}
      width={3}
      height={4}
      className={`aspect-[3/4] object-cover ${className}`}
      style={{ viewTransitionName: "selfie" } as CSSProperties}
    />
  );
}

function ChipRow<T extends string>({
  title,
  options,
  value,
  onChange,
}: {
  title: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={title} className="flex items-center gap-2">
      <span className="eyebrow w-[52px] shrink-0 !tracking-[0.08em]" aria-hidden="true">
        {title.split(" ").pop()}
      </span>
      <div className="grid min-w-0 flex-1 grid-cols-3 gap-1 rounded-[1.125rem] bg-[var(--sunken)] p-0.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            onClick={() => onChange(o)}
            className={`press balance min-h-[44px] rounded-2xl px-1 text-[11.5px] font-medium leading-[1.15] tracking-[-0.01em] ${
              o === value ? "bg-[var(--ink)] text-[var(--card)]" : "text-[var(--muted)]"
            }`}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

function Viewfinder({ children }: { children: ReactNode }) {
  const pill = "frost eyebrow absolute rounded-full px-2.5 py-1 !tracking-[0.1em]";
  return (
    <section className="obsidian on-dark aspect-[4/3] w-full">
      <svg
        viewBox="0 0 400 300"
        className="mesh absolute inset-0 h-full w-full text-[var(--mint)]"
        fill="none"
        stroke="currentColor"
        aria-hidden="true"
      >
        <g strokeWidth="0.6" opacity="0.28">
          <path d="M0 75h400M0 150h400M0 225h400M80 0v300M160 0v300M240 0v300M320 0v300" />
        </g>
        <g strokeWidth="1" opacity="0.75">
          <path d="M200 38c-44 0-70 32-70 80 0 52 36 100 70 100s70-48 70-100c0-48-26-80-70-80z" />
          <path d="M134 98q66-20 132 0M130 130q70 22 140 0M142 172q58 24 116 0M200 38v180" />
          <path d="M168 40q-24 78 6 172M232 40q24 78-6 172" />
          <path d="M152 116q16-10 32 0q-16 9-32 0zM216 116q16-10 32 0q-16 9-32 0zM180 176q20-9 40 0q-20 14-40 0z" />
        </g>
        <g fill="currentColor" stroke="none">
          {[
            [200, 38], [134, 98], [266, 98], [130, 130], [270, 130], [200, 140],
            [142, 172], [258, 172], [200, 184], [200, 218], [168, 116], [232, 116],
          ].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="2.2" />
          ))}
        </g>
        <path strokeWidth="1.5" d="M104 70V50h20M296 70V50h-20M104 208v20h20M296 208v20h-20" />
      </svg>
      <div className="glide pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="h-px w-full bg-[var(--mint)] opacity-60" />
      </div>
      <span className={`${pill} left-3 top-3 flex items-center gap-1.5`}>
        <span className="pulse h-1.5 w-1.5 rounded-full bg-[var(--mint)]" />
        Optical Scan · Ready
      </span>
      <span className={`${pill} right-3 top-[34%]`} aria-hidden="true">
        Surface Mapping
      </span>
      <span className={`${pill} left-3 top-[52%]`} aria-hidden="true">
        Barrier Index
      </span>
      <h1 className="display absolute inset-x-0 bottom-0 bg-gradient-to-t from-[var(--obsidian)] to-transparent px-4 pb-3.5 pt-8 text-center text-[25px] font-semibold">
        One photo. Your&nbsp;skin&nbsp;protocol.
      </h1>
      {children}
    </section>
  );
}

function Disclosure({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  return (
    <details className="card group">
      <summary
        className={`press flex min-h-[44px] cursor-pointer list-none items-center gap-3 px-4 [&::-webkit-details-marker]:hidden ${
          meta ? "py-3" : "py-1.5"
        }`}>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-medium">{title}</span>
          {meta && <span className="eyebrow block">{meta}</span>}
        </span>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--sunken)]">
          <Icon
            d={ICONS.chevron}
            className="h-4 w-4 translate-y-[0.5px] transition-transform duration-300 group-open:rotate-180"
          />
        </span>
      </summary>
      <div className="enter border-t border-[var(--hairline)] px-4">{children}</div>
    </details>
  );
}

function SafetyNotes({ cautions, compact }: { cautions: string[]; compact?: boolean }) {
  const notes = [...cautions, DISCLAIMER];
  return (
    <Disclosure
      title="Safety & Clinical Notes"
      meta={compact ? undefined : notes.length === 1 ? "1 note" : `${notes.length} notes · read before starting`}
    >
      <ul className="divide-y divide-[var(--hairline)]">
        {notes.map((note, i) => (
          <li key={i} className="py-3 text-[13px] leading-relaxed text-[var(--muted)]">
            {noWidow(note)}
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

function ScanOverlay({ photo }: { photo: string | null }) {
  const elapsed = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const seconds = Math.floor((now - start) / 1000);
      const text = `00:${two(Math.min(seconds, 59))}`;
      if (elapsed.current && elapsed.current.textContent !== text) elapsed.current.textContent = text;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const corners = [
    "left-0 top-0 border-l-2 border-t-2 rounded-tl-2xl",
    "right-0 top-0 border-r-2 border-t-2 rounded-tr-2xl",
    "bottom-0 left-0 border-b-2 border-l-2 rounded-bl-2xl",
    "bottom-0 right-0 border-b-2 border-r-2 rounded-br-2xl",
  ];
  const phases = [
    ["Analyzing surface clarity...", 0],
    ["Checking pore & redness profile...", 5000],
    ["Building AM/PM protocol...", 12000],
  ] as const;

  return (
    <section className="reveal obsidian on-dark px-4 pb-5 pt-4">
      <div className="flex items-center justify-between">
        <span className="eyebrow flex items-center gap-2">
          <span className="pulse h-1.5 w-1.5 rounded-full bg-[var(--mint)]" />
          Analysis in progress
        </span>
        <span ref={elapsed} className="eyebrow tnum" aria-hidden="true">
          00:00
        </span>
      </div>
      <div className="relative mx-auto mt-4 w-full max-w-[264px] p-2.5">
        <div className="relative aspect-[3/4] overflow-hidden rounded-3xl bg-[var(--obsidian-raised)]">
          {photo && <Selfie src={photo} alt="Your selfie being analyzed" className="h-full w-full rounded-3xl" />}
          <div className="sweep pointer-events-none absolute inset-0" aria-hidden="true" style={delay(160)}>
            <div className="trail absolute inset-x-0 -top-12 h-24" />
          </div>
          <div className="sweep pointer-events-none absolute inset-0" aria-hidden="true">
            <div className="laser absolute inset-x-0 top-0 h-0.5" />
          </div>
        </div>
        <div className="bracket pointer-events-none absolute inset-0" aria-hidden="true">
          {corners.map((c) => (
            <span key={c} className={`absolute h-9 w-9 border-[var(--mint)] ${c}`} />
          ))}
        </div>
      </div>
      <p role="status" className="sr-only">
        Analyzing your photo
      </p>
      <ol className="mt-4 space-y-1.5" aria-hidden="true">
        {phases.map(([text, ms], i) => (
          <li key={text} className="phase frost flex items-center gap-3 rounded-2xl px-3 py-2.5" style={delay(ms)}>
            <span className="eyebrow tnum">{two(i + 1)}</span>
            <span className="font-mono text-[11.5px]">{text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function ClarityRing({ score }: { score: number }) {
  const arc = useRef<SVGCircleElement>(null);
  const value = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const still = prefersStill();
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const t = still ? 1 : Math.min(1, (now - start) / 1400);
      const current = score * (1 - Math.pow(1 - t, 3));
      if (arc.current) {
        arc.current.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - current / 100));
      }
      if (value.current) value.current.textContent = String(Math.round(current));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [score]);

  return (
    <div className="relative h-40 w-40 shrink-0" role="img" aria-label={`Clarity Index ${score} out of 100`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90 overflow-visible" aria-hidden="true">
        <circle cx="60" cy="60" r={RADIUS} fill="none" strokeWidth="7" className="stroke-[oklch(1_0_0/0.1)]" />
        <circle
          ref={arc}
          cx="60"
          cy="60"
          r={RADIUS}
          fill="none"
          className="stroke-[var(--mint)] drop-shadow-[0_0_5px_oklch(0.8_0.14_165/0.65)]"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          style={{ strokeDashoffset: CIRCUMFERENCE }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span ref={value} className="display tnum text-[54px] font-light">
          0
        </span>
        <span className="eyebrow">Clarity</span>
      </div>
    </div>
  );
}

const ARC_LENGTH = 2 * Math.PI * 20;

function MicroArc({ score, ms }: { score: number; ms: number }) {
  return (
    <div className="relative h-[52px] w-[52px] shrink-0">
      <svg viewBox="0 0 48 48" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="24" cy="24" r="20" fill="none" strokeWidth="3.5" className="stroke-[oklch(1_0_0/0.11)]" />
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="none"
          strokeWidth="3.5"
          strokeLinecap="round"
          className="arc stroke-[var(--mint)]"
          strokeDasharray={ARC_LENGTH}
          style={
            {
              "--length": ARC_LENGTH,
              "--offset": ARC_LENGTH * (1 - score / 100),
              "--delay": `${ms}ms`,
              opacity: score === 0 ? 0 : 1,
            } as CSSProperties
          }
        />
      </svg>
      <span className="display tnum absolute inset-0 flex items-center justify-center text-[17px] font-medium">
        {score}
      </span>
    </div>
  );
}

function badge(score: number, isRisk: boolean) {
  const quality = isRisk ? 100 - score : score;
  if (quality >= 75) return { text: isRisk ? "Low" : "Strong", tone: "bg-[oklch(0.86_0.12_165/0.16)] text-[var(--mint)]" };
  if (quality >= 50) return { text: isRisk ? "Moderate" : "Fair", tone: "bg-[oklch(1_0_0/0.1)] text-[var(--on-dark)]" };
  return { text: isRisk ? "Elevated" : "Focus", tone: "bg-[oklch(0.82_0.12_80/0.16)] text-[oklch(0.86_0.12_85)]" };
}

function ShareCard({ result, photo }: { result: ScanResult; photo: string | null }) {
  const m = result.metrics;
  const rows = [
    ["Redness / PIE", m.redness_pie.score, false, "col-span-7"],
    ["Texture & Pores", m.texture_pores.score, false, "col-span-5"],
    ["Hydration Barrier", m.hydration_barrier.score, false, "col-span-5"],
    ["Congestion Risk", m.congestion_risk.score, true, "col-span-7"],
  ] as const;
  return (
    <section className="obsidian on-dark">
      <header className="flex items-center justify-between px-5 pt-4">
        <span className="text-[11px] font-semibold uppercase tracking-[0.28em]">ClearProtocol</span>
        <span className="eyebrow">Skin Audit</span>
      </header>
      <div className="flex items-center justify-center gap-5 px-4 pt-4">
        <ClarityRing score={result.clarity_index} />
        {photo && (
          <Selfie
            src={photo}
            alt="Your scanned selfie"
            className="h-40 w-[120px] shrink-0 rounded-3xl ring-1 ring-[oklch(1_0_0/0.18)]"
          />
        )}
      </div>
      <h2 className="display mx-auto mt-3 max-w-[24ch] break-words px-5 text-center text-[21px] font-medium !leading-tight">
        {noWidow(result.headline)}
      </h2>
      <dl className="mt-4 grid grid-cols-12 gap-2 px-3">
        {rows.map(([name, score, isRisk, span], i) => {
          const status = badge(score, isRisk);
          const wide = span === "col-span-7";
          return (
            <div
              key={name}
              className={`enter frost flex rounded-[1.25rem] p-3 ${span} ${
                wide ? "items-center gap-2.5" : "flex-col items-center justify-center gap-1.5 text-center"
              }`}
              style={delay(150 + i * 80)}
            >
              <dd>
                <MicroArc score={score} ms={300 + i * 80} />
              </dd>
              <dt className="min-w-0">
                <span className="block text-[11.5px] font-medium leading-tight">{noWidow(name)}</span>
                <span className={`mt-1 inline-block rounded-full px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] ${status.tone}`}>
                  {status.text}
                </span>
                {isRisk && <span className="mt-0.5 block text-[9px] text-[var(--on-dark-muted)]">Lower is better</span>}
              </dt>
            </div>
          );
        })}
      </dl>
      <div className="px-5 pb-4 pt-3.5">
        <p className="eyebrow">Stop first</p>
        <p className="mt-0.5 text-[13px] leading-snug">{noWidow(result.stop_doing[0].habit)}</p>
        <p className="mt-2 font-mono text-[9px] leading-relaxed text-[var(--on-dark-muted)]">
          AI cosmetic estimate · not medical advice
        </p>
      </div>
    </section>
  );
}

function StepList({
  prefix,
  steps,
  done,
  onToggle,
}: {
  prefix: string;
  steps: Step[];
  done: Set<string>;
  onToggle: (key: string) => void;
}) {
  const count = steps.filter((_, i) => done.has(`${prefix}-${i}`)).length;
  return (
    <div>
      <div className="mb-3 flex items-center gap-3 px-1">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--hairline)]" aria-hidden="true">
          <div className="bar h-full bg-[var(--accent)]" style={{ "--fill": count / steps.length } as CSSProperties} />
        </div>
        <span className="eyebrow tnum">
          {count}/{steps.length} done
        </span>
      </div>
      <ol className="space-y-2.5">
        {steps.map((s, i) => {
          const key = `${prefix}-${i}`;
          const checked = done.has(key);
          return (
            <li key={key} className="enter" style={delay(i * 50)}>
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                onClick={() => onToggle(key)}
                className="press card relative isolate block w-full overflow-hidden p-4 text-left"
              >
                <span
                  aria-hidden="true"
                  className="wash absolute inset-0 -z-10 bg-[oklch(0.95_0.035_160)] shadow-[inset_0_0_0_1px_oklch(0.38_0.085_158/0.35)]"
                />
                <span className="flex items-start justify-between gap-3">
                  <span aria-hidden="true" className="display tnum text-[44px] font-semibold text-[oklch(0.38_0.085_158/0.2)]">
                    {two(i + 1)}
                  </span>
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
                      checked
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--card)]"
                        : "border-[oklch(0.76_0.012_260)]"
                    }`}
                  >
                    <svg viewBox="0 0 24 24" className="h-4 w-4 translate-x-[0.5px]" fill="none" aria-hidden="true">
                      <path
                        className="draw"
                        d="m5 12.5 4.5 4.5L19 7.5"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                </span>
                <span className="eyebrow mt-1 block">{s.product}</span>
                <span className="mt-1.5 inline-block max-w-full break-words rounded-xl bg-[var(--accent-wash)] px-3 py-1.5 text-[14px] font-semibold tracking-[-0.01em] text-[var(--accent)]">
                  {s.active}
                </span>
                <span className="mt-2 block max-w-[60ch] break-words text-[13px] leading-relaxed text-[var(--muted)] [text-wrap:pretty]">
                  {noWidow(s.how)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Protocol({ result }: { result: ScanResult }) {
  const [tab, setTab] = useState<Tab>("am");
  const [done, setDone] = useState<Set<string>>(() => new Set());
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = TABS.findIndex(([id]) => id === tab);

  function toggle(key: string) {
    setDone((previous) => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  function onKeyDown(e: KeyboardEvent) {
    const move = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!move) return;
    e.preventDefault();
    const next = (index + move + TABS.length) % TABS.length;
    setTab(TABS[next][0]);
    tabRefs.current[next]?.focus();
  }

  return (
    <section className="pt-2">
      <div className="sticky top-[calc(0.5rem+env(safe-area-inset-top))] z-10 mb-3">
        <div role="tablist" aria-label="Protocol" onKeyDown={onKeyDown} className="dock rounded-full p-1">
          <div className="relative grid grid-cols-3">
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-[var(--accent)] shadow-[inset_0_1px_0_oklch(1_0_0/0.25)] transition-transform duration-500 ease-[cubic-bezier(0.22,1.35,0.36,1)]"
              style={{ transform: `translateX(${index * 100}%)` }}
            />
            {TABS.map(([id, text], i) => (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`tab-${id}`}
                aria-selected={tab === id}
                aria-controls="protocol-panel"
                tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
                className={`press relative min-h-[46px] rounded-full font-mono text-[11px] font-medium tracking-[0.04em] ${
                  tab === id ? "text-[var(--card)]" : "text-[var(--ink)]"
                }`}
              >
                {text}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div key={tab} id="protocol-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "avoid" ? (
          <ul className="space-y-2.5">
            {result.stop_doing.map((s, i) => (
              <li key={i} className="card enter p-4 text-[13px] leading-relaxed" style={delay(i * 50)}>
                <span aria-hidden="true" className="display tnum block text-[44px] font-semibold text-[oklch(0.14_0.01_260/0.14)]">
                  {two(i + 1)}
                </span>
                <h3 className="display mt-1 text-[18px] font-semibold !leading-tight">{noWidow(s.habit)}</h3>
                <p className="mt-1.5 text-[var(--muted)]">{noWidow(s.why)}</p>
                <p className="mt-3 rounded-2xl bg-[var(--accent-wash)] p-3">
                  <span className="eyebrow block !text-[var(--accent)]">Instead</span>
                  {noWidow(s.instead)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <StepList
            prefix={tab}
            steps={tab === "am" ? result.am_routine : result.pm_routine}
            done={done}
            onToggle={toggle}
          />
        )}
      </div>
    </section>
  );
}

function Details({ result }: { result: ScanResult }) {
  const rows = [
    ...[
      ["Redness / PIE", result.metrics.redness_pie.observation],
      ["Texture & Pores", result.metrics.texture_pores.observation],
      ["Hydration Barrier", result.metrics.hydration_barrier.observation],
      ["Congestion Risk", result.metrics.congestion_risk.observation],
    ],
    ...result.timeline.map((t) => [t.weeks, t.expect]),
  ];
  return (
    <Disclosure title="Observations & Timeline" meta="What we saw · what to expect">
      <dl className="divide-y divide-[var(--hairline)]">
        {rows.map(([term, text], i) => (
          <div key={i} className="py-3">
            <dt className="eyebrow tnum">{term}</dt>
            <dd className="mt-1 text-[13px] leading-relaxed">{noWidow(text)}</dd>
          </div>
        ))}
      </dl>
    </Disclosure>
  );
}

export default function Page() {
  const [context, setContext] = useState<Context>({
    goal: "Clear Breakouts",
    skinFeel: "Combo",
    routine: "Basic",
  });
  const [status, setStatus] = useState<Status>("idle");
  const [photo, setPhoto] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState("");
  const [showPhoto, setShowPhoto] = useState(true);
  const [copied, setCopied] = useState("");
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const busy = status === "preparing" || status === "scanning";

  useEffect(() => () => requestRef.current?.abort(), []);

  function open(input: HTMLInputElement | null, e: MouseEvent<HTMLButtonElement>) {
    const { top, height } = e.currentTarget.getBoundingClientRect();
    const origin = Math.round(((top + height / 2) / window.innerHeight) * 100);
    document.documentElement.style.setProperty("--origin-y", `${origin}%`);
    input?.click();
  }

  async function scan(dataUrl: string) {
    await morph(() => {
      setStatus("scanning");
      setError("");
      window.scrollTo(0, 0);
    });
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image: dataUrl.split(",")[1], ...context }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error(data?.error || "Analysis failed. Please try again.");
      await morph(() => {
        setResult(data as ScanResult);
        setStatus("done");
        window.scrollTo(0, 0);
      });
    } catch (e) {
      if (controller.signal.aborted) return;
      await morph(() => {
        setError(
          e instanceof TypeError
            ? "Network error. Check your connection and retry."
            : (e as Error).message,
        );
        setStatus("idle");
      });
    }
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setResult(null);
    setPhoto(null);
    setError("");
    setCopied("");
    setStatus("preparing");
    try {
      const dataUrl = await compress(file);
      setPhoto(dataUrl);
      await scan(dataUrl);
    } catch {
      setError("That file could not be read. Try a JPEG, PNG or HEIC photo.");
      setStatus("idle");
    }
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(protocolText(result, context));
      setCopied("Copied");
    } catch {
      setCopied("Copy blocked. Use Download.");
    }
  }

  function download() {
    if (!result) return;
    const url = URL.createObjectURL(
      new Blob([protocolText(result, context)], { type: "text/plain;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "clearprotocol.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function reset() {
    morph(() => {
      setResult(null);
      setPhoto(null);
      setError("");
      setCopied("");
      setStatus("idle");
      window.scrollTo(0, 0);
    });
  }

  return (
    <main
      onTouchStart={() => {}}
      className="relative min-h-screen min-h-[100dvh] bg-[var(--canvas)] text-[var(--ink)]"
    >
      <div className="mx-auto w-full max-w-[430px] pb-[calc(1.5rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <input ref={cameraRef} type="file" accept="image/*" capture="user" onChange={onFile} className="hidden" />
        <input ref={libraryRef} type="file" accept="image/*" onChange={onFile} className="hidden" />

        {busy ? (
          <ScanOverlay photo={photo} />
        ) : status === "done" && result ? (
          <div className="space-y-3">
            <ShareCard result={result} photo={showPhoto ? photo : null} />
            <button
              type="button"
              onClick={() => setShowPhoto((v) => !v)}
              className="press eyebrow min-h-[44px] w-full"
            >
              {showPhoto ? "Hide photo before sharing" : "Show photo on card"}
            </button>

            {result.see_professional && (
              <p className="rounded-3xl border border-[oklch(0.86_0.08_85)] bg-[oklch(0.98_0.02_85)] p-4 text-[13px] leading-relaxed text-[oklch(0.42_0.08_75)]">
                {noWidow(result.see_professional)}
              </p>
            )}

            <Protocol result={result} />
            <Details result={result} />
            <SafetyNotes cautions={result.cautions} />

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button type="button" onClick={copy} className={secondary}>
                <Icon d={ICONS.copy} />
                Copy Protocol
              </button>
              <button type="button" onClick={download} className={secondary}>
                <Icon d={ICONS.download} />
                Download .txt
              </button>
            </div>
            <p aria-live="polite" className="eyebrow mx-auto h-4 text-center">
              {copied}
            </p>
            <button
              type="button"
              onClick={reset}
              className="press min-h-[56px] w-full rounded-full bg-[var(--ink)] text-[15px] font-medium text-[var(--card)]"
            >
              New Scan
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <header className="flex h-6 items-center justify-between px-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.28em]">ClearProtocol</p>
              <p className="eyebrow">Skin &amp; Grooming</p>
            </header>

            <Viewfinder>
              {error && (
                <div
                  role="alert"
                  className="enter absolute inset-0 flex items-center gap-4 overflow-y-auto bg-[var(--obsidian)] p-4 text-[13px] leading-relaxed"
                >
                  {photo && <Selfie src={photo} alt="Selected selfie" className="w-[84px] shrink-0 rounded-2xl" />}
                  <div className="min-w-0">
                    <p className="eyebrow !text-[oklch(0.8_0.11_25)]">Scan not completed</p>
                    <p className="mt-1">{noWidow(error)}</p>
                    {photo && (
                      <button
                        type="button"
                        onClick={() => scan(photo)}
                        className="press frost mt-3 min-h-[44px] rounded-full px-4 font-medium"
                      >
                        Retry this photo
                      </button>
                    )}
                  </div>
                </div>
              )}
            </Viewfinder>

            <div className="card space-y-0.5 p-1.5">
              <ChipRow
                title="Primary goal"
                options={["Clear Breakouts", "Fade Red Marks", "Texture & Tone"] as const}
                value={context.goal}
                onChange={(goal) => setContext({ ...context, goal })}
              />
              <ChipRow
                title="Skin feel"
                options={["Oily", "Dry", "Combo"] as const}
                value={context.skinFeel}
                onChange={(skinFeel) => setContext({ ...context, skinFeel })}
              />
              <ChipRow
                title="Current routine"
                options={["None", "Basic", "Heavy"] as const}
                value={context.routine}
                onChange={(routine) => setContext({ ...context, routine })}
              />
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center pt-0.5">
              <button
                type="button"
                onClick={(e) => open(libraryRef.current, e)}
                className="press card flex h-14 w-14 flex-col items-center justify-center justify-self-center !rounded-full"
                aria-label="Upload a photo"
              >
                <Icon d={ICONS.upload} className="h-5 w-5 -translate-y-px" />
              </button>
              <button
                type="button"
                onClick={(e) => open(cameraRef.current, e)}
                aria-label="Take selfie and scan"
                className="press flex h-[76px] w-[76px] items-center justify-center rounded-full bg-[var(--card)] p-[5px] [box-shadow:0_0_0_2px_var(--accent),0_12px_28px_-6px_oklch(0.38_0.085_158/0.55)]"
              >
                <span className="flex h-full w-full items-center justify-center rounded-full bg-[var(--ink)] text-[var(--card)]">
                  <Icon d={ICONS.camera} className="h-7 w-7 -translate-y-px" />
                </span>
              </button>
              <span className="eyebrow justify-self-center text-center" aria-hidden="true">
                Tap to
                <br />
                scan
              </span>
            </div>

            <p className="balance mx-auto text-center text-[11px] leading-snug text-[var(--muted)]">
              {noWidow("Your photo is sent to Anthropic for analysis. This app does not save it.")}
            </p>
            <SafetyNotes compact cautions={["Face a window and skip filters for a more consistent read."]} />
          </div>
        )}
      </div>
    </main>
  );
}
