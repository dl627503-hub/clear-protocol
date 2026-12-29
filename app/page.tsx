@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  color-scheme: light;
  --canvas: oklch(0.985 0.003 95);
  --sunken: oklch(0.962 0.005 95);
  --card: oklch(1 0 0);
  --ink: oklch(0.14 0.01 260);
  --muted: oklch(0.49 0.015 260);
  --hairline: oklch(0.91 0.006 260);
  --accent: oklch(0.38 0.085 158);
  --accent-wash: oklch(0.38 0.085 158 / 0.08);
  --obsidian: oklch(0.14 0.02 160);
  --obsidian-raised: oklch(1 0 0 / 0.055);
  --on-dark: oklch(0.98 0.005 160);
  --on-dark-muted: oklch(0.77 0.025 165);
  --mint: oklch(0.86 0.12 165);
  --spring: cubic-bezier(0.22, 1.35, 0.36, 1);
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
  --elevation:
    inset 0 1px 0 oklch(1 0 0), 0 0 0 0.5px oklch(0.14 0.01 260 / 0.1),
    0 1px 2px oklch(0.14 0.01 260 / 0.05), 0 10px 30px oklch(0.14 0.01 260 / 0.06);
}

html,
body {
  background: var(--canvas);
  color: var(--ink);
  overflow-x: clip;
}

body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
  font-kerning: normal;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
  -webkit-text-size-adjust: 100%;
}

h1,
h2,
h3,
.balance {
  text-wrap: balance;
}

p,
li,
dd {
  text-wrap: pretty;
  max-width: 60ch;
}

button,
summary {
  touch-action: manipulation;
  -webkit-user-select: none;
  user-select: none;
}

:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.display {
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
  letter-spacing: -0.03em;
  line-height: 1.05;
}

.tnum {
  font-variant-numeric: tabular-nums;
}

.eyebrow {
  font-family: ui-monospace, "SF Mono", Menlo, monospace;
  font-size: 10px;
  line-height: 1.6;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--muted);
}

.on-dark .eyebrow {
  color: var(--on-dark-muted);
}

.card {
  background: var(--card);
  border-radius: 1.5rem;
  box-shadow: var(--elevation);
}

.obsidian {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  color: var(--on-dark);
  background:
    radial-gradient(90% 55% at 18% 8%, oklch(0.45 0.11 160 / 0.55), transparent 70%),
    radial-gradient(70% 45% at 100% 100%, oklch(0.4 0.09 170 / 0.35), transparent 70%),
    var(--obsidian);
  border-radius: 1.75rem;
  box-shadow:
    inset 0 1px 0 oklch(1 0 0 / 0.16), inset 0 0 0 1px oklch(1 0 0 / 0.07),
    0 2px 4px oklch(0.14 0.02 160 / 0.18), 0 22px 44px -16px oklch(0.2 0.05 160 / 0.45);
}

.frost {
  background: oklch(1 0 0 / 0.09);
  box-shadow: inset 0 1px 0 oklch(1 0 0 / 0.18), inset 0 0 0 1px oklch(1 0 0 / 0.08);
  -webkit-backdrop-filter: blur(14px) saturate(1.4);
  backdrop-filter: blur(14px) saturate(1.4);
}

.dock {
  background: oklch(1 0 0 / 0.82);
  box-shadow:
    inset 0 1px 0 oklch(1 0 0 / 0.95), inset 0 0 0 1px oklch(1 0 0 / 0.55),
    0 0 0 0.5px oklch(0.14 0.01 260 / 0.14), 0 12px 32px -8px oklch(0.14 0.01 260 / 0.2);
  -webkit-backdrop-filter: blur(24px) saturate(1.8);
  backdrop-filter: blur(24px) saturate(1.8);
}

.press {
  transition: transform 0.35s var(--spring), opacity 0.35s var(--ease-out);
  transition-delay: var(--delay, 0ms);
}

.press:active {
  transform: scale(0.96);
  transition-duration: 0.08s;
  transition-delay: 0ms;
}

.enter {
  transition: opacity 0.5s var(--ease-out), transform 0.6s var(--spring);
  transition-delay: var(--delay, 0ms);
}

.enter.press:active {
  transition-delay: 0ms;
}

.reveal {
  transform-origin: 50% var(--origin-y, 70%);
  transition: opacity 0.45s var(--ease-out), transform 0.55s var(--spring);
}

.arc {
  stroke-dashoffset: var(--offset);
  transition: stroke-dashoffset 1.1s var(--ease-out);
  transition-delay: var(--delay, 0ms);
}

.bar {
  transform: scaleX(var(--fill));
  transform-origin: left;
  transition: transform 0.6s var(--ease-out);
}

.wash {
  opacity: 0;
  transform: scale(0.96);
  transition: opacity 0.3s var(--ease-out), transform 0.45s var(--spring);
}

[aria-checked="true"] .wash {
  opacity: 1;
  transform: none;
}

.draw {
  stroke-dasharray: 24;
  stroke-dashoffset: 24;
  transition: stroke-dashoffset 0.3s var(--ease-out);
}

[aria-checked="true"] .draw {
  stroke-dashoffset: 0;
}

@starting-style {
  .enter {
    opacity: 0;
    transform: translateY(8px);
  }

  .reveal {
    opacity: 0;
    transform: scale(0.92);
  }

  .arc {
    stroke-dashoffset: var(--length);
  }

  .bar {
    transform: scaleX(0);
  }
}

.mesh {
  animation: mesh 3.6s ease-in-out infinite;
}

.glide {
  animation: sweep 4.2s cubic-bezier(0.45, 0, 0.55, 1) infinite alternate;
}

.sweep {
  animation: sweep 2.2s cubic-bezier(0.45, 0, 0.55, 1) infinite alternate;
  animation-delay: var(--delay, 0ms);
  will-change: transform;
}

.laser {
  background: var(--mint);
  box-shadow: 0 0 0 1px oklch(0.38 0.085 158), 0 0 16px 4px oklch(0.75 0.15 162 / 0.7);
}

.trail {
  background: linear-gradient(to bottom, transparent, oklch(0.62 0.14 160 / 0.38), transparent);
}

.bracket {
  animation: bracket 1.8s var(--ease-out) infinite alternate;
}

.pulse {
  animation: pulse 1.8s ease-in-out infinite;
}

.phase {
  opacity: 0.32;
  animation: light 0.4s ease forwards;
  animation-delay: var(--delay, 0ms);
}

::view-transition {
  pointer-events: none;
}

::view-transition-group(*) {
  animation-duration: 0.6s;
  animation-timing-function: var(--ease-out);
}

::view-transition-old(selfie),
::view-transition-new(selfie) {
  height: 100%;
  object-fit: cover;
}

@keyframes sweep {
  from {
    transform: translateY(0);
  }
  to {
    transform: translateY(100%);
  }
}

@keyframes mesh {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 1;
  }
}

@keyframes bracket {
  to {
    transform: scale(0.95);
  }
}

@keyframes pulse {
  50% {
    opacity: 0.3;
  }
}

@keyframes light {
  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 1ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 1ms !important;
    transition-delay: 0ms !important;
  }
  .sweep,
  .glide {
    display: none;
  }
}
