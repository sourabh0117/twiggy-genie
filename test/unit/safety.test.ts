import { describe, expect, it } from "vitest";
import { checkDish, type SafetyProfile, type StoredLabels } from "../../lib/domain/safety";

const user = (diet: string, allergens: string[] = [], unknownAllergens: string[] = []): SafetyProfile =>
  ({ diet, allergens, unknownAllergens });
const dish = (over: Partial<StoredLabels> = {}): StoredLabels =>
  ({ vegType: "veg", jainFriendly: true, allergens: [], ...over });
const safe = (p: SafetyProfile, d: StoredLabels) => checkDish(p, d).length === 0;

describe("diet", () => {
  // [diet, veg, veg but not Jain, egg, nonveg]
  it.each([
    ["veg", true, true, false, false],
    ["jain", true, false, false, false],
    ["eggetarian", true, true, true, false],
    ["nonveg", true, true, true, true],
    ["vegan", false, false, false, false],
  ])("%s", (diet, ...expected) => {
    const dishes = [dish(), dish({ jainFriendly: false }), dish({ vegType: "egg" }), dish({ vegType: "nonveg" })];
    expect(dishes.map((d) => safe(user(diet), d))).toEqual(expected);
  });

  it("blocks unclear labels for anyone they could affect", () => {
    const noType = dish({ vegType: null });
    expect(["veg", "jain", "eggetarian", "nonveg"].map((d) => safe(user(d), noType))).toEqual([false, false, false, true]);
    expect(safe(user("jain"), dish({ jainFriendly: null }))).toBe(false);
    expect(safe(user("veg"), dish({ jainFriendly: null }))).toBe(true);
    expect(safe(user("jain"), dish({ vegType: "nonveg", jainFriendly: true }))).toBe(false);
  });
});

describe("allergens", () => {
  it("blocks a listed allergen and allows the rest", () => {
    const d = dish({ allergens: ["dairy", "gluten"] });
    expect(safe(user("veg", ["gluten"]), d)).toBe(false);
    expect(safe(user("veg", ["peanut"]), d)).toBe(true);
  });

  it("blocks unclear allergen data only for users with allergies", () => {
    for (const allergens of [null, ["mystery"]]) {
      expect(safe(user("veg", ["peanut"]), dish({ allergens }))).toBe(false);
      expect(safe(user("veg"), dish({ allergens }))).toBe(true);
    }
  });

  it("blocks every dish for an allergen nothing is labelled for", () => {
    expect(checkDish(user("nonveg", [], ["sesame"]), dish())[0]).toMatchObject({ kind: "allergen" });
  });
});
