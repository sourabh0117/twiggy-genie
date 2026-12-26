import { ALLERGENS, CITIES, type Allergen, type City, type Diet } from "./vocab";

const clean = (term: string) =>
  term.normalize("NFKC").toLowerCase().replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim();

export const ALLERGEN_WORDS: Record<Allergen, string[]> = {
  dairy: ["dairy", "dairy product", "milk", "lactose", "cheese", "paneer", "butter", "ghee", "curd", "yogurt", "yoghurt", "cream", "dahi", "doodh"],
  egg: ["egg", "anda"],
  gluten: ["gluten", "wheat", "barley", "rye", "maida", "atta", "celiac", "coeliac"],
  peanut: ["peanut", "groundnut", "ground nut", "moongphali", "mungfali", "peanut butter"],
  shellfish: ["shellfish", "shell fish", "prawn", "shrimp", "crab", "lobster", "crustacean"],
  soy: ["soy", "soya", "soybean", "soya bean", "soy bean", "tofu"],
  tree_nut: ["tree nut", "cashew", "kaju", "almond", "badam", "pistachio", "pista", "walnut", "hazelnut", "pecan"],
};

const ALLERGEN_LOOKUP = new Map<string, Allergen[]>(
  ALLERGENS.flatMap((a) => ALLERGEN_WORDS[a].map((w) => [w, [a]] as [string, Allergen[]])),
);
ALLERGEN_LOOKUP.set("nut", ["peanut", "tree_nut"]);

const NO_ALLERGY = new Set(["", "none", "nil", "no allergies"]);

/** Singular candidates: "peanuts" and "anchovies" still have to match or be kept as unknown. */
const forms = (w: string) => [w, w.replace(/ies$/, "y"), w.replace(/es$/, ""), w.replace(/s$/, "")];

export function normalizeAllergens(terms: string[]): { allergens: Allergen[]; unknown: string[] } {
  const known = new Set<Allergen>();
  const unknown = new Set<string>();
  for (const term of terms.flatMap((t) => t.split(/[,;]/))) {
    const typed = clean(term);
    if (NO_ALLERGY.has(typed)) continue;
    // "peanut allergy" and "allergic to milk" name the allergen inside them.
    const word = typed.replace(/^allergic to | (allergy|allergies|allergen|intolerance)$/g, "");
    // "seafood" covers shellfish, which we can check, and fish, which no dish is labelled for.
    if (word === "seafood" || word === "sea food") {
      known.add("shellfish");
      unknown.add("fish");
      continue;
    }
    const match = forms(word).map((f) => ALLERGEN_LOOKUP.get(f)).find(Boolean);
    if (match) match.forEach((a) => known.add(a));
    else unknown.add(word);
  }
  return { allergens: [...known].sort(), unknown: [...unknown].sort() };
}

const DIET_WORDS: Record<Diet, string[]> = {
  veg: ["veg", "vegetarian", "pure veg"],
  jain: ["jain"],
  eggetarian: ["eggetarian", "eggitarian", "egg", "ovo vegetarian"],
  nonveg: ["nonveg", "non veg", "non vegetarian", "nonvegetarian", "omnivore"],
};

/** An unrecognised diet is returned as written; the guardrails then block every dish. */
export function normalizeDiet(term: string): string {
  const word = clean(term);
  const match = Object.entries(DIET_WORDS).find(([, words]) => words.includes(word));
  return match?.[0] ?? word;
}

const CITY_ALIASES: Record<string, City> = {
  bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai", poona: "Pune",
};

export function resolveCity(term: string): { city: string; lat: number | null; lng: number | null } {
  const word = clean(term);
  const city = (Object.keys(CITIES) as City[]).find((c) => c.toLowerCase() === word) ?? CITY_ALIASES[word];
  return city ? { city, ...CITIES[city] } : { city: term.trim(), lat: null, lng: null };
}
