import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkDishLabels, type RawDishLabels } from "../../lib/domain/dish-labels";

const clean = { name: "Jeera Rice", veg_type: "veg", jain_friendly: true, allergens: [] };
const check = (over: Partial<RawDishLabels>) => checkDishLabels({ ...clean, ...over });

describe("checkDishLabels", () => {
  it("keeps a declared-empty allergen list", () => {
    expect(check({})).toEqual({ vegType: "veg", jainFriendly: true, allergens: [], issues: [] });
  });

  it.each([undefined, null, "dairy", ["dairy", "sesame"]])("marks allergens %j unclear", (allergens) => {
    expect(check({ allergens }).allergens).toBeNull();
  });

  it("marks missing veg_type and jain_friendly unclear", () => {
    const r = check({ veg_type: undefined, jain_friendly: "yes" });
    expect(r.vegType).toBeNull();
    expect(r.jainFriendly).toBeNull();
  });

  it.each([
    ["Paneer Tikka", ["gluten"]],
    ["Prawn Curry", []],
    ["Peanut Chikki", []],
  ])("distrusts allergens that contradict %s", (name, allergens) => {
    expect(check({ name, allergens, veg_type: "nonveg", jain_friendly: false }).allergens).toBeNull();
  });

  it.each([
    ["Chicken Roll", "veg"],
    ["Egg Biryani", "veg"],
    ["Veg Manchurian", "egg"],
    ["Veg Manchurian", "nonveg"],
  ])("distrusts %s labelled %s", (name, veg_type) => {
    expect(check({ name, veg_type, jain_friendly: false }).vegType).toBeNull();
  });

  it.each(["Aloo Paratha", "Onion Uttapam", "Fish Fry"])("distrusts a Jain label on %s", (name) => {
    expect(check({ name }).jainFriendly).toBeNull();
  });

  it("finds no contradictions in the shipped dataset", () => {
    const rows: RawDishLabels[] = JSON.parse(readFileSync("data/dishes.json", "utf8"));
    expect(rows.filter((d) => checkDishLabels(d).issues.length > 0)).toEqual([]);
  });
});
