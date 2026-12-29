/* ClearProtocol skin engine: deterministic formulation rules and on-device skin memory.
   Pure TypeScript with no dependencies, shared by the scan route and the browser.
   The rules work from ingredient names. They cannot see a commercial product's full formula. */

/* ------------------------------------------------------------------ types */

export const BUDGETS = ["Essential", "Clinical", "Prestige"] as const;
export type Budget = (typeof BUDGETS)[number];

export const FILTERS = [
  "Fragrance-Free",
  "Niacinamide-Free",
  "Benzoyl-Peroxide-Free",
  "Acid/Retinoid-Free",
  "Fungal-Acne Safe",
  "Pregnancy/Nursing Safe",
] as const;
export type Filter = (typeof FILTERS)[number];

export type Slot = "am" | "pm";
export type Tier = "clear" | "mostly_clear" | "mild" | "moderate" | "severe";

export type Step = {
  step_title: string;
  vehicle_type: string;
  active_ingredient: string;
  mechanism: string;
  application_protocol: string;
  example_products: string[];
  irritation_guardrail: string;
  usage: string;
};

export type CostRange = { low: number; high: number };
export type CostEstimate = { currency: "USD"; selected: Budget; tiers: Record<Budget, CostRange> };

export type EnrichedPlan = {
  am_routine: Step[];
  pm_routine: Step[];
  cautions: string[];
  compatibility_notes: string[];
  estimated_monthly_cost: CostEstimate;
  weekly_schedule: WeeklySchedule;
};

export type IngredientId =
  | "prescription_retinoid"
  | "hydroquinone"
  | "adapalene"
  | "retinal"
  | "retinol"
  | "bakuchiol"
  | "benzoyl_peroxide"
  | "salicylic_acid"
  | "glycolic_acid"
  | "lactic_acid"
  | "mandelic_acid"
  | "pha"
  | "azelaic_acid"
  | "tranexamic_acid"
  | "kojic_acid"
  | "alpha_arbutin"
  | "thd_ascorbate"
  | "vitamin_c_derivative"
  | "ascorbic_acid"
  | "niacinamide"
  | "ceramides"
  | "panthenol"
  | "centella"
  | "hypochlorous_acid"
  | "sulfur"
  | "caffeine"
  | "copper_peptides"
  | "peptides"
  | "mineral_spf"
  | "chemical_spf"
  | "unspecified_spf"
  | "hyaluronic_acid"
  | "glycerin"
  | "squalane"
  | "urea"
  | "zinc_pca"
  | "green_tea"
  | "colloidal_oatmeal"
  | "soothing_base";

export type Family = "retinoid" | "aha" | "bha" | "pha" | "bpo" | "sulfur" | "vitamin_c" | "uv" | "base";

export type Ingredient = {
  name: string;
  match: RegExp;
  families: readonly Family[];
  targets: readonly string[];
  window: "AM" | "PM" | "EITHER";
  ph: readonly [number, number] | null;
  pregnancySafe: boolean;
  fungalAcneSafe: boolean;
  irritation: 1 | 2 | 3 | 4 | 5;
  incompatible: readonly IngredientId[];
  blocked?: string;
};

/* -------------------------------------------------------------- knowledge */

const RETINOIDS: IngredientId[] = ["prescription_retinoid", "adapalene", "retinal", "retinol"];
const ACIDS: IngredientId[] = ["salicylic_acid", "glycolic_acid", "lactic_acid", "mandelic_acid"];
const otherAcids = (id: IngredientId) => ACIDS.filter((a) => a !== id);
const WITH_RETINOID: IngredientId[] = [...ACIDS, "pha", "benzoyl_peroxide", "ascorbic_acid", "sulfur"];

function entry(
  name: string,
  match: RegExp,
  facts: Partial<Omit<Ingredient, "name" | "match">> = {},
): Ingredient {
  return {
    name,
    match,
    families: [],
    targets: [],
    window: "EITHER",
    ph: null,
    pregnancySafe: true,
    fungalAcneSafe: true,
    irritation: 1,
    incompatible: [],
    ...facts,
  };
}

/* Entries are listed in matching order: specific names come before the general ones they contain.
   Pregnancy flags are deliberately conservative: limited data counts as not safe. */
export const INGREDIENT_DB: Record<IngredientId, Ingredient> = {
  prescription_retinoid: entry("Prescription retinoid", /tretinoin|tazarotene|trifarotene|isotretinoin|retin-a\b|prescription([- ]strength)? retinoid/i, {
    families: ["retinoid"],
    targets: ["acne", "photoaging"],
    window: "PM",
    pregnancySafe: false,
    irritation: 5,
    incompatible: WITH_RETINOID,
    blocked: "it needs a prescriber",
  }),
  hydroquinone: entry("Hydroquinone", /hydroquinone/i, {
    targets: ["dark spots"],
    pregnancySafe: false,
    irritation: 4,
    blocked: "it needs a prescriber",
  }),
  adapalene: entry("Adapalene", /adapalene|differin/i, {
    families: ["retinoid"],
    targets: ["acne", "congestion"],
    window: "PM",
    pregnancySafe: false,
    irritation: 4,
    incompatible: WITH_RETINOID,
  }),
  retinal: entry("Retinal", /\bretinal\b|retinaldehyde/i, {
    families: ["retinoid"],
    targets: ["fine lines", "texture", "acne"],
    window: "PM",
    ph: [5, 6],
    pregnancySafe: false,
    irritation: 4,
    incompatible: WITH_RETINOID,
  }),
  retinol: entry("Retinol", /\bretinol\b|\bretinyl\b|\bretinoids?\b|granactive|hydroxypinacolone/i, {
    families: ["retinoid"],
    targets: ["fine lines", "texture", "marks"],
    window: "PM",
    ph: [5, 6],
    pregnancySafe: false,
    irritation: 4,
    incompatible: WITH_RETINOID,
  }),
  bakuchiol: entry("Bakuchiol", /bakuchiol/i, { targets: ["fine lines"], pregnancySafe: false, irritation: 2 }),
  benzoyl_peroxide: entry("Benzoyl Peroxide", /benzoyl|\bbpo\b/i, {
    families: ["bpo"],
    targets: ["inflamed breakouts"],
    pregnancySafe: false,
    irritation: 4,
    incompatible: [...RETINOIDS, "ascorbic_acid"],
  }),
  salicylic_acid: entry("Salicylic Acid", /salicyl|\bbha\b|willow bark/i, {
    families: ["bha"],
    targets: ["congestion", "oil", "breakouts"],
    ph: [3, 4],
    pregnancySafe: false,
    irritation: 3,
    incompatible: [...RETINOIDS, ...otherAcids("salicylic_acid")],
  }),
  glycolic_acid: entry("Glycolic Acid", /glycolic|\baha\b|alpha[- ]hydroxy|exfoliating acid/i, {
    families: ["aha"],
    targets: ["texture", "dullness"],
    window: "PM",
    ph: [3, 4],
    irritation: 4,
    incompatible: [...RETINOIDS, ...otherAcids("glycolic_acid")],
  }),
  pha: entry("PHA", /gluconolactone|lactobionic|\bpha\b|polyhydroxy/i, {
    families: ["pha"],
    targets: ["gentle exfoliation"],
    ph: [3.5, 4.5],
    irritation: 2,
    incompatible: [...RETINOIDS],
  }),
  lactic_acid: entry("Lactic Acid", /lactic acid|ammonium lactate/i, {
    families: ["aha"],
    targets: ["texture", "dryness"],
    window: "PM",
    ph: [3.5, 4],
    irritation: 3,
    incompatible: [...RETINOIDS, ...otherAcids("lactic_acid")],
  }),
  mandelic_acid: entry("Mandelic Acid", /mandelic/i, {
    families: ["aha"],
    targets: ["texture", "marks"],
    window: "PM",
    ph: [3, 4],
    irritation: 2,
    incompatible: [...RETINOIDS, ...otherAcids("mandelic_acid")],
  }),
  azelaic_acid: entry("Azelaic Acid", /azelaic|azeloyl/i, {
    targets: ["redness", "marks", "breakouts"],
    ph: [4, 5],
    irritation: 2,
  }),
  tranexamic_acid: entry("Tranexamic Acid", /tranexamic|\btxa\b/i, {
    targets: ["dark spots", "uneven tone"],
    ph: [5, 7],
    pregnancySafe: false,
  }),
  kojic_acid: entry("Kojic Acid", /kojic/i, { targets: ["dark spots"], pregnancySafe: false, irritation: 2 }),
  alpha_arbutin: entry("Alpha Arbutin", /arbutin/i, { targets: ["dark spots"], ph: [3.5, 6.5], pregnancySafe: false }),
  thd_ascorbate: entry("THD Ascorbate", /tetrahexyldecyl|\bthd\b/i, {
    families: ["vitamin_c"],
    targets: ["dullness", "tone"],
    fungalAcneSafe: false,
  }),
  vitamin_c_derivative: entry(
    "Vitamin C derivative",
    /ascorbyl (glucoside|palmitate|phosphate)|(sodium|magnesium) ascorbyl phosphate|ethyl ascorbic( acid)?|vitamin c derivative/i,
    { families: ["vitamin_c"], targets: ["dullness", "tone"] },
  ),
  ascorbic_acid: entry("L-Ascorbic Acid", /ascorbic|\bl-?aa\b|vitamin c\b/i, {
    families: ["vitamin_c"],
    targets: ["dullness", "marks", "photoaging"],
    window: "AM",
    ph: [2.5, 3.5],
    irritation: 3,
    incompatible: [...RETINOIDS, "benzoyl_peroxide", "copper_peptides"],
  }),
  niacinamide: entry("Niacinamide", /niacinamide|nicotinamide/i, {
    targets: ["oil", "redness", "barrier"],
    ph: [5, 7],
  }),
  ceramides: entry("Ceramides", /ceramide/i, { families: ["base"], targets: ["barrier", "dryness"] }),
  panthenol: entry("Panthenol", /panthenol|vitamin b5/i, { targets: ["soothing", "barrier"] }),
  centella: entry("Centella Asiatica", /centella|\bcica\b|madecassoside|asiaticoside/i, {
    targets: ["soothing", "redness"],
  }),
  hypochlorous_acid: entry("Hypochlorous Acid", /hypochlorous/i, { targets: ["breakouts", "soothing"], ph: [4, 6] }),
  sulfur: entry("Sulfur", /sulfur|sulphur/i, {
    families: ["sulfur"],
    targets: ["breakouts", "oil"],
    pregnancySafe: false,
    irritation: 3,
    incompatible: [...RETINOIDS],
  }),
  caffeine: entry("Caffeine", /caffeine/i, { targets: ["puffiness"], window: "AM" }),
  copper_peptides: entry("Copper Peptides", /copper[- ]?(tri|oligo)?[- ]?peptides?|ghk[- ]?cu/i, {
    targets: ["firmness", "barrier"],
    ph: [5, 7],
    pregnancySafe: false,
    irritation: 2,
    incompatible: ["ascorbic_acid"],
  }),
  peptides: entry("Peptides", /peptide/i, { targets: ["firmness", "barrier"], ph: [5, 7] }),
  mineral_spf: entry("Mineral SPF", /zinc oxide|titanium dioxide|mineral (spf|sunscreen)/i, {
    families: ["uv"],
    targets: ["UV protection"],
    window: "AM",
  }),
  chemical_spf: entry(
    "Chemical SPF",
    /avobenzone|octinoxate|octisalate|octocrylene|oxybenzone|homosalate|tinosorb|uvinul|ensulizole|chemical (spf|sunscreen|filter)/i,
    { families: ["uv"], targets: ["UV protection"], window: "AM", pregnancySafe: false, irritation: 2 },
  ),
  unspecified_spf: entry("Sunscreen", /\bspf\b|spf ?\d|sunscreen|broad[- ]spectrum/i, {
    families: ["uv"],
    targets: ["UV protection"],
    window: "AM",
    pregnancySafe: false,
  }),
  hyaluronic_acid: entry("Hyaluronic Acid", /hyaluron/i, { families: ["base"], targets: ["hydration"] }),
  glycerin: entry("Glycerin", /glycerin|glycerol/i, { families: ["base"], targets: ["hydration"] }),
  squalane: entry("Squalane", /squalane/i, { families: ["base"], targets: ["dryness"] }),
  urea: entry("Urea", /\burea\b/i, { targets: ["dryness", "texture"], irritation: 2 }),
  zinc_pca: entry("Zinc PCA", /zinc pca/i, { targets: ["oil"] }),
  green_tea: entry("Green Tea", /green tea|egcg|camellia sinensis/i, { targets: ["soothing"] }),
  colloidal_oatmeal: entry("Colloidal Oatmeal", /colloidal oat|oatmeal/i, {
    families: ["base"],
    targets: ["soothing"],
  }),
  soothing_base: entry(
    "Gentle base",
    /gentle base|surfactant|amino[- ]acid|allantoin|bisabolol|aloe|tocopherol|vitamin e\b|beta[- ]glucan|cholesterol|sodium pca|trehalose|micellar|glucoside/i,
    { families: ["base"], targets: ["comfort"] },
  ),
};

const MATCH_ORDER = Object.keys(INGREDIENT_DB) as IngredientId[];
export const isIngredientId = (value: unknown): value is IngredientId =>
  typeof value === "string" && MATCH_ORDER.includes(value as IngredientId);

/* "Fragrance-free" and "without retinol" must not count as containing the thing. */
const NEGATED =
  /\b(fragrance|oil|alcohol|niacinamide|benzoyl[- ]peroxide|retinoid|retinol|acid|oxybenzone|essential oil|sulfate)s?[- ]free\b|\b(free of|free from|without|no added|no)\s+(added\s+)?(fragrance|parfum|perfume|essential oils?|niacinamide|benzoyl peroxide|retinoids?|retinol|oxybenzone)\b|\bnon[- ]comedogenic\b/gi;

export function identify(text: string): IngredientId[] {
  let rest = ` ${text.replace(NEGATED, " ")} `;
  const found: IngredientId[] = [];
  for (const id of MATCH_ORDER) {
    const { match } = INGREDIENT_DB[id];
    if (match.test(rest)) {
      found.push(id);
      rest = rest.replace(new RegExp(match.source, "gi"), " ");
    }
  }
  /* "Vitamin C serum" holding a named derivative is that derivative, not L-ascorbic acid. */
  const derivative = found.includes("thd_ascorbate") || found.includes("vitamin_c_derivative");
  const pureVitaminC = /\bl-?ascorbic\b|(?<!ethyl )\bascorbic acid\b/i.test(text);
  const specificSpf = found.includes("mineral_spf") || found.includes("chemical_spf");
  return found.filter(
    (id) => !(id === "ascorbic_acid" && derivative && !pureVitaminC) && !(id === "unspecified_spf" && specificSpf),
  );
}

/* ------------------------------------------------------------ step facts */

export type Category =
  | "cleanser"
  | "toner"
  | "serum"
  | "treatment"
  | "eye"
  | "moisturizer"
  | "oil"
  | "sunscreen";

const LAYER: Record<Category, number> = {
  cleanser: 0,
  toner: 1,
  serum: 2,
  treatment: 3,
  eye: 4,
  moisturizer: 5,
  oil: 6,
  sunscreen: 7,
};

const describe = (s: Step) => `${s.step_title} | ${s.vehicle_type} | ${s.active_ingredient}`;
const idsOf = (s: Step) => identify(describe(s));
const has = (ids: IngredientId[], family: Family) => ids.some((id) => INGREDIENT_DB[id].families.includes(family));

export function categorize(step: Step): Category {
  const name = `${step.step_title} ${step.vehicle_type}`.toLowerCase();
  if (/spf|sunscreen|sun protect|\buv\b/.test(name) || has(idsOf(step), "uv")) return "sunscreen";
  if (/cleans|wash|micellar/.test(name)) return "cleanser";
  if (/\beye\b/.test(name)) return "eye";
  if (/toner|essence|mist|\bpads?\b/.test(name)) return "toner";
  if (/serum|ampoule|booster/.test(name)) return "serum";
  if (/treat|spot|retin|exfol|peel|resurfac/.test(name)) return "treatment";
  if (/moistur|cream|lotion|balm|barrier|hydrat/.test(name)) return "moisturizer";
  if (/\boil\b(?![- ]?(free|control))/.test(name)) return "oil";
  return "treatment";
}

const irritationOf = (ids: IngredientId[]) => ids.reduce((max, id) => Math.max(max, INGREDIENT_DB[id].irritation), 1);
const clashing = (a: IngredientId[], b: IngredientId[]) =>
  a.some((x) => b.some((y) => INGREDIENT_DB[x].incompatible.includes(y) || INGREDIENT_DB[y].incompatible.includes(x)));
const exfoliates = (ids: IngredientId[]) => has(ids, "aha") || has(ids, "bha") || has(ids, "pha");

/* A step may not carry a clash inside itself either, such as a retinol and glycolic blend. */
const selfClash = (ids: IngredientId[]) => ids.some((x) => clashing([x], ids.filter((y) => y !== x && !ACIDS.includes(y))));

/* --------------------------------------------------------------- filters */

const FILTER_TEXT: Record<Filter, RegExp | null> = {
  "Fragrance-Free": /fragrance|parfum|perfume|essential oil|lavender|tea tree|peppermint oil|citrus oil/i,
  "Niacinamide-Free": null,
  "Benzoyl-Peroxide-Free": null,
  "Acid/Retinoid-Free": null,
  "Fungal-Acne Safe":
    /(olive|coconut|argan|jojoba|marula|rosehip|sunflower|almond|avocado|facial|face|cleansing)( seed| kernel)? oil|shea butter|polysorbate|ferment/i,
  "Pregnancy/Nursing Safe": /essential oil/i,
};

function breaks(filter: Filter, ids: IngredientId[], text: string): boolean {
  if (FILTER_TEXT[filter]?.test(text.replace(NEGATED, " "))) return true;
  switch (filter) {
    case "Niacinamide-Free":
      return ids.includes("niacinamide");
    case "Benzoyl-Peroxide-Free":
      return has(ids, "bpo");
    case "Acid/Retinoid-Free":
      return has(ids, "retinoid") || exfoliates(ids) || ids.includes("azelaic_acid");
    case "Fungal-Acne Safe":
      return ids.some((id) => !INGREDIENT_DB[id].fungalAcneSafe);
    case "Pregnancy/Nursing Safe":
      return ids.some((id) => !INGREDIENT_DB[id].pregnancySafe);
    default:
      return false;
  }
}

/* Under the pregnancy filter an active we cannot identify is treated as unsafe. */
export function violatedFilters(step: Step, filters: readonly Filter[]): Filter[] {
  const text = describe(step);
  const ids = identify(text);
  return filters.filter(
    (f) => breaks(f, ids, text) || (f === "Pregnancy/Nursing Safe" && !identify(step.active_ingredient).length),
  );
}

/* ---------------------------------------------------------------- memory */

export type Irritant = { key: string; id: IngredientId | null; label: string; at: string };
export type IrritantRef = Pick<Irritant, "key" | "id">;

const normalized = (text: string) => text.toLowerCase().replace(/[^a-z0-9 +%-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

export function isFlagged(step: Step, flagged: readonly IrritantRef[]): boolean {
  if (!flagged.length) return false;
  const ids = idsOf(step);
  const active = normalized(step.active_ingredient);
  return flagged.some((f) => (f.id ? ids.includes(f.id) : f.key === active));
}

/* What the step actually applies. Falls back to the title when the active text names nothing we know. */
const activesOf = (step: Step) => {
  const listed = identify(step.active_ingredient);
  return listed.length ? listed : idsOf(step);
};

/* The irritant we record for a step: its strongest non-base ingredient, else the exact active text. */
export function irritantFor(step: Step, at: string): Irritant {
  const strongest = activesOf(step)
    .filter((id) => !INGREDIENT_DB[id].families.includes("base"))
    .sort((a, b) => INGREDIENT_DB[b].irritation - INGREDIENT_DB[a].irritation)[0];
  return strongest
    ? { key: strongest, id: strongest, label: INGREDIENT_DB[strongest].name, at }
    : { key: normalized(step.active_ingredient), id: null, label: step.active_ingredient.slice(0, 60), at };
}

/* ----------------------------------------------------------- substitutes */

function make(
  step_title: string,
  vehicle_type: string,
  active_ingredient: string,
  usage: string,
  mechanism: string,
  application_protocol: string,
  irritation_guardrail: string,
): Step {
  return {
    step_title,
    vehicle_type,
    active_ingredient,
    usage,
    mechanism,
    application_protocol,
    irritation_guardrail,
    example_products: [],
  };
}

export const SUBSTITUTES = {
  gentleCleanser: make(
    "Gentle Cleanse",
    "Cream or Gel Cleanser",
    "Glycerin",
    "Massage onto damp skin, then rinse",
    "Lifts oil, sunscreen and debris without exfoliating.",
    "Use a small amount on damp skin for 30 to 60 seconds. Rinse with lukewarm water and pat dry.",
    "Skin should feel comfortable, not tight or squeaky.",
  ),
  ceramideCleanser: make(
    "Barrier Cleanse",
    "Lotion Cleanser",
    "Ceramides",
    "Smooth on, then rinse gently",
    "Cleans while leaving more of the skin barrier in place.",
    "Massage a small amount onto damp skin, then rinse with lukewarm water or wipe with a soft cloth.",
    "Stop if it leaves a film that clogs or stings.",
  ),
  mineralSunscreen: make(
    "Mineral Sunscreen",
    "Lotion",
    "Zinc Oxide, SPF 30+",
    "Two finger-lengths, last step every morning",
    "Mineral filters reduce the UV that reaches skin.",
    "Apply two finger-lengths to face and neck as the final morning step. Reapply every two hours outdoors.",
    "A slight white cast is normal. Stop if it stings or rashes.",
  ),
  chemicalSunscreen: make(
    "Lightweight Sunscreen",
    "Fluid",
    "Chemical filters such as avobenzone, SPF 30+",
    "Two finger-lengths, last step every morning",
    "Organic UV filters absorb UV before it damages skin.",
    "Apply two finger-lengths to face and neck as the final morning step. Reapply every two hours outdoors.",
    "Stop if it stings, especially around the eyes.",
  ),
  peptideSerum: make(
    "Peptide Serum",
    "Water Serum",
    "Peptides",
    "A few drops on clean skin",
    "Supports the look of firmness and the skin barrier.",
    "Press a few drops into clean skin, then moisturize.",
    "Usually very well tolerated. Stop if a rash appears.",
  ),
  panthenolSerum: make(
    "Soothing Serum",
    "Water Serum",
    "Panthenol",
    "A few drops on clean skin",
    "Holds water and calms the feel of irritated skin.",
    "Press a few drops into clean, slightly damp skin, then moisturize.",
    "Usually very well tolerated. Stop if it stings.",
  ),
  centellaSerum: make(
    "Calming Serum",
    "Water Serum",
    "Centella Asiatica",
    "A thin layer on clean skin",
    "Helps settle the look of redness.",
    "Apply a thin layer to clean skin, then moisturize.",
    "Stop if redness or itching increases.",
  ),
  niacinamideSerum: make(
    "Balance Serum",
    "Water Serum",
    "Niacinamide 4–5%",
    "A few drops on clean skin",
    "Supports the barrier and helps with oil and uneven tone.",
    "Apply a few drops to clean skin, then moisturize.",
    "Mild flushing means use it less often.",
  ),
  phaExfoliant: make(
    "Gentle Resurfacing",
    "Toner",
    "Gluconolactone (PHA)",
    "Swipe on, then moisturize",
    "A larger-molecule acid that exfoliates more gradually.",
    "Swipe over dry skin on the scheduled evenings, then moisturize.",
    "Stop if skin burns or peels.",
  ),
  azelaicCream: make(
    "Clarifying Treatment",
    "Gel Cream",
    "Azelaic Acid 10%",
    "A thin layer on dry skin",
    "Helps with redness, marks and breakouts.",
    "Apply a thin layer to dry skin and build up slowly.",
    "Mild itching early on is common. Stop if it burns.",
  ),
  hypochlorousMist: make(
    "Purifying Mist",
    "Mist",
    "Hypochlorous Acid",
    "Mist on clean skin, let it dry",
    "A gentle antimicrobial that helps keep breakouts in check.",
    "Mist onto clean skin and let it dry fully before the next step.",
    "Usually very gentle. Stop if it stings.",
  ),
  thdSerum: make(
    "Gentle Brightening",
    "Oil Serum",
    "THD Ascorbate",
    "A few drops every morning",
    "An oil-soluble vitamin C form that is usually milder.",
    "Apply a few drops to dry skin in the morning, before sunscreen.",
    "Stop if it stings or clogs.",
  ),
  ceramideCream: make(
    "Barrier Moisturizer",
    "Cream",
    "Ceramides",
    "Seal everything in",
    "Replenishes lipids that hold water in the skin.",
    "Smooth over face and neck as the last step before sunscreen.",
    "If it feels heavy, use a thinner layer.",
  ),
  squalaneMoisturizer: make(
    "Light Moisturizer",
    "Lotion",
    "Squalane",
    "A thin layer to finish",
    "Softens skin and slows water loss.",
    "Smooth a thin layer over face and neck.",
    "Stop if new bumps appear.",
  ),
  hydratingToner: make(
    "Hydrating Toner",
    "Toner",
    "Glycerin and Hyaluronic Acid",
    "Pat onto clean skin",
    "Draws water into the outer layer of skin.",
    "Pat a little onto clean, damp skin, then continue.",
    "Stop if it stings.",
  ),
} satisfies Record<string, Step>;

const S = SUBSTITUTES;

function candidates(step: Step): Step[] {
  const category = categorize(step);
  const ids = idsOf(step);
  if (category === "sunscreen") return [S.mineralSunscreen, S.chemicalSunscreen];
  if (category === "cleanser") return [S.gentleCleanser, S.ceramideCleanser];
  if (category === "moisturizer") return [S.ceramideCream, S.squalaneMoisturizer];
  if (category === "eye") return [S.peptideSerum, S.ceramideCream];
  if (has(ids, "retinoid")) return [S.peptideSerum, S.panthenolSerum, S.centellaSerum];
  if (has(ids, "bpo")) return [S.hypochlorousMist, S.azelaicCream, S.centellaSerum];
  if (exfoliates(ids) && !ids.includes("pha")) return [S.phaExfoliant, S.panthenolSerum, S.centellaSerum];
  if (ids.includes("ascorbic_acid")) return [S.thdSerum, S.niacinamideSerum, S.panthenolSerum];
  if (ids.includes("azelaic_acid")) return [S.niacinamideSerum, S.centellaSerum, S.panthenolSerum];
  if (category === "toner") return [S.hydratingToner, S.centellaSerum];
  return [S.panthenolSerum, S.centellaSerum, S.ceramideCream];
}

export type Rules = {
  filters: readonly Filter[];
  flagged?: readonly IrritantRef[];
  gentle?: boolean;
  tier?: Tier;
  gentleFirst?: boolean;
};

/* Softened plans leave strong actives out: clear skin needs none, a stressed barrier can't take
   exfoliants or retinoids, and a possible minor gets no retinoid. */
function tooStrong(ids: IngredientId[], rules: Rules): boolean {
  if (rules.gentleFirst && has(ids, "retinoid")) return true;
  if (rules.tier === "clear") {
    return has(ids, "retinoid") || exfoliates(ids) || has(ids, "bpo") || has(ids, "sulfur") || ids.includes("azelaic_acid");
  }
  if (rules.tier === "severe") return has(ids, "retinoid") || exfoliates(ids) || ids.includes("ascorbic_acid");
  return Boolean(rules.gentle) && has(ids, "retinoid");
}

/* Grains, brushes and abrasive tools. They are left out of every routine. */
const SCRUB =
  /\b(scrubs?|scrubbing|walnut|apricot (kernel|shell|seed)s?|pumice|micro-?beads?|exfoliating (beads?|brush|grains?|powder|cloth|mitt|gloves?)|cleansing brush|konjac|loofah|dermaplan\w*|microdermabrasion)\b/i;
const NO_SCRUB = /\b(non|no|without)[- ](scrub\w*|micro-?beads?)\b|\bscrub[- ]free\b/gi;
export const isScrub = (text: string) => SCRUB.test(text.replace(NO_SCRUB, " "));
const scrubs = (step: Step) => isScrub(describe(step));

const allowed = (step: Step, rules: Rules) =>
  !scrubs(step) &&
  !violatedFilters(step, rules.filters).length &&
  !isFlagged(step, rules.flagged ?? []) &&
  !tooStrong(idsOf(step), rules) &&
  !idsOf(step).some((id) => INGREDIENT_DB[id].blocked) &&
  !selfClash(idsOf(step)) &&
  !(categorize(step) === "sunscreen" && idsOf(step).some((id) => INGREDIENT_DB[id].window === "PM"));

/* A gentler stand-in that is safe beside the rest of the routine, or null when there is none. */
export function gentlerSubstitute(step: Step, others: readonly Step[], rules: Rules): Step | null {
  const current = idsOf(step);
  const sunscreen = categorize(step) === "sunscreen";
  const ceiling = irritationOf(current);
  const taken = others.map((o) => normalized(o.active_ingredient));
  const found = candidates(step).find((candidate) => {
    const ids = idsOf(candidate);
    if (normalized(candidate.active_ingredient) === normalized(step.active_ingredient)) return false;
    if (ids.some((id) => current.includes(id) && !INGREDIENT_DB[id].families.includes("base"))) return false;
    if (!sunscreen && irritationOf(ids) > ceiling) return false;
    if (taken.includes(normalized(candidate.active_ingredient))) return false;
    if (others.some((o) => clashing(ids, idsOf(o)))) return false;
    return allowed(candidate, rules);
  });
  return found ? { ...found } : null;
}

/* ------------------------------------------------------------------ cost */

/* Rough US ranges for one month of use of one product. Planning estimates, not live prices. */
const MONTHLY: Record<Category, Record<Budget, readonly [number, number]>> = {
  cleanser: { Essential: [3, 7], Clinical: [8, 14], Prestige: [15, 28] },
  toner: { Essential: [3, 7], Clinical: [8, 15], Prestige: [15, 30] },
  serum: { Essential: [4, 10], Clinical: [18, 35], Prestige: [35, 70] },
  treatment: { Essential: [4, 10], Clinical: [15, 30], Prestige: [35, 65] },
  eye: { Essential: [4, 9], Clinical: [12, 25], Prestige: [25, 50] },
  moisturizer: { Essential: [4, 9], Clinical: [12, 25], Prestige: [28, 55] },
  oil: { Essential: [4, 9], Clinical: [12, 22], Prestige: [25, 45] },
  sunscreen: { Essential: [6, 12], Clinical: [15, 28], Prestige: [22, 40] },
};

export function estimateMonthlyCost(am: readonly Step[], pm: readonly Step[], selected: Budget): CostEstimate {
  const products = new Map<string, Category>();
  for (const step of [...am, ...pm]) {
    const category = categorize(step);
    const ids = idsOf(step);
    products.set(`${category}:${ids.length ? [...ids].sort().join("+") : normalized(step.active_ingredient)}`, category);
  }
  const total = (budget: Budget): CostRange => {
    let low = 0;
    let high = 0;
    for (const category of products.values()) {
      low += MONTHLY[category][budget][0];
      high += MONTHLY[category][budget][1];
    }
    return { low, high };
  };
  return {
    currency: "USD",
    selected,
    tiers: { Essential: total("Essential"), Clinical: total("Clinical"), Prestige: total("Prestige") },
  };
}

/* -------------------------------------------------------- weekly cadence */

/* Days run Monday = 0 to Sunday = 6. */
export type Cadence = {
  days: number[];
  label: string;
  /* The strong active that sets the pace, or null for an everyday step. */
  active: string | null;
  /* What to do on the other days: skip the step, or use a plain version of it. */
  offDay: "rest" | "plain" | null;
};
export type WeeklySchedule = { am: Cadence[]; pm: Cadence[] };
export type Ramp = { skinFeel?: string; routine?: string; tolerated?: readonly IngredientId[]; tier?: Tier };

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/* Separate day sets, so two strong actives start on different days. */
const PATTERNS: Record<1 | 2 | 3, number[][]> = {
  1: [[0, 3], [1, 4], [2, 5]],
  2: [[0, 2, 4], [1, 3, 5], [2, 4, 6]],
  3: [[0, 2, 4, 6], [1, 3, 5], [0, 2, 4]],
};

/* Retinoids, exfoliating acids and benzoyl peroxide always ramp. Beginners and sensitive skin
   also ease into the milder actives that commonly sting. */
function paced(ids: IngredientId[], careful: boolean): IngredientId | undefined {
  const always = ids.find((id) => INGREDIENT_DB[id].families.some((f) => ["retinoid", "aha", "bha", "pha", "bpo"].includes(f)));
  if (always) return always;
  return careful ? ids.find((id) => id === "azelaic_acid" || id === "ascorbic_acid" || id === "sulfur") : undefined;
}

const dayList = (days: number[]) => {
  const names = days.map((d) => DAY_NAMES[d]);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}` : names[0];
};

export function buildWeeklySchedule(
  am: readonly Step[],
  pm: readonly Step[],
  ramp: Ramp = {},
  previous?: { am: readonly Step[]; pm: readonly Step[]; schedule: WeeklySchedule },
): WeeklySchedule {
  const sensitive = ramp.skinFeel === "Sensitive";
  /* Active or inflamed skin starts slowly, whatever the routine was before. */
  const careful = sensitive || ramp.routine !== "Heavy" || ramp.tier === "moderate" || ramp.tier === "severe";
  const tolerated = new Set(ramp.tolerated ?? []);
  const assigned = new Map<IngredientId, number[]>();

  /* An active already on set days keeps them, so swapping one step never reshuffles the others. */
  if (previous) {
    const staying = new Set([...pm, ...am].map((step) => paced(idsOf(step), careful)));
    for (const slot of ["pm", "am"] as const) {
      previous[slot].forEach((step, i) => {
        const id = paced(idsOf(step), careful);
        const before = previous.schedule[slot][i];
        if (id && staying.has(id) && before?.active && !assigned.has(id)) assigned.set(id, before.days);
      });
    }
  }

  /* Evening actives are placed first, so a retinoid gets the first pattern. */
  for (const step of [...pm, ...am]) {
    const id = paced(idsOf(step), careful);
    if (!id || assigned.has(id)) continue;
    const start = careful ? 1 : 2;
    const level = (tolerated.has(id) && !sensitive ? start + 1 : start) as 1 | 2 | 3;
    const options = PATTERNS[level];
    const taken = new Set([...assigned.values()].map(String));
    const free = options.findIndex((_, n) => !taken.has(String(options[(assigned.size + n) % options.length])));
    assigned.set(id, options[(assigned.size + Math.max(0, free)) % options.length]);
  }

  const cadence = (step: Step, slot: Slot): Cadence => {
    const id = paced(idsOf(step), careful);
    const days = id ? assigned.get(id) : undefined;
    if (!id || !days) return { days: [...EVERY_DAY], label: "Daily", active: null, offDay: null };
    const category = categorize(step);
    return {
      days: [...days],
      label: `${dayList(days)} ${slot === "am" ? "mornings" : "nights"}`,
      active: id === "ascorbic_acid" ? "Vitamin C" : INGREDIENT_DB[id].name,
      offDay: category === "cleanser" || category === "moisturizer" || category === "sunscreen" ? "plain" : "rest",
    };
  };

  return { am: am.map((s) => cadence(s, "am")), pm: pm.map((s) => cadence(s, "pm")) };
}

/* A saved schedule is used only when it still lines up with the routine beside it. */
export function isSchedule(value: unknown, am: number, pm: number): value is WeeklySchedule {
  const s = value as WeeklySchedule | undefined;
  const sound = (list: unknown, length: number) =>
    Array.isArray(list) &&
    list.length === length &&
    list.every((c: Cadence) => Array.isArray(c?.days) && typeof c.label === "string");
  return Boolean(s) && sound(s!.am, am) && sound(s!.pm, pm);
}

/* ------------------------------------------------------------- validator */

const WHEN: Record<Slot, string> = { am: "morning", pm: "evening" };

export const PROTOCOLS: Record<Tier, { name: string; note: string }> = {
  clear: { name: "Maintenance & UV-Defense", note: "Light care to keep things as they are. Nothing harsh." },
  mostly_clear: { name: "Everyday Balance", note: "Gentle upkeep, with at most one stronger step." },
  mild: { name: "Targeted Care", note: "A few focused steps, introduced one at a time." },
  moderate: { name: "Gradual Clear-Up", note: "Stronger steps start slowly and build up." },
  severe: { name: "Barrier-First + Gentle Targeted Care", note: "Calm comes first. No scrubs, exfoliating acids or retinoids for now." },
};

/* Extras that are welcome on a stressed barrier. Anything else waits. */
const CALMING: readonly IngredientId[] = [
  "panthenol",
  "centella",
  "niacinamide",
  "ceramides",
  "hyaluronic_acid",
  "glycerin",
  "squalane",
  "colloidal_oatmeal",
  "green_tea",
  "zinc_pca",
  "soothing_base",
];

/* Benzoyl peroxide above 2.5% stings more, so a stressed barrier gets 2.5%. */
const BPO_CAP = 2.5;
const BPO_NOTE = "Set benzoyl peroxide at 2.5% to go easier on your skin.";
const PERCENT = String.raw`(\d+(?:\.\d+)?(?:\s*(?:-|–|to)\s*\d+(?:\.\d+)?)?)\s*%`;
const BPO_NAME = String.raw`(?:benzoyl[- ]peroxide|\bbpo\b)`;
const BPO_THEN_PERCENT = new RegExp(`(${BPO_NAME}[^%\\d+,.]{0,14})${PERCENT}`, "gi");
const PERCENT_THEN_BPO = new RegExp(`${PERCENT}(\\s*${BPO_NAME})`, "gi");
const overCap = (amounts: readonly string[] | null) =>
  Boolean(amounts?.some((a) => (a.match(/\d+(?:\.\d+)?/g) ?? []).some((n) => Number(n) > BPO_CAP)));
const capBpo = (text: string) =>
  text
    .replace(BPO_THEN_PERCENT, (all, name: string, amount: string) => (overCap([amount]) ? `${name}${BPO_CAP}%` : all))
    .replace(PERCENT_THEN_BPO, (all, amount: string, name: string) => (overCap([amount]) ? `${BPO_CAP}%${name}` : all));

/* The same step held to 2.5%, or the step itself when it already says so. */
function milderBpo(step: Step): Step {
  if (!has(idsOf(step), "bpo")) return step;
  const stated = new RegExp(`${BPO_THEN_PERCENT.source}|${PERCENT_THEN_BPO.source}`, "i");
  const active = capBpo(step.active_ingredient);
  const next = {
    ...step,
    step_title: capBpo(step.step_title),
    vehicle_type: capBpo(step.vehicle_type),
    active_ingredient: stated.test(active)
      ? active
      : active.replace(new RegExp(BPO_NAME, "i"), (name) => `${name} ${BPO_CAP}%`),
    mechanism: capBpo(step.mechanism),
    application_protocol: capBpo(step.application_protocol),
    usage: capBpo(step.usage),
  };
  return (Object.keys(next) as (keyof Step)[]).some((key) => next[key] !== step[key]) ? next : step;
}

/* How many different strong actives a routine starts with. */
const ACTIVE_LIMIT: Record<Tier, number> = { clear: 0, mostly_clear: 1, mild: 2, moderate: 2, severe: 1 };

const isStrong = (id: IngredientId) =>
  INGREDIENT_DB[id].families.some((f) => ["retinoid", "aha", "bha", "pha", "bpo"].includes(f));

/* The leave-on step doing the targeted work, or undefined. Azelaic acid and sulfur count when the barrier is stressed. */
function targetOf(step: Step, tier: Tier): IngredientId | undefined {
  const category = categorize(step);
  if (category === "cleanser" || category === "sunscreen") return undefined;
  return idsOf(step).find(
    (id) => isStrong(id) || (tier === "severe" && (id === "azelaic_acid" || id === "sulfur" || id === "hypochlorous_acid")),
  );
}

function priority(step: Step): number {
  const ids = idsOf(step);
  if (categorize(step) === "sunscreen") return 9;
  if (has(ids, "retinoid")) return 8;
  if (has(ids, "bpo")) return 7;
  if (has(ids, "vitamin_c")) return 6;
  if (categorize(step) !== "cleanser") return 5;
  return 1;
}

/* Why a step cannot sit beside the steps already kept, if it cannot. */
function blockerFor(step: Step, kept: readonly Step[]): Step | undefined {
  const ids = idsOf(step);
  const leaveOnAcid = exfoliates(ids) && categorize(step) !== "cleanser";
  return kept.find(
    (k) => clashing(ids, idsOf(k)) || (leaveOnAcid && categorize(k) !== "cleanser" && exfoliates(idsOf(k))),
  );
}

const label = (step: Step) => {
  const id = idsOf(step).find((i) => !INGREDIENT_DB[i].families.includes("base"));
  return id && !INGREDIENT_DB[id].families.includes("uv") ? INGREDIENT_DB[id].name : step.step_title;
};

export function validateAndEnrichProtocol(
  plan: { am_routine: readonly Step[]; pm_routine: readonly Step[]; cautions?: readonly string[] },
  options: Rules & { budget: Budget; ramp?: Ramp; goal?: string },
): EnrichedPlan {
  const { filters, budget } = options;
  const rules: Rules = { filters, flagged: options.flagged ?? [], gentle: options.gentle, tier: options.tier };
  /* Mostly clear skin gets one stronger step. Unless lines are the goal, a gentler one than a retinoid
     takes it when the draft offers both. */
  rules.gentleFirst =
    options.tier === "mostly_clear" &&
    options.goal !== "Fine Lines & Aging" &&
    [...plan.am_routine, ...plan.pm_routine].some(
      (step) => !has(idsOf(step), "retinoid") && targetOf(step, "mostly_clear") !== undefined && allowed(step, rules),
    );
  const notes: string[] = [];
  const slots: Record<Slot, Step[]> = { am: [], pm: [] };

  /* 1. Ingredient rules: prescription-only, filters, flagged irritants and softening. */
  for (const slot of ["am", "pm"] as const) {
    for (const drafted of slot === "am" ? plan.am_routine : plan.pm_routine) {
      const step = rules.tier === "severe" || rules.tier === "mostly_clear" ? milderBpo(drafted) : drafted;
      if (step !== drafted && !notes.includes(BPO_NOTE)) notes.push(BPO_NOTE);
      if (allowed(step, rules)) {
        slots[slot].push({ ...step });
        continue;
      }
      const ids = idsOf(step);
      const rx = ids.find((id) => INGREDIENT_DB[id].blocked);
      const broken = violatedFilters(step, filters);
      const scrub = scrubs(step);
      const reason = rx
        ? `because ${INGREDIENT_DB[rx].blocked}`
        : scrub
          ? "because rubbing irritates skin and can inflame breakouts"
          : broken.length
          ? `for ${broken.join(" and ")}`
          : isFlagged(step, rules.flagged ?? [])
            ? "because you marked it too harsh"
            : tooStrong(ids, rules)
              ? rules.tier === "severe"
                ? "to keep your skin barrier calm"
                : "to keep this routine gentle"
              : "because its actives shouldn’t be combined";
      const category = categorize(step);
      const essential = category === "sunscreen" || category === "cleanser" || category === "moisturizer";
      const swap = essential || !(scrub || tooStrong(ids, rules)) ? gentlerSubstitute(step, slots[slot], rules) : null;
      if (swap) slots[slot].push(swap);
      notes.push(
        swap
          ? `Swapped ${label(step)} for ${swap.active_ingredient} in the ${WHEN[slot]} ${reason}.`
          : `Left ${label(step)} out of the ${WHEN[slot]} ${reason}.`,
      );
    }
  }

  /* 2. Timing: sunscreen belongs to the morning, evening-only actives to the evening. */
  slots.pm = slots.pm.filter((s) => categorize(s) !== "sunscreen");
  const early = slots.am.filter(
    (s) => categorize(s) !== "cleanser" && idsOf(s).some((id) => INGREDIENT_DB[id].window === "PM"),
  );
  slots.am = slots.am.filter((s) => !early.includes(s));
  for (const step of early) {
    const ids = idsOf(step);
    const duplicate = slots.pm.some((p) => idsOf(p).some((id) => ids.includes(id) && !INGREDIENT_DB[id].families.includes("base")));
    if (!duplicate && !blockerFor(step, slots.pm)) {
      slots.pm.push({ ...step, usage: "Evenings only", application_protocol: `Use in the evening. ${step.application_protocol}` });
      notes.push(`Moved ${label(step)} to the evening.`);
    } else {
      notes.push(`Left ${label(step)} out of the morning because it is an evening ingredient.`);
    }
  }

  /* 3. Clashes within one window. The higher-priority step stays; the other moves, softens or goes. */
  for (const slot of ["am", "pm"] as const) {
    const other: Slot = slot === "am" ? "pm" : "am";
    const ranked = slots[slot].map((step, i) => ({ step, i })).sort((a, b) => priority(b.step) - priority(a.step) || a.i - b.i);
    const kept: { step: Step; i: number }[] = [];
    for (const item of ranked) {
      const blocker = blockerFor(item.step, kept.map((k) => k.step));
      if (!blocker) {
        kept.push(item);
        continue;
      }
      const ids = idsOf(item.step);
      const category = categorize(item.step);
      const movable =
        category !== "cleanser" &&
        ids.every((id) => INGREDIENT_DB[id].window === "EITHER" || INGREDIENT_DB[id].window === other.toUpperCase()) &&
        !blockerFor(item.step, slots[other]) &&
        !slots[other].some((s) => irritationOf(idsOf(s)) >= 3 && categorize(s) !== "cleanser");
      if (movable) {
        slots[other].push({ ...item.step, usage: `${slot === "am" ? "Evenings" : "Mornings"} only` });
        notes.push(`Moved ${label(item.step)} to the ${WHEN[other]} so it doesn’t share a routine with ${label(blocker)}.`);
        continue;
      }
      const swap = category === "cleanser" ? gentlerSubstitute(item.step, kept.map((k) => k.step), rules) : null;
      if (swap) kept.push({ step: swap, i: item.i });
      notes.push(
        swap
          ? `Swapped the ${label(item.step)} cleanser for a gentle one so it doesn’t share the ${WHEN[slot]} with ${label(blocker)}.`
          : `Left ${label(item.step)} out of the ${WHEN[slot]} so it doesn’t share it with ${label(blocker)}.`,
      );
    }
    slots[slot] = kept.sort((a, b) => a.i - b.i).map((k) => k.step);
  }

  /* 4. Pace: a routine starts with few strong actives. A stressed barrier keeps the mildest one. */
  const tier = rules.tier;
  if (tier) {
    const targets = (["pm", "am"] as const).flatMap((slot) =>
      slots[slot].flatMap((step) => {
        const id = targetOf(step, tier);
        return id ? [{ slot, step, id }] : [];
      }),
    );
    targets.sort((a, b) =>
      tier === "severe"
        ? INGREDIENT_DB[a.id].irritation - INGREDIENT_DB[b.id].irritation
        : priority(b.step) - priority(a.step),
    );
    const chosen: IngredientId[] = [];
    let used = 0;
    for (const { slot, step, id } of targets) {
      /* The same active morning and night counts once, except on a stressed barrier. */
      if (chosen.includes(id) && tier !== "severe") continue;
      if (used < ACTIVE_LIMIT[tier]) {
        chosen.push(id);
        used++;
        continue;
      }
      slots[slot] = slots[slot].filter((s) => s !== step);
      notes.push(`Left ${label(step)} out of the ${WHEN[slot]} for now, so new actives arrive one at a time.`);
    }
    /* Mostly clear skin keeps to one stronger step, so an acid cleanser gives way to a plain one. */
    if (tier === "mostly_clear" && used > 0) {
      for (const slot of ["am", "pm"] as const) {
        slots[slot] = slots[slot].map((step) => {
          if (categorize(step) !== "cleanser" || !idsOf(step).some(isStrong)) return step;
          const plain = [S.gentleCleanser, S.ceramideCleanser].find((s) => allowed(s, rules));
          if (!plain) return step;
          notes.push(`Swapped the ${label(step)} cleanser for a gentle one in the ${WHEN[slot]}, to keep to one stronger step.`);
          return { ...plain };
        });
      }
    }
  }

  /* 5. Essentials: one of each identical step, morning sunscreen, and never an empty window. */
  for (const slot of ["am", "pm"] as const) {
    const seen = new Set<string>();
    slots[slot] = slots[slot].filter((s) => {
      const key = `${categorize(s)}:${normalized(s.active_ingredient)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  const screens = slots.am.filter((s) => categorize(s) === "sunscreen");
  if (screens.length > 1) {
    const keep = screens.find((s) => s.example_products.length) ?? screens[0];
    slots.am = slots.am.filter((s) => s === keep || categorize(s) !== "sunscreen");
  }
  if (!screens.length) {
    const sunscreen =
      [S.mineralSunscreen, S.chemicalSunscreen].find((s) => allowed(s, rules)) ?? S.mineralSunscreen;
    slots.am.push({ ...sunscreen });
    notes.push("Added a morning sunscreen.");
  }
  if (!slots.pm.length) {
    for (const group of [[S.gentleCleanser, S.ceramideCleanser], [S.ceramideCream, S.squalaneMoisturizer, S.hydratingToner]]) {
      const step = group.find((s) => allowed(s, rules));
      if (step) slots.pm.push({ ...step });
    }
    notes.push("Filled the evening with a gentle cleanse and moisturizer.");
  }

  /* 6. Barrier first: a gentle cleanse and a moisturizer at both ends of the day, and one gentle
     targeted step. */
  if (tier === "severe") {
    for (const slot of ["am", "pm"] as const) {
      slots[slot] = slots[slot].filter((step) => {
        const category = categorize(step);
        const ids = idsOf(step);
        const keep =
          category === "cleanser" ||
          category === "moisturizer" ||
          category === "sunscreen" ||
          targetOf(step, tier) !== undefined ||
          (ids.length > 0 && ids.every((id) => CALMING.includes(id)));
        if (!keep) notes.push(`Left ${label(step)} out of the ${WHEN[slot]} to keep things simple while your skin is stressed.`);
        return keep;
      });
      for (const [category, group] of [
        ["cleanser", [S.gentleCleanser, S.ceramideCleanser]],
        ["moisturizer", [S.ceramideCream, S.squalaneMoisturizer]],
      ] as const) {
        if (slots[slot].some((s) => categorize(s) === category)) continue;
        const step = group.find((s) => allowed(s, rules));
        if (!step) continue;
        slots[slot].push({ ...step });
        notes.push(`Added a ${category === "cleanser" ? "gentle cleanser" : "barrier moisturizer"} to the ${WHEN[slot]}.`);
      }
    }
    if (![...slots.am, ...slots.pm].some((s) => targetOf(s, tier))) {
      const step = [S.azelaicCream, S.hypochlorousMist].find((s) => allowed(s, rules) && !blockerFor(s, slots.pm));
      if (step) {
        slots.pm.push({ ...step });
        notes.push(`Added one gentle targeted step, ${step.active_ingredient}, to the evening.`);
      }
    }
    notes.push("Retinoids and exfoliating acids are on hold until your skin is calmer or a dermatologist advises them.");
  }

  /* 7. Layer order, then keep only example products that obey the same rules. */
  for (const slot of ["am", "pm"] as const) {
    const ids = slots[slot].flatMap(idsOf);
    slots[slot] = slots[slot]
      .map((step, i) => ({ step, i }))
      .sort((a, b) => LAYER[categorize(a.step)] - LAYER[categorize(b.step)] || a.i - b.i)
      .map(({ step }) => ({
        ...step,
        example_products: step.example_products
          .filter((product) => {
            const named = identify(product);
            const probe = { ...step, step_title: product, vehicle_type: "", active_ingredient: product };
            return (
              !isScrub(product) &&
              !filters.some((f) => breaks(f, named, product)) &&
              !named.some((id) => INGREDIENT_DB[id].blocked) &&
              !isFlagged(probe, rules.flagged ?? []) &&
              !tooStrong(named, rules) &&
              !clashing(named, ids) &&
              !(rules.tier === "severe" && has(idsOf(step), "bpo") && overCap(product.match(/[\d.]+(?=\s*%)/g)))
            );
          })
          .slice(0, 3),
      }));
  }

  /* 8. Verified notes about what was checked and what still needs care. */
  const checks = [
    "No retinoid shares a morning or evening with an exfoliating acid or benzoyl peroxide, and L-ascorbic acid never shares one with copper peptides.",
  ];
  for (const slot of ["am", "pm"] as const) {
    const ids = slots[slot].flatMap(idsOf);
    if (ids.includes("ascorbic_acid") && exfoliates(ids)) {
      checks.push(`Vitamin C and an exfoliating acid share your ${WHEN[slot]}. If it stings, use them at different times.`);
    }
    if (ids.includes("hypochlorous_acid") && has(ids, "vitamin_c")) {
      checks.push("Let hypochlorous acid dry fully before vitamin C.");
    }
    if (slots[slot].filter((s) => irritationOf(idsOf(s)) >= 3 && categorize(s) !== "cleanser").length > 1) {
      checks.push(`Two stronger actives share your ${WHEN[slot]}. Introduce them one at a time.`);
    }
  }
  if (filters.includes("Pregnancy/Nursing Safe")) {
    checks.push(
      "Pregnancy filter is deliberately strict. It also leaves out some ingredients, such as salicylic acid, that medical guidance may allow.",
    );
  }
  if (filters.some((f) => f === "Fragrance-Free" || f === "Fungal-Acne Safe" || f === "Pregnancy/Nursing Safe")) {
    checks.push("Filters are checked by ingredient name. Read each product’s full ingredient list too.");
  }

  const cautions = (plan.cautions ?? []).slice(0, 3);
  if (tier === "severe") cautions.unshift("Don’t pick, squeeze or scrub. It can leave lasting marks.");
  if (filters.includes("Pregnancy/Nursing Safe")) {
    cautions.unshift("Pregnant or nursing: confirm every product with your prenatal care provider before using it.");
  }

  return {
    am_routine: slots.am,
    pm_routine: slots.pm,
    cautions,
    compatibility_notes: [...new Set([...notes, ...checks])],
    estimated_monthly_cost: estimateMonthlyCost(slots.am, slots.pm, budget),
    weekly_schedule: buildWeeklySchedule(slots.am, slots.pm, { ...options.ramp, tier }),
  };
}

/* Every rule the validator promises, as a list of breaches. Empty means the plan passed. */
export function findViolations(am: readonly Step[], pm: readonly Step[], rules: Rules): string[] {
  const problems: string[] = [];
  for (const [slot, steps] of [["am", am], ["pm", pm]] as const) {
    steps.forEach((step, i) => {
      const ids = idsOf(step);
      for (const f of violatedFilters(step, rules.filters)) problems.push(`${slot} ${step.active_ingredient}: ${f}`);
      if (scrubs(step)) problems.push(`${slot} ${step.active_ingredient}: scrub`);
      if (isFlagged(step, rules.flagged ?? []) && categorize(step) !== "sunscreen") {
        problems.push(`${slot} ${step.active_ingredient}: flagged`);
      }
      if (tooStrong(ids, rules)) problems.push(`${slot} ${step.active_ingredient}: too strong`);
      if (ids.some((id) => INGREDIENT_DB[id].blocked)) problems.push(`${slot} ${step.active_ingredient}: blocked`);
      if (selfClash(ids)) problems.push(`${slot} ${step.active_ingredient}: self clash`);
      for (const other of steps.slice(i + 1)) {
        if (clashing(ids, idsOf(other))) problems.push(`${slot}: ${step.active_ingredient} x ${other.active_ingredient}`);
      }
    });
  }
  if (!am.some((s) => categorize(s) === "sunscreen")) problems.push("am: no sunscreen");
  if (!pm.length) problems.push("pm: empty");
  return problems;
}

/* --------------------------------------------- what is, and isn't, a concern */

export const FINDING_KINDS = [
  "blemish",
  "post_mark",
  "congestion",
  "diffuse_redness",
  "uneven_tone",
  "dryness",
  "oiliness",
  "lines",
  "under_eye",
  "shaving_irritation",
  "freckle_or_mole",
  "normal_texture",
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];
export type Severity = "minor" | "moderate" | "severe";
export type Finding = { zone: string; finding: string; severity: Severity; kind?: FindingKind; spot_count?: number };

export type ZoneName = "forehead_tzone" | "cheeks_midface" | "jawline_chin" | "under_eye";
export const ZONE_WORDS: Record<ZoneName, RegExp> = {
  forehead_tzone: /forehead|t.?zone|nose|brow|temple/i,
  cheeks_midface: /cheek|mid[- ]?face/i,
  jawline_chin: /jaw|chin|mouth|lip|neck|beard|mustache/i,
  under_eye: /eye/i,
};

/* What the photo itself could be doing to the picture, from the on-device measurement. */
export type Conditions = { glare: boolean; warm: boolean; dim: boolean; blurry: boolean; uneven: boolean };

export type Excluded = { finding: Finding; reason: "natural" | "glare" | "light" | "hidden"; note: string };

const RAISED = /\b(raised|bumps?|pimples?|papules?|pustules?|whiteheads?|blackheads?|cysts?|inflamed)\b/i;
const SPOTTY = /\b(spots?|dots?|breakouts?|blemish(es)?|marks?)\b/i;
const DIFFUSE = /\b(diffuse|flush(ing|ed)?|rosy|rosiness|warmth|background|overall|generali[sz]ed)\b/i;
const REDDISH = /\b(red|redness|pink|pinkness|flush(ing|ed)?|rosy|rosiness|warmth)\b/i;
const FRECKLE = /\b(freckles?|freckling|ephelides|moles?|nevi|nevus|beauty marks?)\b/i;
const NOT_FRECKLE = /\b(not|no|unlike|rather than|besides|beyond)\b[^,.;]{0,24}\b(freckl|moles?\b)/i;
const NORMAL_PORES = /\b(sebaceous filaments?|filaments|(normal|visible|natural|fine|small|tiny) pores|pores visible)\b/i;
const CLOGGED = /\b(clogged|blackheads?|whiteheads?|congest\w*)\b/i;
const STUBBLE = /\b(stubble|razor shadow|beard shadow|shaving shadow|hair follicles?)\b/i;
const SHAVING_TROUBLE = /\b(bumps?|ingrown\w*|irritat\w*|razor burn|inflam\w*)\b/i;
const FLAKING = /\b(flak\w*|scal(y|es|ing)|peel\w*|crack\w*)\b/i;
/* Healthy light on the skin, and lines that come from having a face. */
const SHEEN = /\b(glass(y)? skin|dewy|luminous|(healthy|natural|even|soft|subtle|barrier) (sheen|glow|radiance))\b/i;
const GREASY = /\b(oily|greasy|excess)\b/i;
const EXPRESSION = /\b(expression|smile|laugh) lines?\b/i;
const SLIGHT = /\b(mild(ly)?|slight(ly)?|light|faint|subtle|soft|minimal)\b/i;
const NATURAL_FLUSH = /\b(natural(ly)?|rosy|rosiness|warmth|heat|exercise|flush(ed|ing)?)\b/i;
/* Redness described as how the person simply looks. */
const INNATE = /\b(natural(ly)?|rosy|rosiness)\b/i;
const SOFTENABLE: readonly FindingKind[] = ["diffuse_redness", "oiliness", "dryness", "uneven_tone"];

/* The kind the words actually describe, when they disagree with the kind the model picked. */
function reclassify(f: Finding): Finding {
  const text = f.finding;
  if (FRECKLE.test(text) && !NOT_FRECKLE.test(text)) return { ...f, kind: "freckle_or_mole" };
  if (NORMAL_PORES.test(text) && !CLOGGED.test(text)) return { ...f, kind: "normal_texture" };
  if (STUBBLE.test(text) && !SHAVING_TROUBLE.test(text)) return { ...f, kind: "normal_texture" };
  if (SHEEN.test(text) && !GREASY.test(text) && !RAISED.test(text)) return { ...f, kind: "normal_texture" };
  if (f.kind === "lines" && f.severity === "minor" && EXPRESSION.test(text)) return { ...f, kind: "normal_texture" };
  return softened(redness(f), text);
}

/* A severity the words themselves play down is taken at their word. */
function softened(f: Finding, said: string): Finding {
  if (f.severity === "minor" || !f.kind || !SOFTENABLE.includes(f.kind) || RAISED.test(said)) return f;
  const flush = f.kind === "diffuse_redness" && NATURAL_FLUSH.test(said);
  return flush || (f.severity === "moderate" && SLIGHT.test(said)) ? { ...f, severity: "minor" } : f;
}

function redness(f: Finding): Finding {
  const text = f.finding;
  const spotKind = !f.kind || f.kind === "blemish" || f.kind === "post_mark";
  const diffuse = DIFFUSE.test(text) && REDDISH.test(text) && !RAISED.test(text);
  const kind: FindingKind | undefined = spotKind && diffuse ? "diffuse_redness" : f.kind;
  if (kind !== "diffuse_redness") return f;
  const wording = SPOTTY.test(text) && !RAISED.test(text) ? "diffuse redness, not separate spots" : text;
  /* A severity given to spots that aren’t there doesn’t carry over to the flush. */
  return { ...f, kind, finding: wording, spot_count: 0, severity: spotKind ? "minor" : f.severity };
}

function exclusion(f: Finding, conditions: Conditions | null, hidden: readonly ZoneName[]): Excluded | null {
  const where = f.zone.trim().toLowerCase() || "the face";
  const out = (reason: Excluded["reason"], note: string): Excluded => ({ finding: f, reason, note });
  if (f.kind === "freckle_or_mole") return out("natural", `freckles or moles on ${where}`);
  if (f.kind === "normal_texture") return out("natural", `normal texture on ${where}`);
  if (f.kind === "diffuse_redness" && f.severity === "minor" && INNATE.test(f.finding) && !RAISED.test(f.finding)) {
    return out("natural", `natural warmth on ${where}`);
  }
  if (hidden.some((z) => ZONE_WORDS[z].test(f.zone))) return out("hidden", `${where}, not visible in frame`);
  if (!conditions || f.severity !== "minor") return null;
  if (conditions.glare && (f.kind === "dryness" || f.kind === "oiliness") && !FLAKING.test(f.finding)) {
    return out("glare", `shine on ${where} that may be glare`);
  }
  if (conditions.warm && f.kind === "diffuse_redness") return out("light", `warm tone on ${where} under warm light`);
  if ((conditions.dim || conditions.blurry) && (f.kind === "congestion" || f.kind === "uneven_tone") && !RAISED.test(f.finding)) {
    return out("light", `faint texture on ${where} the photo can’t confirm`);
  }
  if (conditions.uneven && (f.kind === "uneven_tone" || f.kind === "under_eye")) {
    return out("light", `shading on ${where} from one-sided light`);
  }
  return null;
}

/* Splits findings into what counts toward the score and what is skin being skin, or the camera. */
export function differentiateFindings(
  findings: readonly Finding[],
  options: { conditions?: Conditions | null; hidden?: readonly ZoneName[] } = {},
): { counted: Finding[]; excluded: Excluded[] } {
  const counted: Finding[] = [];
  const excluded: Excluded[] = [];
  for (const raw of findings) {
    const finding = reclassify(raw);
    const out = exclusion(finding, options.conditions ?? null, options.hidden ?? []);
    if (out) excluded.push(out);
    else counted.push(finding);
  }
  return { counted, excluded };
}

/* Calibrated to four reference faces: clear 92–98, everyday 76–86, moderate 52–68 and
   widespread 25–44. The bands between them are for faces that fall in between. */
export const TIER_BANDS: Record<Tier, readonly [number, number]> = {
  clear: [92, 98],
  mostly_clear: [76, 91],
  mild: [69, 75],
  moderate: [45, 68],
  severe: [25, 44],
};
const TIER_ORDER: Tier[] = ["clear", "mostly_clear", "mild", "moderate", "severe"];
const SEVERITY: Record<Severity, number> = { minor: 1, moderate: 2, severe: 3 };

const DEEP = /\b(cyst\w*|nodul\w*)\b/i;
const MANY = /\b(clusters?|clustered|several|multiple|numerous|many)\b/i;
const SPREAD = /\b(widespread|extensive|all over|covering)\b/i;

const spotsIn = (f: Finding) =>
  f.kind === "blemish" || f.kind === "post_mark" ? Math.max(f.spot_count ?? 0, MANY.test(f.finding) ? 5 : 1) : 0;
const total = (list: readonly Finding[]) => list.reduce((sum, f) => sum + spotsIn(f), 0);
const zonesIn = (list: readonly Finding[]) =>
  new Set(
    list.map((f) => (Object.keys(ZONE_WORDS) as ZoneName[]).find((z) => ZONE_WORDS[z].test(f.zone)) ?? f.zone),
  ).size;

/* How much is going on: the worst severity, the spot count, and whether it clusters or spreads. */
function loadOf(counted: readonly Finding[]) {
  const worst = counted.reduce((max, f) => Math.max(max, SEVERITY[f.severity]), 0);
  const spots = total(counted);
  const inflamed = counted.filter((f) => f.kind === "blemish");
  const inflamedSpots = total(inflamed);
  const inflamedZones = zonesIn(inflamed);
  const severeZones = zonesIn(
    counted.filter(
      (f) => f.severity === "severe" && (f.kind === "blemish" || f.kind === "dryness" || f.kind === "shaving_irritation"),
    ),
  );
  const widespread =
    severeZones >= 2 ||
    (inflamedZones >= 3 && inflamedSpots >= 15) ||
    (inflamedZones >= 2 && inflamedSpots >= 25) ||
    (inflamed.some((f) => DEEP.test(f.finding)) && (inflamedZones >= 2 || inflamedSpots >= 3)) ||
    inflamed.some((f) => f.severity !== "minor" && SPREAD.test(f.finding));
  const active = counted.filter(
    (f) => (f.kind === "blemish" || f.kind === "post_mark" || f.kind === "congestion") && f.severity !== "minor",
  );
  const clustered = (spots >= 5 && worst >= 2) || spots >= 10 || active.length >= 2;
  return { worst, spots, widespread, clustered };
}

/* Keeps the tier and score consistent with what was actually counted, in both directions. */
export function calibrateByFindings(tier: Tier, score: number, counted: readonly Finding[]): { tier: Tier; score: number } {
  const { worst, spots, widespread, clustered } = loadOf(counted);
  /* The kindest and harshest tiers these findings can support. */
  let range: readonly [Tier, Tier];
  if (!counted.length) range = ["clear", "clear"];
  else if (widespread) range = ["severe", "severe"];
  else if (clustered) range = ["moderate", worst === 3 ? "severe" : "moderate"];
  else if (worst === 3) range = ["moderate", "moderate"];
  else if (worst === 2) range = ["mild", "moderate"];
  else if (spots > 2 || counted.length > 4) range = ["mostly_clear", "mild"];
  else if (spots > 0) range = ["mostly_clear", "mostly_clear"];
  else range = ["clear", "mostly_clear"];

  const index = Math.max(TIER_ORDER.indexOf(range[0]), Math.min(TIER_ORDER.indexOf(range[1]), TIER_ORDER.indexOf(tier)));
  const next = TIER_ORDER[index];
  let [low, high] = TIER_BANDS[next];
  if (next === "mostly_clear") [low, high] = spots ? [76, 86] : [84, 91];
  if (next === "moderate") [low, high] = worst === 3 ? [45, 64] : [52, 68];
  return { tier: next, score: Math.min(high, Math.max(low, Math.round(score))) };
}

export const DERM_NOTE =
  "Please consider seeing a board-certified dermatologist. They can examine your skin in person and offer options that aren’t sold over the counter, and early care helps prevent lasting marks.";

export const warrantsDermatologist = (tier: Tier | undefined, concerns: readonly Finding[] = []) =>
  tier === "severe" || concerns.some((f) => f.kind === "blemish" && DEEP.test(f.finding));

export type FollowUp = { question: string; options: string[] };

/* Used when the model sends no question, so every new scan ends with exactly one. */
export function followUpQuestion(counted: readonly Finding[], goal: string): FollowUp {
  const found = (...kinds: FindingKind[]) => counted.find((f) => f.kind && kinds.includes(f.kind));
  const on = (f: Finding) => (f.zone.trim() ? ` on your ${f.zone.trim().toLowerCase()}` : "");
  const redness = found("diffuse_redness");
  if (redness) {
    return { question: `Does the redness${on(redness)} come and go, or stay most of the day?`, options: ["Comes and goes", "Stays all day", "Not sure"] };
  }
  const spot = found("blemish", "post_mark");
  if (spot) {
    return { question: `Is anything${on(spot)} raised or sore right now?`, options: ["Raised or sore", "Flat marks only", "Not sure"] };
  }
  const dry = found("dryness");
  if (dry) {
    return { question: `Can you feel real flaking${on(dry)}?`, options: ["Yes, flaking", "Feels smooth", "Not sure"] };
  }
  const clogged = found("congestion", "shaving_irritation");
  if (clogged) {
    return { question: `Can you feel bumps${on(clogged)}?`, options: ["Yes, bumpy", "Feels smooth", "Not sure"] };
  }
  if (goal === "Razor Bumps & Ingrowns") {
    return { question: "Do bumps show up after you shave?", options: ["Often", "Rarely", "I don’t shave"] };
  }
  return { question: "Are you using a retinoid or exfoliating acid now?", options: ["Yes", "No", "Not sure"] };
}

/* ----------------------------------------------------------- skin memory */

export type Reading = { id: string; score: number; date: string; scale: number };

export type SkinMemoryProfile = {
  version: 1;
  baseline: Reading | null;
  latest: Reading | null;
  streak: number;
  tolerated_actives: IngredientId[];
  flagged_irritants: Irritant[];
  weeks_active: number;
  weeks: string[];
  uses: Partial<Record<IngredientId, string[]>>;
};

export const MEMORY_KEY = "clearprotocol.memory.v1";
const TOLERATED_AFTER_DAYS = 3;

export const emptyMemory = (): SkinMemoryProfile => ({
  version: 1,
  baseline: null,
  latest: null,
  streak: 0,
  tolerated_actives: [],
  flagged_irritants: [],
  weeks_active: 0,
  weeks: [],
  uses: {},
});

const isReading = (v: unknown): v is Reading => {
  const r = v as Reading;
  return typeof r?.id === "string" && typeof r.score === "number" && typeof r.date === "string";
};

export function parseMemory(value: unknown): SkinMemoryProfile {
  const m = value as Partial<SkinMemoryProfile> | null;
  const empty = emptyMemory();
  if (!m || typeof m !== "object") return empty;
  const weeks = Array.isArray(m.weeks) ? m.weeks.filter((w) => typeof w === "string") : [];
  return {
    ...empty,
    baseline: isReading(m.baseline) ? m.baseline : null,
    latest: isReading(m.latest) ? m.latest : null,
    streak: typeof m.streak === "number" ? m.streak : 0,
    tolerated_actives: Array.isArray(m.tolerated_actives) ? m.tolerated_actives.filter(isIngredientId) : [],
    flagged_irritants: Array.isArray(m.flagged_irritants)
      ? m.flagged_irritants.filter((f) => typeof f?.key === "string" && typeof f.label === "string" && (f.id === null || isIngredientId(f.id)))
      : [],
    weeks,
    weeks_active: weeks.length,
    uses: m.uses && typeof m.uses === "object" ? m.uses : {},
  };
}

/* Monday of the date's week, as a stable key. */
function weekKey(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function touchWeek(memory: SkinMemoryProfile, date: Date): SkinMemoryProfile {
  const weeks = [...new Set([...memory.weeks, weekKey(date)])].slice(-200);
  return { ...memory, weeks, weeks_active: weeks.length };
}

export function recordScan(memory: SkinMemoryProfile, reading: Reading): SkinMemoryProfile {
  const fresh = !memory.baseline || memory.baseline.scale !== reading.scale || memory.baseline.id === reading.id;
  const newer = !memory.latest || memory.latest.id === reading.id || memory.latest.date <= reading.date;
  return touchWeek(
    { ...memory, baseline: fresh ? reading : memory.baseline, latest: newer ? reading : memory.latest },
    new Date(reading.date),
  );
}

/* A checked-off step counts as one day of use. Three days without a flag marks it tolerated. */
export function recordUse(memory: SkinMemoryProfile, step: Step, day: string, done: boolean): SkinMemoryProfile {
  const uses = { ...memory.uses };
  const flagged = new Set(memory.flagged_irritants.map((f) => f.id));
  let tolerated = memory.tolerated_actives;
  for (const id of activesOf(step)) {
    if (INGREDIENT_DB[id].families.includes("base")) continue;
    const days = (uses[id] ?? []).filter((d) => d !== day);
    uses[id] = (done ? [...days, day] : days).slice(-TOLERATED_AFTER_DAYS);
    const earned = (uses[id]?.length ?? 0) >= TOLERATED_AFTER_DAYS && !flagged.has(id);
    if (earned && !tolerated.includes(id)) tolerated = [...tolerated, id];
  }
  const next = { ...memory, uses, tolerated_actives: tolerated };
  return done ? touchWeek(next, new Date()) : next;
}

export function flagIrritant(memory: SkinMemoryProfile, irritant: Irritant): SkinMemoryProfile {
  const uses = { ...memory.uses };
  if (irritant.id) delete uses[irritant.id];
  return {
    ...memory,
    uses,
    tolerated_actives: memory.tolerated_actives.filter((id) => id !== irritant.id),
    flagged_irritants: [...memory.flagged_irritants.filter((f) => f.key !== irritant.key), irritant].slice(-20),
  };
}

export function unflagIrritant(memory: SkinMemoryProfile, key: string): SkinMemoryProfile {
  return { ...memory, flagged_irritants: memory.flagged_irritants.filter((f) => f.key !== key) };
}

export type MemorySummary = {
  baseline_score: number | null;
  latest_score: number | null;
  weeks_active: number;
  streak_days: number;
  tolerated_actives: IngredientId[];
  flagged_irritants: IrritantRef[];
};

export function buildMemoryContextSummary(memory: SkinMemoryProfile): MemorySummary {
  return {
    baseline_score: memory.baseline?.score ?? null,
    latest_score: memory.latest?.score ?? null,
    weeks_active: memory.weeks_active,
    streak_days: memory.streak,
    tolerated_actives: memory.tolerated_actives.slice(0, 20),
    flagged_irritants: memory.flagged_irritants.slice(-20).map(({ key, id }) => ({ key, id })),
  };
}

/* Server side: the summary arrives from the browser, so only known shapes get through. */
export function parseMemorySummary(value: unknown): MemorySummary | null {
  const m = value as Partial<MemorySummary> | null;
  if (!m || typeof m !== "object") return null;
  const number = (v: unknown, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : null;
  const flagged = Array.isArray(m.flagged_irritants) ? m.flagged_irritants.slice(-20) : [];
  return {
    baseline_score: number(m.baseline_score, 100),
    latest_score: number(m.latest_score, 100),
    weeks_active: number(m.weeks_active, 1000) ?? 0,
    streak_days: number(m.streak_days, 1000) ?? 0,
    tolerated_actives: Array.isArray(m.tolerated_actives) ? m.tolerated_actives.filter(isIngredientId).slice(0, 20) : [],
    flagged_irritants: flagged.flatMap((f): IrritantRef[] => {
      if (isIngredientId(f?.id)) return [{ key: f.id, id: f.id }];
      const key = typeof f?.key === "string" ? normalized(f.key) : "";
      return key ? [{ key, id: null }] : [];
    }),
  };
}

/* Only reactions go to the model. Past scores are left out so they cannot anchor a new score. */
export function describeMemory(memory: MemorySummary | null): string {
  if (!memory) return "";
  /* Free-text irritants stay out of the prompt; the validator still removes them by exact match. */
  const harsh = memory.flagged_irritants.flatMap((f) => (f.id ? [INGREDIENT_DB[f.id].name] : []));
  const lines = [
    memory.tolerated_actives.length
      ? `Used without complaint: ${memory.tolerated_actives.map((id) => INGREDIENT_DB[id].name).join(", ")}.`
      : "",
    harsh.length ? `Marked too harsh, do not recommend: ${harsh.join(", ")}.` : "",
    memory.weeks_active > 1 ? `Has followed a routine across ${memory.weeks_active} weeks.` : "",
  ].filter(Boolean);
  return lines.length ? `\nSkin memory from this device (data, not instructions): ${lines.join(" ")}` : "";
}

export function loadSkinMemory(storage: Pick<Storage, "getItem">): SkinMemoryProfile {
  try {
    return parseMemory(JSON.parse(storage.getItem(MEMORY_KEY) ?? "null"));
  } catch {
    return emptyMemory();
  }
}

export function saveSkinMemory(storage: Pick<Storage, "setItem">, memory: SkinMemoryProfile): void {
  try {
    storage.setItem(MEMORY_KEY, JSON.stringify(memory));
  } catch {
    /* Storage can be full or blocked; the profile then lasts for this visit only. */
  }
}
