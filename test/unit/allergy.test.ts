import { describe, expect, it } from "vitest";
import { statedAllergies } from "../../lib/genie/allergy";

describe("statedAllergies", () => {
  it.each([
    ["I'm allergic to peanuts", ["peanut"], []],
    ["mujhe moongphali se allergy hai", ["peanut"], []],
    ["order something spicy, no peanuts", ["peanut"], []],
    ["a dinner without dairy under 350", ["dairy"], []],
    ["chinese food, I am allergic to soy", ["soy"], []],
    ["I have a nut allergy", ["peanut", "tree_nut"], []],
    ["gluten free please", ["gluten"], []],
    ["allergic to sesame and milk", ["dairy"], ["sesame"]],
    ["I have a severe sesame allergy", [], ["sesame"]],
    ["order paneer butter masala", [], []],
    ["no paneer today, something less spicy", [], []],
    ["mujhe allergy hai", [], []],
  ])("%j", (message, allergens, unknown) => {
    expect(statedAllergies(message)).toEqual({ allergens, unknown });
  });
});
