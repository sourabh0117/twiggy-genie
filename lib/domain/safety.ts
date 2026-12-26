import type { DishLabels } from "./dish-labels";
import { ALLERGENS, DIETS, type Diet } from "./vocab";

/** The parts of a user profile that decide which dishes are safe. */
export interface SafetyProfile {
  diet: string;
  allergens: string[];
  unknownAllergens: string[];
}

/** Columns as stored: plain text, where null or anything unexpected means unclear. */
export interface StoredLabels {
  vegType: string | null;
  jainFriendly: boolean | null;
  allergens: string[] | null;
}

export interface Block {
  kind: "diet" | "allergen";
  reason: string;
}

const isDiet = (d: string): d is Diet => (DIETS as readonly string[]).includes(d);

function dietBlock(diet: string, dish: StoredLabels): string | null {
  if (!isDiet(diet)) return `your diet "${diet}" is not one Twiggy can check`;
  const veg: DishLabels["vegType"] | string = dish.vegType;
  switch (diet) {
    case "nonveg":
      return null;
    case "eggetarian":
      return veg === "veg" || veg === "egg" ? null : "not marked vegetarian or egg";
    case "veg":
      return veg === "veg" ? null : "not marked vegetarian";
    case "jain":
      return veg === "veg" && dish.jainFriendly === true ? null : "not marked Jain-friendly";
  }
}

function allergenBlock(profile: SafetyProfile, dish: StoredLabels): string | null {
  if (profile.unknownAllergens.length > 0) {
    return `dishes are not labelled for ${profile.unknownAllergens.join(", ")}, so none can be verified`;
  }
  if (profile.allergens.length === 0) return null;
  const listed = dish.allergens;
  if (listed === null || !listed.every((a) => (ALLERGENS as readonly string[]).includes(a))) {
    return "its allergen information is unclear";
  }
  const hits = profile.allergens.filter((a) => listed.includes(a));
  return hits.length > 0 ? `contains ${hits.join(", ")}` : null;
}

/** The one place that decides whether a dish is safe for a user. Empty means safe. */
export function checkDish(profile: SafetyProfile, dish: StoredLabels): Block[] {
  const blocks: Block[] = [];
  const diet = dietBlock(profile.diet, dish);
  if (diet) blocks.push({ kind: "diet", reason: diet });
  const allergen = allergenBlock(profile, dish);
  if (allergen) blocks.push({ kind: "allergen", reason: allergen });
  return blocks;
}
