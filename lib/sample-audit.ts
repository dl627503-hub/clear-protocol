/* The report behind "View Sample Audit". The face is an illustration, but its findings run through
   the same calibration, differential and formulation rules as a real scan. */

import type { ScanResult } from "../app/api/scan/route";
import {
  SUBSTITUTES,
  calibrateByFindings,
  differentiateFindings,
  followUpQuestion,
  validateAndEnrichProtocol,
  type Finding,
  type Step,
  type ZoneName,
} from "./skin-engine";

/* Where each marker starts when a scan gives no position: percentages across and down the photo frame. */
export const DEFAULT_PINS: Record<ZoneName, { x: number; y: number }> = {
  forehead_tzone: { x: 50, y: 28 },
  under_eye: { x: 36, y: 44 },
  cheeks_midface: { x: 28, y: 57 },
  jawline_chin: { x: 42, y: 75 },
};

export const SAMPLE_CONTEXT = {
  goal: "Breakouts & Congestion",
  skinFeel: "Combo",
  routine: "Basic",
  budget: "Essential",
} as const;

/* A neutral, everyday face. */
const FINDINGS: Finding[] = [
  { zone: "T-zone", kind: "oiliness", finding: "mild shine on forehead and nose", severity: "minor" },
  { zone: "cheeks", kind: "diffuse_redness", finding: "soft flush across both cheeks", severity: "minor" },
  { zone: "chin", kind: "blemish", finding: "two small raised spots", severity: "minor", spot_count: 2 },
  { zone: "nose", kind: "freckle_or_mole", finding: "light freckles across the nose", severity: "minor" },
];

const SPOT_GEL: Step = {
  step_title: "Spot Treatment",
  vehicle_type: "Spot Gel",
  active_ingredient: "Salicylic Acid 2%",
  mechanism: "Helps loosen the plug inside a small spot.",
  application_protocol: "Dab a little on each spot after cleansing and let it dry before moisturizer.",
  irritation_guardrail: "Light tingling is normal. Stop if the skin peels or burns.",
  usage: "A small dab on each spot",
  example_products: [],
};

const { gentleCleanser, niacinamideSerum, ceramideCream, mineralSunscreen } = SUBSTITUTES;

export function sampleAudit(): ScanResult {
  const { counted } = differentiateFindings(FINDINGS);
  const { tier, score } = calibrateByFindings("mostly_clear", 82, counted);
  const plan = validateAndEnrichProtocol(
    {
      am_routine: [gentleCleanser, niacinamideSerum, ceramideCream, mineralSunscreen],
      pm_routine: [gentleCleanser, SPOT_GEL, ceramideCream],
      cautions: ["Patch test anything new for a few days first.", "Stop any product that burns or makes your skin swell."],
    },
    {
      filters: [],
      budget: SAMPLE_CONTEXT.budget,
      goal: SAMPLE_CONTEXT.goal,
      tier,
      ramp: { skinFeel: SAMPLE_CONTEXT.skinFeel, routine: SAMPLE_CONTEXT.routine },
    },
  );

  return {
    ...plan,
    usable: true,
    retake_reason: "",
    photo_note: "",
    natural_features: ["light freckles across the nose", "pores visible up close on the nose"],
    concerns: counted,
    tier,
    clarity_index: score,
    headline: "Healthy skin with two small spots",
    metrics: {
      redness_pie: { score: 78, observation: "Soft warmth on both cheeks, with no marks." },
      texture_pores: { score: 84, observation: "Smooth, with normal pores on the nose." },
      hydration_barrier: { score: 86, observation: "Comfortable surface with no flaking." },
      congestion_risk: { score: 18, observation: "Two small spots, nothing clustered." },
    },
    skin_profile_summary: {
      apparent_skin_type: "Combination: a little shine through the center, comfortable elsewhere.",
      barrier_status: "Looks settled, with no flaking or peeling.",
      tone_considerations: "Freckles and a natural flush, both left alone.",
      root_causes: "Oil through the T-zone, friction and touching are likely contributors.",
    },
    zone_analysis: {
      forehead_tzone: {
        status: "focus",
        observation: "Light shine through the center. Smooth otherwise.",
        care_note: "Cleanse gently. There’s no need to strip the oil.",
        ...DEFAULT_PINS.forehead_tzone,
      },
      cheeks_midface: {
        status: "focus",
        observation: "Soft, even flush. No separate spots.",
        care_note: "Soothe and protect. Don’t treat it like a breakout.",
        ...DEFAULT_PINS.cheeks_midface,
      },
      jawline_chin: {
        status: "focus",
        observation: "Two small raised spots on the chin.",
        care_note: "Dab the spot gel and leave them alone.",
        ...DEFAULT_PINS.jawline_chin,
      },
      under_eye: {
        status: "clear",
        observation: "Nothing here to act on.",
        care_note: "Sleep and daily sunscreen are enough.",
        ...DEFAULT_PINS.under_eye,
      },
    },
    stop_doing: [
      {
        habit: "Scrubbing spots to clear them",
        why: "Friction inflames them and can leave marks.",
        instead: "Cleanse with your hands and dab the spot gel.",
      },
    ],
    clarifying_questions: [followUpQuestion(counted, SAMPLE_CONTEXT.goal)],
    see_professional: "",
    avoid_ingredients: [
      { ingredient: "Grainy face scrubs", why: "They rub spots open and redden cheeks." },
      { ingredient: "Drying alcohol toners", why: "They leave skin tight and easier to irritate." },
      { ingredient: "Heavy facial oils", why: "They can add to congestion through the T-zone." },
    ],
    clash_rules: [
      {
        combination: "Salicylic acid and a retinoid on one night",
        why: "Two strong actives together can sting and peel.",
        instead: "Keep them to different nights.",
      },
    ],
    lifestyle_factors: [
      { title: "Lukewarm water", action: "Wash with lukewarm water, not hot.", why: "Heat adds to cheek flush." },
      { title: "Fresh pillowcase", action: "Change it twice a week.", why: "Less oil and residue against your skin." },
      { title: "Hands off", action: "Try not to rest your chin in your hands.", why: "Pressure and touching can feed small spots." },
      { title: "Reapply SPF", action: "Top up every two hours outdoors.", why: "UV can darken marks and deepen redness." },
    ],
    roadmap: {
      days_1_7: {
        expect: "Comfortable skin while the two spots settle.",
        do_this: "Start the spot gel on its two scheduled nights.",
        watch_for: "Stinging or peeling means skip a night.",
      },
      weeks_2_4: {
        expect: "Fewer new spots and a calmer center.",
        do_this: "Keep the same steps. Change nothing else.",
        watch_for: "Purging stays where you usually break out. Irritation doesn’t.",
      },
      weeks_5_8: {
        expect: "A steadier baseline to compare against.",
        do_this: "Rescan in the same window light.",
        watch_for: "Any spot that stays sore for over two weeks.",
      },
    },
    progress_comparison: null,
  };
}
