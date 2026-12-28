"use client";

import { ChangeEvent, CSSProperties, KeyboardEvent, useEffect, useRef, useState } from "react";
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

const label = "font-mono text-[10px] uppercase tracking-[0.18em] text-[#71717A]";
const press = "transition-transform duration-150 active:scale-[0.98]";
const secondary = `${press} card flex min-h-12 items-center justify-center gap-2 text-[13px]`;

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

const ACCENT = "#1E4D3B";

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
      <legend className={`${label} mb-2`}>{title}</legend>
      <div className="grid grid-cols-3 gap-1.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            onClick={() => onChange(o)}
            className={`${press} min-h-11 rounded-xl border px-1.5 text-[12px] leading-tight ${
              o === value
                ? "border-[#09090B] bg-[#09090B] font-medium text-white"
                : "border-[#E5E5EA] bg-white text-[#71717A]"
            }`}
          >
            {o}
          </button>
        ))}
      </div>
    </fieldset>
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
    <div className="rise flex flex-col items-center pt-4">
      <div className="card relative aspect-[3/4] w-full max-w-[280px] overflow-hidden !rounded-[2rem]">
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="Your selfie being analyzed" className="h-full w-full object-cover" />
        )}
        <div className="sweep pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-[#1E4D3B] shadow-[0_0_0_1px_rgba(255,255,255,0.7),0_0_18px_6px_rgba(30,77,59,0.4)]" />
        </div>
        {corners.map((c) => (
          <span key={c} aria-hidden="true" className={`breathe absolute h-7 w-7 border-white drop-shadow-[0_0_2px_rgba(0,0,0,0.45)] ${c}`} />
        ))}
      </div>
      <p role="status" className="sr-only">
        Analyzing your photo
      </p>
      <ul className="mt-7 w-full max-w-[280px] space-y-3" aria-hidden="true">
        {phases.map(([text, ms]) => (
          <li key={text} className="phase flex items-center gap-3" style={delay(ms)}>
            <span className="h-1.5 w-1.5 rounded-full bg-[#09090B]" />
            <span className="font-mono text-[12px]">{text}</span>
          </li>
        ))}
      </ul>
      <p className={`${label} mt-6`}>Usually under a minute</p>
    </div>
  );
}

const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function ClarityRing({ score }: { score: number }) {
  const arc = useRef<SVGCircleElement>(null);
  const value = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
        <circle cx="60" cy="60" r={RADIUS} fill="none" stroke="#E5E5EA" strokeWidth="5" />
        <circle
          ref={arc}
          cx="60"
          cy="60"
          r={RADIUS}
          fill="none"
          stroke={ACCENT}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          style={{ strokeDashoffset: CIRCUMFERENCE }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span ref={value} className="font-mono text-[42px] font-light tabular-nums leading-none">
          0
        </span>
        <span className={`${label} mt-1.5`}>Clarity</span>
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
    <section className="card rise overflow-hidden">
      <header className="flex items-center justify-between border-b border-[#E5E5EA] px-4 py-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.28em]">ClearProtocol</span>
        <span className={label}>Skin Audit</span>
      </header>
      <div className="px-4 py-5">
        <div className="flex items-center justify-center gap-6">
          <ClarityRing score={result.clarity_index} />
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photo}
              alt="Your scanned selfie"
              className="h-36 w-28 shrink-0 rounded-2xl border border-[#E5E5EA] object-cover"
            />
          )}
        </div>
        <p className="mt-4 break-words text-center text-[14px] leading-snug text-[#09090B]">
          {result.headline}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-2 px-3">
        {rows.map(([name, score, reversed], i) => {
          return (
            <div
              key={name}
              className="rise rounded-xl border border-[#E5E5EA] bg-[#F8F8FA] px-3 py-2.5"
              style={delay(150 + i * 80)}
            >
              <dt className="text-[11px] text-[#71717A]">{name}</dt>
              <dd className="mt-1 flex items-baseline justify-between">
                <span className="font-mono text-2xl tabular-nums">{score}</span>
                {reversed && <span className="font-mono text-[9px] text-[#71717A]">LOWER IS BETTER</span>}
              </dd>
              <div className="mt-2 h-0.5 overflow-hidden rounded-full bg-[#E5E5EA]" aria-hidden="true">
                <div className="h-full" style={{ transform: `scaleX(${score / 100})`, transformOrigin: "left" }}>
                  <div className="grow-x h-full" style={{ background: ACCENT, ...delay(250 + i * 80) }} />
                </div>
              </div>
            </div>
          );
        })}
      </dl>
      <div className="px-4 py-4">
        <p className={label}>Stop first</p>
        <p className="mt-1 text-[13px] leading-snug">{result.stop_doing[0].habit}</p>
        <p className="mt-3 font-mono text-[9px] leading-relaxed text-[#71717A]">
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
        <div className="h-0.5 flex-1 overflow-hidden rounded-full bg-[#E5E5EA]" aria-hidden="true">
          <div
            className="h-full origin-left bg-[#1E4D3B] transition-transform duration-500"
            style={{ transform: `scaleX(${count / steps.length})` }}
          />
        </div>
        <span className={`${label} tabular-nums`}>
          {count}/{steps.length} done
        </span>
      </div>
      <ol className="space-y-2">
        {steps.map((s, i) => {
          const key = `${prefix}-${i}`;
          const checked = done.has(key);
          return (
            <li key={key} className="rise" style={delay(i * 50)}>
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                onClick={() => onToggle(key)}
                className={`${press} card flex w-full items-start gap-3 p-4 text-left`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                    checked ? "border-[#1E4D3B] text-[#1E4D3B]" : "border-[#C7C7CF]"
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" aria-hidden="true">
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
                <span className={`min-w-0 flex-1 break-words ${checked ? "opacity-50" : ""}`}>
                  <span className={`${label} block`}>
                    {String(i + 1).padStart(2, "0")} · {s.product}
                  </span>
                  <span className="mt-1 block font-mono text-[13px]">{s.active}</span>
                  <span className="mt-1 block text-[13px] leading-relaxed text-[#71717A]">{s.how}</span>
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
      <div className="sticky top-0 z-10 bg-[#F8F8FA] pb-3 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <div
          role="tablist"
          aria-label="Protocol"
          onKeyDown={onKeyDown}
          className="rounded-2xl border border-[#E5E5EA] bg-white p-1 shadow-[0_2px_12px_rgba(0,0,0,0.04)]"
        >
          <div className="relative grid grid-cols-3">
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-1/3 rounded-xl bg-[#1E4D3B] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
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
                className={`${press} relative min-h-11 font-mono text-[11px] tracking-[0.08em] ${
                  tab === id ? "text-white" : "text-[#71717A]"
                }`}
              >
                {text}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div key={tab} id="protocol-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="rise">
        {tab === "avoid" ? (
          <ul className="space-y-2">
            {result.stop_doing.map((s, i) => (
              <li key={i} className="card rise p-4 text-[13px] leading-relaxed" style={delay(i * 50)}>
                <p className="font-medium">{s.habit}</p>
                <p className="mt-1 text-[#71717A]">{s.why}</p>
                <p className="mt-2 border-t border-[#E5E5EA] pt-2">
                  <span className={label}>Instead </span>
                  {s.instead}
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

      {result.cautions.length > 0 && (
        <ul className="mt-4 space-y-1 text-[12px] leading-relaxed text-[#71717A]">
          {result.cautions.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      )}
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
    <details className="card group">
      <summary
        className={`${press} flex min-h-14 cursor-pointer list-none items-center justify-between px-4 text-[14px] [&::-webkit-details-marker]:hidden`}
      >
        Observations &amp; Timeline
        <Icon d={ICONS.chevron} className="h-4 w-4 transition-transform group-open:rotate-180" />
      </summary>
      <dl className="rise divide-y divide-[#E5E5EA] border-t border-[#E5E5EA] px-4">
        {rows.map(([term, text], i) => (
          <div key={i} className="py-3">
            <dt className={label}>{term}</dt>
            <dd className="mt-1 text-[13px] leading-relaxed">{text}</dd>
          </div>
        ))}
      </dl>
    </details>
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

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [status]);

  useEffect(() => () => requestRef.current?.abort(), []);

  async function scan(dataUrl: string) {
    setStatus("scanning");
    setError("");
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
      setResult(data as ScanResult);
      setStatus("done");
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(
        e instanceof TypeError
          ? "Network error. Check your connection and retry."
          : (e as Error).message,
      );
      setStatus("idle");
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
    setResult(null);
    setPhoto(null);
    setError("");
    setCopied("");
    setStatus("idle");
  }

  return (
    <main
      onTouchStart={() => {}}
      className="top-light relative min-h-dvh bg-[#F8F8FA] font-sans text-[#09090B] antialiased"
    >
      <div className="relative mx-auto w-full max-w-[430px] px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(1.25rem+env(safe-area-inset-top))]">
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
              className={`${label} ${press} min-h-11 w-full`}
            >
              {showPhoto ? "Hide photo before sharing" : "Show photo on card"}
            </button>

            {result.see_professional && (
              <div className="rounded-2xl border border-[#EBD9A8] bg-[#FFFBF0] p-4 text-[13px] leading-relaxed text-[#6B4E0E]">
                {result.see_professional}
              </div>
            )}

            <Protocol result={result} />
            <Details result={result} />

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
            <p aria-live="polite" className={`${label} h-4 text-center`}>
              {copied}
            </p>
            <button type="button" onClick={reset} className={`${secondary} w-full`}>
              New Scan
            </button>
            <p className="pt-2 text-[11px] leading-relaxed text-[#71717A]">{DISCLAIMER}</p>
          </div>
        ) : (
          <div className="space-y-6">
            <header className="border-b border-[#E5E5EA] pb-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.28em]">ClearProtocol</p>
              <h1 className="mt-4 text-[28px] font-light leading-tight tracking-tight">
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
                className="card rise flex items-center gap-3 !border-[#F1C9CC] !bg-[#FFF5F5] p-3 text-[13px] leading-relaxed text-[#9B1C28]"
              >
                {photo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo} alt="Selected selfie" className="h-20 w-16 shrink-0 rounded-lg object-cover" />
                )}
                <div className="min-w-0">
                  <p>{error}</p>
                  {photo && (
                    <button type="button" onClick={() => scan(photo)} className={`${press} min-h-11 underline`}>
                      Retry this photo
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                className={`${press} flex min-h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-[#09090B] text-[15px] font-medium text-white`}
              >
                <Icon d={ICONS.camera} className="h-5 w-5" />
                Take Selfie &amp; Scan
              </button>
              <button type="button" onClick={() => libraryRef.current?.click()} className={`${secondary} w-full`}>
                <Icon d={ICONS.upload} />
                Upload a Photo
              </button>
            </div>

            <p className="text-[11px] leading-relaxed text-[#71717A]">
              Face a window, no filter. Your photo is sent to Anthropic for analysis and this app does not
              save it. {DISCLAIMER}
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
