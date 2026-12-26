/** "karele ke bina", "पनीर के बिना": the food comes first. It must count just as "bina karela" does. */
import { describe, expect, it } from "vitest";
import { readAllergies, statedAllergies } from "../../lib/genie/allergy";
import { avoidedFoods } from "../../lib/genie/avoid";

const nfc = (list: string[]) => list.map((w) => w.normalize("NFC"));

describe("an unmapped food named first is asked about", () => {
  it.each([
    ["karele ke bina", ["karele"]],
    ["karela ke bagair kuch mangwa do", ["karela"]],
    ["mujhe karela nahi chahiye", ["karela"]],
    ["karela bilkul nahin chahiye", ["karela"]],
    ["sabzi mein karela mat daalna", ["karela"]],
    ["pyaz mat dalo", ["pyaz"]],
    ["pyaz aur lehsun ke bina", ["lehsun", "pyaz"]],
    ["bitter gourd ke bina", ["bitter gourd"]],
    ["dosa karela ke bina", ["karela"]],
    ["करेले के बिना", ["करेले"]],
    ["करेले के बगैर", ["करेले"]],
    ["करेला नहीं चाहिए", ["करेला"]],
    ["करेला मत डालना", ["करेला"]],
    ["bagair karela", ["karela"]],
  ])("%s", (message, foods) => {
    expect(nfc(avoidedFoods(message)).sort()).toEqual(nfc(foods).sort());
    expect(readAllergies([message]).ask).toHaveLength(foods.length);
  });
});

describe("a food that maps to a known allergen is held in code", () => {
  it.each([
    ["peanut ke bina", ["peanut"]],
    ["moongphali ke bina", ["peanut"]],
    ["moongphaliyon ke bina", ["peanut"]],
    ["badam ke bina", ["tree_nut"]],
    ["badamon ke bagair", ["tree_nut"]],
    ["kaju nahi chahiye", ["tree_nut"]],
    ["doodh mat daalna", ["dairy"]],
    ["ande ke bina", ["egg"]],
    ["egg nahi chahiye", ["egg"]],
    ["kaju aur peanut ke bina", ["peanut", "tree_nut"]],
    ["मूंगफली के बिना", ["peanut"]],
    ["मूंगफलियों के बिना", ["peanut"]],
    ["बादामों के बिना", ["tree_nut"]],
    ["काजू मत डालना", ["tree_nut"]],
    ["दूध नहीं चाहिए", ["dairy"]],
    // The same foods the other way round.
    ["bina badam", ["tree_nut"]],
    ["no cashews", ["tree_nut"]],
    ["without badamon", ["tree_nut"]],
  ])("%s", (message, allergens) => {
    expect(statedAllergies(message).allergens).toEqual(allergens);
    expect(readAllergies([message]).ask).toBeUndefined();
  });
});

describe("what must not trigger", () => {
  it.each([
    "der kiye bina bhej do", "ruke bina", "bina ruke", "aur kuch nahi chahiye", "kuch nahi chahiye", "bas ab nahi chahiye",
    "ye nahi chahiye", "spicy nahi chahiye", "order mat karna", "tension mat lo", "uske bina nahi", "puche bina order mat karna",
    "paneer ke bina", "paneer nahi chahiye", "rice mat daalna", "chicken biryani nahi chahiye", "butter ke bina",
    "और कुछ नहीं चाहिए", "देर किए बिना", "रुके बिना", "पनीर के बिना", "allergy nahi chahiye", "thanda nahi chahiye", "itna nahi chahiye", "isse mehnga nahi chahiye", "paise wapas nahi chahiye",
    "half plate nahi chahiye", "इतना नहीं चाहिए", "ठंडा नहीं चाहिए",
  ])("%s", (message) => {
    expect(avoidedFoods(message)).toEqual([]);
    expect(statedAllergies(message).allergens).toEqual([]);
  });
});

describe("word endings", () => {
  it("treats karele and karela as one food", () => {
    expect(readAllergies(["karele ke bina", "just avoid it", "no karela please"]).ask).toBeUndefined();
    expect(readAllergies(["karele ke bina", "yes, I'm allergic to karela"])).toMatchObject({ unclear: null });
    expect(readAllergies(["karele ke bina", "yes, I'm allergic to karela"]).ask).toBeUndefined();
  });
});

describe("a dish ordered in the same message is not rejected", () => {
  it.each([
    ["pyaz ke bina egg biryani mangwa do", ["pyaz"], []],
    ["प्याज़ के बिना egg biryani", ["प्याज़"], []],
    ["der kiye bina egg biryani bhej do", [], []],
    ["ruke bina egg fried rice", [], []],
    ["puche bina peanut chikki mat bhejna", [], []],
    ["no onion egg biryani", ["onion"], []],
    ["bina pyaz egg fried rice", ["pyaz"], []],
    ["no onion, egg biryani please", ["onion"], []],
    ["egg biryani nahi chahiye", [], []],
    ["no peanuts or cashews", [], ["peanut", "tree_nut"]],
    ["bina kaju aur badam", [], ["tree_nut"]],
    ["no onion or tree nuts", ["onion"], ["peanut", "tree_nut"].slice(1)],
  ])("%s", (message, ask, allergens) => {
    expect(nfc(avoidedFoods(message))).toEqual(nfc(ask));
    expect(statedAllergies(message).allergens).toEqual(allergens);
  });
});

describe("two words for one allergen, food first", () => {
  it.each([
    ["peanut butter ke bina", ["peanut"]],
    ["soy sauce nahi chahiye", ["soy"]],
    ["cashew paste mat daalna", ["tree_nut"]],
    ["milk products nahi chahiye", ["dairy"]],
    ["tree nuts ke bina", ["tree_nut"]],
  ])("%s", (message, allergens) => {
    expect(statedAllergies(message).allergens).toEqual(allergens);
    expect(avoidedFoods(message)).toEqual([]);
  });
});

describe("answering the question", () => {
  it.each(["bas nahi chahiye", "haan bas nahi chahiye", "humko nahi chahiye", "usko mat daalna", "बस नहीं चाहिए"])(
    "'%s' means avoid only, with no second question", (reply) => {
      const said = readAllergies(["karela ke bina", reply]);
      expect([said.avoid, said.ask, said.unknown, said.allergens]).toEqual([["karela"], undefined, [], []]);
    });
});
