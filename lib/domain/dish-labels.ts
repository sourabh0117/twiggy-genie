import { ALLERGENS, VEG_TYPES, type Allergen, type VegType } from "./vocab";

/** null means missing, unrecognised or contradicted: unsafe for anyone it could affect. */
export interface DishLabels {
  vegType: VegType | null;
  jainFriendly: boolean | null;
  allergens: Allergen[] | null;
}

export interface RawDishLabels {
  name: string;
  veg_type?: unknown;
  jain_friendly?: unknown;
  allergens?: unknown;
}

// Only ingredients the dish name itself states. Usual-recipe guesses are deliberately left out.
const NAME_IMPLIES: Record<Allergen, RegExp> = {
  dairy: /paneer|butter|makhani|custard|rasmalai|gulab jamun/,
  egg: /\begg\b/,
  gluten: /noodle|paratha|bhature|\bpav\b|pani puri|\broll\b|rava|brownie|dabeli/,
  peanut: /peanut|kung pao/,
  shellfish: /prawn|crab|shrimp|lobster/,
  soy: /\bsoy|schezwan|hakka|manchurian/,
  tree_nut: /cashew|badam|almond|pista|kaju|walnut/,
};
const MEAT = /chicken|mutton|fish|prawn|crab|shrimp|lobster|rogan josh/;
const NOT_JAIN = /aloo|potato|onion|garlic|vada pav|pav bhaji|dabeli|\begg\b/;

const isVegType = (v: unknown): v is VegType => (VEG_TYPES as readonly unknown[]).includes(v);
const isAllergen = (v: unknown): v is Allergen => (ALLERGENS as readonly unknown[]).includes(v);

export function checkDishLabels(raw: RawDishLabels): DishLabels & { issues: string[] } {
  const name = raw.name.toLowerCase();
  const issues: string[] = [];

  let vegType: VegType | null = isVegType(raw.veg_type) ? raw.veg_type : null;
  if (vegType === null) issues.push("veg_type missing or unrecognised");
  else if (
    (MEAT.test(name) && vegType !== "nonveg") ||
    (/\begg\b/.test(name) && vegType === "veg") ||
    (/^veg\b/.test(name) && vegType !== "veg")
  ) {
    issues.push(`veg_type "${vegType}" contradicts the name`);
    vegType = null;
  }

  let jainFriendly: boolean | null = typeof raw.jain_friendly === "boolean" ? raw.jain_friendly : null;
  if (jainFriendly === null) issues.push("jain_friendly missing or unrecognised");
  else if (jainFriendly && (NOT_JAIN.test(name) || MEAT.test(name) || vegType !== "veg")) {
    issues.push("jain_friendly contradicts the name or veg_type");
    jainFriendly = null;
  }

  let allergens: Allergen[] | null =
    Array.isArray(raw.allergens) && raw.allergens.every(isAllergen) ? [...raw.allergens] : null;
  if (allergens === null) issues.push("allergens missing or unrecognised");
  else {
    const listed = allergens;
    const missing = ALLERGENS.filter((a) => NAME_IMPLIES[a].test(name) && !listed.includes(a));
    if (missing.length > 0) {
      issues.push(`name implies unlisted allergen: ${missing.join(", ")}`);
      allergens = null;
    }
  }

  return { vegType, jainFriendly, allergens, issues };
}
