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
    // Words around the allergy must not become allergies themselves.
    ["I'm allergic to peanuts, order me a dabeli", ["peanut"], []],
    ["allergic to peanuts and want a dosa", ["peanut"], []],
    ["I'm allergic to peanuts, thanks", ["peanut"], []],
    ["I'm allergic to peanuts. Order paneer butter masala", ["peanut"], []],
    ["peanut allergy hai, butter chicken mangwa do", ["peanut"], []],
    ["what allergy info do you have?", [], []],
    ["does this have an allergy warning", [], []],
    ["allergic to peanuts and kiwi", ["peanut"], ["kiwi"]],
    ["allergic to kiwi", [], ["kiwi"]],
    ["I have peanut and soy allergies", ["peanut", "soy"], []],
    ["my allergies are peanuts, soy", ["peanut", "soy"], []],
    ["I'm lactose intolerant, get me a biryani", ["dairy"], []],
    ["peanuts se mujhe allergy hai", ["peanut"], []],
    // Negations and ordinary words are not foods.
    ["I'm not allergic to anything, order a biryani", [], []],
    ["I am not allergic to peanuts", [], []],
    ["I don't have an allergy to dairy", [], []],
    ["not allergic to peanuts but allergic to soy", ["soy"], []],
    ["allergic to nothing, surprise me", [], []],
    ["I'm allergic to peanuts, bhai", ["peanut"], []],
    ["allergic to peanuts and hungry", ["peanut"], []],
    ["I'm allergic to peanuts, help", ["peanut"], []],
    ["allergic to peanuts, jaldi", ["peanut"], []],
    ["allergic to lychee", [], ["lychee"]],
  ])("%j", (message, allergens, unknown) => {
    expect(statedAllergies(message)).toEqual({ allergens, unknown });
  });
});
