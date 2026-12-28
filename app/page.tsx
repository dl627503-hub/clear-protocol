"use client";

import { ChangeEvent, ReactNode, useEffect, useRef, useState } from "react";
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

const label = "font-mono text-[10px] uppercase tracking-[0.18em] text-[#7C7C86]";
const panel = "rounded-xl border border-[#1E1E24] bg-[#0A0A0D]";

function Pills<T extends string>({
  title,
  options,
  value,
  onChange,
  disabled,
}: {
  title: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className={`${label} mb-2`}>{title}</legend>
      <div className="grid grid-cols-3 gap-1.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            onClick={() => onChange(o)}
            className={`min-h-11 rounded-lg border px-1.5 text-[12px] leading-tight transition-colors disabled:opacity-50 ${
              o === value
                ? "border-[#EDEDF0] bg-[#EDEDF0] text-[#050507]"
                : "border-[#1E1E24] text-[#A1A1AA]"
            }`}
          >
            {o}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function ShareCard({ result, photo }: { result: ScanResult; photo: string | null }) {
  const m = result.metrics;
  const rows = [
    ["Redness / PIE", m.redness_pie.score, ""],
    ["Texture & Pores", m.texture_pores.score, ""],
    ["Hydration Barrier", m.hydration_barrier.score, ""],
    ["Congestion Risk", m.congestion_risk.score, "lower is better"],
  ] as const;
  return (
    <section className={`${panel} overflow-hidden`}>
      <header className="flex items-center justify-between border-b border-[#1E1E24] px-4 py-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.28em]">ClearProtocol</span>
        <span className={label}>Skin Audit</span>
      </header>
      <div className="flex items-center gap-4 px-4 py-5">
        <div className="min-w-0 flex-1">
          <p className={label}>Clarity Index</p>
          <p className="mt-1 font-mono text-6xl font-light tabular-nums leading-none">
            {result.clarity_index}
            <span className="text-base text-[#5C5C66]">/100</span>
          </p>
          <p className="mt-3 break-words text-[14px] leading-snug text-[#D4D4D8]">{result.headline}</p>
        </div>
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo}
            alt="Your scanned selfie"
            className="h-28 w-24 shrink-0 rounded-lg border border-[#1E1E24] object-cover"
          />
        )}
      </div>
      <dl className="grid grid-cols-2 gap-px border-y border-[#1E1E24] bg-[#1E1E24]">
        {rows.map(([name, score, note]) => (
          <div key={name} className="bg-[#0A0A0D] px-4 py-3">
            <dt className="text-[11px] text-[#A1A1AA]">{name}</dt>
            <dd className="mt-1 font-mono text-2xl tabular-nums">{score}</dd>
            <div className="mt-2 h-px bg-[#26262E]">
              <div className="h-px bg-[#EDEDF0]" style={{ width: `${score}%` }} />
            </div>
            <p className="mt-1 h-3 font-mono text-[9px] uppercase tracking-wider text-[#5C5C66]">
              {note}
            </p>
          </div>
        ))}
      </dl>
      <div className="px-4 py-3">
        <p className={label}>Stop first</p>
        <p className="mt-1 text-[13px] leading-snug">{result.stop_doing[0].habit}</p>
        <p className="mt-3 font-mono text-[9px] leading-relaxed text-[#5C5C66]">
          AI cosmetic estimate · not medical advice
        </p>
      </div>
    </section>
  );
}

function Accordion({ title, meta, children }: { title: string; meta: string; children: ReactNode }) {
  return (
    <details className={`${panel} group`}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 [&::-webkit-details-marker]:hidden">
        <span className="text-[14px] font-medium">{title}</span>
        <span className="flex items-center gap-2">
          <span className={label}>{meta}</span>
          <Icon d={ICONS.chevron} className="h-4 w-4 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="border-t border-[#1E1E24] px-4">{children}</div>
    </details>
  );
}

function StepList({ steps }: { steps: Step[] }) {
  return (
    <ol className="divide-y divide-[#1E1E24]">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-3 py-3">
          <span className="font-mono text-[11px] tabular-nums text-[#5C5C66]">
            {String(i + 1).padStart(2, "0")}
          </span>
          <div className="min-w-0 break-words">
            <p className={label}>{s.product}</p>
            <p className="mt-1 font-mono text-[13px]">{s.active}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-[#A1A1AA]">{s.how}</p>
          </div>
        </li>
      ))}
    </ol>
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
  const resultRef = useRef<HTMLDivElement>(null);
  const busy = status === "preparing" || status === "scanning";

  useEffect(() => {
    if (status === "done") resultRef.current?.scrollIntoView({ block: "start" });
  }, [status]);

  async function scan(dataUrl: string) {
    setStatus("scanning");
    setError("");
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ image: dataUrl.split(",")[1], ...context }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error(data?.error || "Analysis failed. Please try again.");
      setResult(data as ScanResult);
      setStatus("done");
    } catch (e) {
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
    window.scrollTo(0, 0);
  }

  const secondary =
    "flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#1E1E24] text-[13px]";

  return (
    <main className="min-h-dvh overflow-x-hidden bg-[#050507] font-sans text-[#EDEDF0] antialiased [color-scheme:dark]">
      <div className="mx-auto w-full max-w-[430px] px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-[calc(1.25rem+env(safe-area-inset-top))]">
        <input ref={cameraRef} type="file" accept="image/*" capture="user" onChange={onFile} className="hidden" />
        <input ref={libraryRef} type="file" accept="image/*" onChange={onFile} className="hidden" />

        {status !== "done" || !result ? (
          <div className="space-y-6">
            <header className="border-b border-[#1E1E24] pb-5">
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
              disabled={busy}
            />
            <Pills
              title="Skin feel"
              options={["Oily", "Dry", "Combo"] as const}
              value={context.skinFeel}
              onChange={(skinFeel) => setContext({ ...context, skinFeel })}
              disabled={busy}
            />
            <Pills
              title="Current routine"
              options={["None", "Basic", "Heavy"] as const}
              value={context.routine}
              onChange={(routine) => setContext({ ...context, routine })}
              disabled={busy}
            />

            {photo && (
              <div className={`${panel} flex items-center gap-3 p-3`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo} alt="Selected selfie" className="h-20 w-16 rounded-lg object-cover" />
                <p className={label}>{busy ? "Analyzing your photo" : "Photo ready"}</p>
              </div>
            )}

            <div aria-live="polite">
              {busy && (
                <div className="space-y-2">
                  <div className="h-px overflow-hidden bg-[#1E1E24]">
                    <div className="h-px w-full animate-pulse bg-[#EDEDF0]" />
                  </div>
                  <p className={label}>
                    {status === "preparing" ? "Preparing image" : "Auditing. This can take up to a minute"}
                  </p>
                </div>
              )}
              {error && (
                <div className="rounded-xl border border-[#5A2A2E] p-3 text-[13px] leading-relaxed text-[#F0B8BC]">
                  <p>{error}</p>
                  {photo && (
                    <button type="button" onClick={() => scan(photo)} className="mt-1 min-h-11 underline">
                      Retry this photo
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => cameraRef.current?.click()}
                className="flex min-h-14 w-full items-center justify-center gap-2.5 rounded-xl bg-[#EDEDF0] text-[15px] font-medium text-[#050507] disabled:opacity-40"
              >
                <Icon d={ICONS.camera} className="h-5 w-5" />
                Take Selfie &amp; Scan
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => libraryRef.current?.click()}
                className={`${secondary} w-full disabled:opacity-40`}
              >
                <Icon d={ICONS.upload} />
                Upload a Photo
              </button>
            </div>

            <p className="text-[11px] leading-relaxed text-[#5C5C66]">
              Face a window, no filter. Your photo is sent to Anthropic for analysis and this app does not
              save it. {DISCLAIMER}
            </p>
          </div>
        ) : (
          <div ref={resultRef} className="space-y-3">
            <ShareCard result={result} photo={showPhoto ? photo : null} />
            <button
              type="button"
              onClick={() => setShowPhoto((v) => !v)}
              className={`${label} min-h-11 w-full`}
            >
              {showPhoto ? "Hide photo before sharing" : "Show photo on card"}
            </button>

            {result.see_professional && (
              <div className="rounded-xl border border-[#4A3F24] p-4 text-[13px] leading-relaxed text-[#E8D6A6]">
                {result.see_professional}
              </div>
            )}

            <Accordion title="AM Routine" meta={`${result.am_routine.length} steps`}>
              <StepList steps={result.am_routine} />
            </Accordion>
            <Accordion title="PM Routine" meta={`${result.pm_routine.length} steps`}>
              <StepList steps={result.pm_routine} />
            </Accordion>
            <Accordion title="What to Stop Doing" meta={`${result.stop_doing.length} flags`}>
              <ul className="divide-y divide-[#1E1E24]">
                {result.stop_doing.map((s, i) => (
                  <li key={i} className="py-3 text-[13px] leading-relaxed">
                    <p className="font-medium">{s.habit}</p>
                    <p className="mt-1 text-[#A1A1AA]">{s.why}</p>
                    <p className="mt-1">Instead: {s.instead}</p>
                  </li>
                ))}
              </ul>
            </Accordion>
            <Accordion title="Observations" meta="4 metrics">
              <dl className="divide-y divide-[#1E1E24]">
                {(
                  [
                    ["Redness / PIE", result.metrics.redness_pie],
                    ["Texture & Pores", result.metrics.texture_pores],
                    ["Hydration Barrier", result.metrics.hydration_barrier],
                    ["Congestion Risk", result.metrics.congestion_risk],
                  ] as const
                ).map(([name, metric]) => (
                  <div key={name} className="py-3">
                    <dt className={label}>{name}</dt>
                    <dd className="mt-1 text-[13px] leading-relaxed">{metric.observation}</dd>
                  </div>
                ))}
              </dl>
            </Accordion>
            <Accordion title="Timeline & Cautions" meta="Weeks">
              <ul className="divide-y divide-[#1E1E24]">
                {result.timeline.map((t, i) => (
                  <li key={i} className="py-3 text-[13px] leading-relaxed">
                    <p className="font-mono tabular-nums">{t.weeks}</p>
                    <p className="mt-1 text-[#A1A1AA]">{t.expect}</p>
                  </li>
                ))}
                {result.cautions.map((c, i) => (
                  <li key={`c${i}`} className="py-3 text-[13px] leading-relaxed text-[#A1A1AA]">
                    {c}
                  </li>
                ))}
              </ul>
            </Accordion>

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
            <p className="pt-2 text-[11px] leading-relaxed text-[#5C5C66]">{DISCLAIMER}</p>
          </div>
        )}
      </div>
    </main>
  );
}
