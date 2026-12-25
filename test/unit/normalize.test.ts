import { describe, expect, it } from "vitest";
import { normalizeAllergens, normalizeDiet, resolveCity } from "../../lib/domain/normalize";

describe("normalizeAllergens", () => {
  it.each([
    ["Peanuts", ["peanut"]], ["GroundNut", ["peanut"]], ["Milk", ["dairy"]], ["wheat", ["gluten"]],
    ["tree-nuts", ["tree_nut"]], ["tree_nut", ["tree_nut"]], ["Cashews", ["tree_nut"]], ["eggs", ["egg"]],
    ["Soya", ["soy"]], ["prawns", ["shellfish"]], ["nuts", ["peanut", "tree_nut"]], ["milk, wheat", ["dairy", "gluten"]],
    ["peanut allergy", ["peanut"]], ["allergic to milk", ["dairy"]], ["lactose intolerance", ["dairy"]],
  ])("maps %s", (term, allergens) => {
    expect(normalizeAllergens([term])).toEqual({ allergens, unknown: [] });
  });

  it("keeps what it does not know", () => {
    expect(normalizeAllergens(["Sesame", "mustard", "peanut and milk"]))
      .toEqual({ allergens: [], unknown: ["mustard", "peanut and milk", "sesame"] });
  });

  it("treats seafood as shellfish plus unverifiable fish", () => {
    expect(normalizeAllergens(["seafood"])).toEqual({ allergens: ["shellfish"], unknown: ["fish"] });
  });

  it("reads 'none' as no allergies", () => {
    expect(normalizeAllergens(["none", ""])).toEqual({ allergens: [], unknown: [] });
  });
});

describe("normalizeDiet and resolveCity", () => {
  it.each([["Vegetarian", "veg"], ["egg", "eggetarian"], ["Non-Veg", "nonveg"], ["JAIN", "jain"], ["vegan", "vegan"]])(
    "maps diet %s", (term, diet) => expect(normalizeDiet(term)).toBe(diet),
  );

  it.each([["Bangalore", "Bengaluru"], ["bombay", "Mumbai"], ["New Delhi", "Delhi"], ["pune", "Pune"]])(
    "maps city %s", (term, city) => expect(resolveCity(term).city).toBe(city),
  );

  it("keeps an unsupported city without coordinates", () => {
    expect(resolveCity("Jaipur")).toEqual({ city: "Jaipur", lat: null, lng: null });
  });
});
