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
      strokeWidth="1.5"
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
  "press card flex min-h-[52px] items-center justify-center gap-2 text-[14px] font-medium";

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

const noWidow = (text: string) => text.trim().replace(/\s+(\S{1,14})$/, "\u00a0$1");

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
      element.style.transition = "transform 0.55s var(--ease-out)";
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

function Pills<T extends string>({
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
    <fieldset className="min-w-0">
      <legend className="eyebrow mb-2">{title}</legend>
      <div className="grid grid-cols-3 gap-2">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            onClick={() => onChange(o)}
            className={`press balance min-h-[48px] rounded-2xl px-1.5 text-[12px] leading-tight ${
              o === value
                ? "bg-[var(--ink)] font-medium text-[var(--card)]"
                : "bg-[var(--card)] text-[var(--muted)] [box-shadow:var(--elevation)]"
            }`}
          >
            {o}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Disclosure({ title, meta, children }: { title: string; meta: string; children: ReactNode }) {
  return (
    <details className="card group">
      <summary className="press flex min-h-[60px] cursor-pointer list-none items-center gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-medium">{title}</span>
          <span className="eyebrow block">{meta}</span>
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

function SafetyNotes({ cautions }: { cautions: string[] }) {
  const notes = [...cautions, DISCLAIMER];
  return (
    <Disclosure
      title="Safety & Clinical Notes"
      meta={notes.length === 1 ? "1 note" : `${notes.length} notes · read before starting`}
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
  const corners = [
    "left-3 top-3 border-l border-t rounded-tl-lg",
    "right-3 top-3 border-r border-t rounded-tr-lg",
    "bottom-3 left-3 border-b border-l rounded-bl-lg",
    "bottom-3 right-3 border-b border-r rounded-br-lg",
  ];
  const phases = [
    ["Analyzing surface clarity...", 0],
    ["Checking pore & redness profile...", 5000],
    ["Building AM/PM protocol...", 12000],
  ] as const;
  return (
    <div className="flex flex-col items-center pt-4">
      <div className="reveal card relative aspect-[3/4] w-full max-w-[280px] overflow-hidden !rounded-[2rem]">
        {photo && (
          <Selfie src={photo} alt="Your selfie being analyzed" className="h-full w-full rounded-[2rem]" />
        )}
        <div className="sweep pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="scanline absolute inset-x-0 top-0 h-0.5" />
        </div>
        {corners.map((c) => (
          <span
            key={c}
            aria-hidden="true"
            className={`breathe absolute h-7 w-7 border-[var(--card)] drop-shadow-[0_0_2px_oklch(0.14_0.01_260/0.45)] ${c}`}
          />
        ))}
      </div>
      <p role="status" className="sr-only">
        Analyzing your photo
      </p>
      <ul className="mt-7 w-full max-w-[280px] space-y-3" aria-hidden="true">
        {phases.map(([text, ms]) => (
          <li key={text} className="phase flex items-center gap-3" style={delay(ms)}>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
            <span className="font-mono text-[12px]">{text}</span>
          </li>
        ))}
      </ul>
      <p className="eyebrow mt-6">Usually under a minute</p>
    </div>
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
    <div
      className="relative h-36 w-36 shrink-0"
      role="img"
      aria-label={`Clarity Index ${score} out of 100`}
    >
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={RADIUS} fill="none" strokeWidth="5" className="stroke-[var(--hairline)]" />
        <circle
          ref={arc}
          cx="60"
          cy="60"
          r={RADIUS}
          fill="none"
          className="stroke-[var(--accent)]"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          style={{ strokeDashoffset: CIRCUMFERENCE }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span ref={value} className="display tnum text-[46px] font-light">
          0
        </span>
        <span className="eyebrow mt-1">Clarity</span>
      </div>
    </div>
  );
}

function ShareCard({ result, photo }: { result: ScanResult; photo: string | null }) {
  const m = result.metrics;
  const rows = [
    ["Redness / PIE", m.redness_pie.score, false],
    ["Texture & Pores", m.texture_pores.score, false],
    ["Hydration Barrier", m.hydration_barrier.score, false],
    ["Congestion Risk", m.congestion_risk.score, true],
  ] as const;
  return (
    <section className="card overflow-hidden">
      <header className="flex items-center justify-between border-b border-[var(--hairline)] px-4 py-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.28em]">ClearProtocol</span>
        <span className="eyebrow">Skin Audit</span>
      </header>
      <div className="px-4 py-5">
        <div className="flex items-center justify-center gap-6">
          <ClarityRing score={result.clarity_index} />
          {photo && (
            <Selfie
              src={photo}
              alt="Your scanned selfie"
              className="h-36 w-[108px] shrink-0 rounded-2xl"
            />
          )}
        </div>
        <h2 className="display mx-auto mt-4 max-w-[24ch] break-words text-center text-[20px] font-medium !leading-tight">
          {noWidow(result.headline)}
        </h2>
      </div>
      <dl className="grid grid-cols-2 gap-2 px-3">
        {rows.map(([name, score, reversed], i) => (
          <div key={name} className="enter rounded-2xl bg-[var(--sunken)] px-3 py-2.5" style={delay(150 + i * 80)}>
            <dt className="text-[11px] text-[var(--muted)]">{name}</dt>
            <dd className="mt-1 flex items-baseline justify-between gap-1">
              <span className="display tnum text-[26px]">{score}</span>
              {reversed && <span className="font-mono text-[9px] text-[var(--muted)]">LOWER IS BETTER</span>}
            </dd>
            <div className="mt-2 h-0.5 overflow-hidden rounded-full bg-[var(--hairline)]" aria-hidden="true">
              <div
                className="bar h-full bg-[var(--accent)]"
                style={{ "--fill": score / 100, "--delay": `${250 + i * 80}ms` } as CSSProperties}
              />
            </div>
          </div>
        ))}
      </dl>
      <div className="px-4 py-4">
        <p className="eyebrow">Stop first</p>
        <p className="mt-1 text-[13px] leading-snug">{noWidow(result.stop_doing[0].habit)}</p>
        <p className="mt-3 font-mono text-[9px] leading-relaxed text-[var(--muted)]">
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
      <div className="mb-3 flex items-center gap-3">
        <div className="h-0.5 flex-1 overflow-hidden rounded-full bg-[var(--hairline)]" aria-hidden="true">
          <div
            className="bar h-full bg-[var(--accent)]"
            style={{ "--fill": count / steps.length } as CSSProperties}
          />
        </div>
        <span className="eyebrow tnum">
          {count}/{steps.length} done
        </span>
      </div>
      <ol className="space-y-2">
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
                className="press card flex min-h-[44px] w-full items-start gap-3 p-4 text-left"
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${
                    checked
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[oklch(0.78_0.01_260)]"
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 translate-x-[0.5px]" fill="none" aria-hidden="true">
                    <path
                      className="draw"
                      d="m5 12.5 4.5 4.5L19 7.5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className={`min-w-0 flex-1 break-words ${checked ? "opacity-60" : ""}`}>
                  <span className="eyebrow tnum block">
                    {String(i + 1).padStart(2, "0")} · {s.product}
                  </span>
                  <span className="mt-1 block text-[15px] font-medium tracking-[-0.01em]">{s.active}</span>
                  <span className="mt-1 block max-w-[60ch] text-[13px] leading-relaxed text-[var(--muted)] [text-wrap:pretty]">
                    {noWidow(s.how)}
                  </span>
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
    <section className="pt-3">
      <div className="sticky top-0 z-10 bg-[var(--canvas)] pb-3 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <div role="tablist" aria-label="Protocol" onKeyDown={onKeyDown} className="card !rounded-2xl p-1">
          <div className="relative grid grid-cols-3">
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-1/3 rounded-xl bg-[var(--accent)] transition-transform duration-500 ease-[cubic-bezier(0.22,1.35,0.36,1)]"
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
                className={`press relative min-h-[44px] font-mono text-[11px] tracking-[0.06em] ${
                  tab === id ? "text-[var(--card)]" : "text-[var(--muted)]"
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
          <ul className="space-y-2">
            {result.stop_doing.map((s, i) => (
              <li key={i} className="card enter p-4 text-[13px] leading-relaxed" style={delay(i * 50)}>
                <h3 className="text-[15px] font-medium tracking-[-0.01em]">{noWidow(s.habit)}</h3>
                <p className="mt-1 text-[var(--muted)]">{noWidow(s.why)}</p>
                <p className="mt-2 border-t border-[var(--hairline)] pt-2">
                  <span className="eyebrow">Instead </span>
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
      className="top-light relative min-h-screen min-h-[100dvh] bg-[var(--canvas)] text-[var(--ink)]"
    >
      <div className="relative mx-auto w-full max-w-[430px] pb-[calc(2rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[calc(1.25rem+env(safe-area-inset-top))]">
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
              <p className="rounded-2xl border border-[oklch(0.86_0.08_85)] bg-[oklch(0.98_0.02_85)] p-4 text-[13px] leading-relaxed text-[oklch(0.42_0.08_75)]">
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
            <button type="button" onClick={reset} className={`${secondary} w-full`}>
              New Scan
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <header className="pb-2 pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.28em]">ClearProtocol</p>
              <h1 className="display mt-5 text-[42px] font-semibold">
                One photo.
                <br />
                Your skin protocol.
              </h1>
            </header>

            <Pills
              title="Primary goal"
              options={["Clear Breakouts", "Fade Red Marks", "Texture & Tone"] as const}
              value={context.goal}
              onChange={(goal) => setContext({ ...context, goal })}
            />
            <Pills
              title="Skin feel"
              options={["Oily", "Dry", "Combo"] as const}
              value={context.skinFeel}
              onChange={(skinFeel) => setContext({ ...context, skinFeel })}
            />
            <Pills
              title="Current routine"
              options={["None", "Basic", "Heavy"] as const}
              value={context.routine}
              onChange={(routine) => setContext({ ...context, routine })}
            />

            {error && (
              <div
                role="alert"
                className="enter flex items-center gap-3 rounded-2xl border border-[oklch(0.87_0.05_20)] bg-[oklch(0.975_0.012_20)] p-3 text-[13px] leading-relaxed text-[oklch(0.45_0.15_22)]"
              >
                {photo && <Selfie src={photo} alt="Selected selfie" className="w-[60px] shrink-0 rounded-xl" />}
                <div className="min-w-0">
                  <p>{noWidow(error)}</p>
                  {photo && (
                    <button type="button" onClick={() => scan(photo)} className="press min-h-[44px] underline">
                      Retry this photo
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                onClick={(e) => open(cameraRef.current, e)}
                className="press flex min-h-[58px] w-full items-center justify-center gap-2.5 rounded-full bg-[var(--ink)] text-[16px] font-medium text-[var(--card)]"
              >
                <Icon d={ICONS.camera} className="h-5 w-5" />
                Take Selfie &amp; Scan
              </button>
              <button
                type="button"
                onClick={(e) => open(libraryRef.current, e)}
                className={`${secondary} w-full !rounded-full`}
              >
                <Icon d={ICONS.upload} />
                Upload a Photo
              </button>
            </div>

            <p className="balance mx-auto text-center text-[12px] leading-relaxed text-[var(--muted)]">
              {noWidow("Your photo is sent to Anthropic for analysis. This app does not save it.")}
            </p>
            <SafetyNotes cautions={["Face a window and skip filters for a more consistent read."]} />
          </div>
        )}
      </div>
    </main>
  );
}
