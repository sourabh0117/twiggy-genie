/** "bina karela": a food the app cannot hold as an allergen must be noticed and asked about once. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readAllergies } from "../../lib/genie/allergy";
import { avoidedFoods, DISH_WORDS } from "../../lib/genie/avoid";

describe("a food to avoid is noticed", () => {
  it.each([
    // English
    ["no karela please", ["karela"]],
    ["without bitter gourd", ["bitter gourd"]],
    ["without any mushrooms", ["mushrooms"]],
    ["no peanuts or karela", ["karela"]],
    ["a dosa with no onion and no garlic", ["onion", "garlic"]],
    ["no cashews", ["cashews"]],
    // Hinglish
    ["paneer bina karela", ["karela"]],
    ["bina karele ke", ["karele"]],
    ["bina pyaz aur lehsun ke khana", ["pyaz", "lehsun"]],
    ["bina kaju ke", ["kaju"]],
    // Hindi script
    ["बिना करेले के", ["करेले"]],
    ["बिना प्याज़ के कुछ मंगवा दो", ["प्याज़"]],
    ["बगैर लहसुन", ["लहसुन"]],
  ])("%s", (message, foods) => {
    expect(avoidedFoods(message).map((f) => f.normalize("NFC"))).toEqual(foods.map((f) => f.normalize("NFC")));
  });

  const intents = JSON.parse(readFileSync("data/intents.json", "utf8"));
  it.each([
    "no actually cancel that", "no worries", "no problem", "no thanks", "no need", "no rush", "no more", "no spicy food", "no issues at all",
    "no make it two", "no, order the dosa", "no just a preference", "no paneer today", "no chicken biryani", "no idea, surprise me",
    "without delay", "without asking", "without waiting", "without any delay",
    "bina ruke", "bina puche order kar do", "bina der kiye bhej do", "koi baat nahi", "no problem bhai",
    "बिना रुके", "बिना देर किए", "बिना पूछे", "बिना किसी दिक्कत के",
    "no peanuts", "without dairy", "gluten free",
    ...(Array.isArray(intents) ? intents : intents.intents).map((i: { text: string }) => i.text),
  ])("is not seen in: %s", (message) => {
    expect(avoidedFoods(message)).toEqual([]);
  });

  it("knows every word of every dish name", () => {
    const raw = JSON.parse(readFileSync("data/dishes.json", "utf8"));
    const words = (Array.isArray(raw) ? raw : raw.dishes)
      .flatMap((d: { name: string }) => d.name.replace(/\(.*\)/, "").toLowerCase().trim().split(/\s+/));
    expect([...new Set(words)].filter((w) => !DISH_WORDS.has(w as string))).toEqual([]);
  });
});

describe("asking once whether it is an allergy", () => {
  it.each(["no karela", "bina karela", "बिना करेला"])("asks after '%s' and blocks nothing", (message) => {
    const said = readAllergies([message]);
    expect(said.ask).toHaveLength(1);
    expect(said.avoid).toEqual(said.ask);
    expect([said.allergens, said.unknown, said.unclear]).toEqual([[], [], null]);
  });

  it("does not ask about the same food again", () => {
    expect(readAllergies(["no karela", "just avoid it", "no karela in the dosa either"]).ask).toBeUndefined();
  });

  it.each(["yes", "haan", "हाँ", "yes it is an allergy", "allergy hai", "haan allergy hai"])("takes '%s' as an allergy", (reply) => {
    const said = readAllergies(["no karela", reply]);
    expect([said.unknown, said.unclear, said.avoid]).toEqual([["karela"], null, undefined]);
  });

  it("turns a confirmed cashew into the tree nut allergen", () => {
    expect(readAllergies(["no cashews", "yes"]).allergens).toEqual(["tree_nut"]);
  });

  it.each(["no", "nahi", "no, just avoid it", "it's not an allergy", "allergy nahi hai", "bas avoid karo", "order a dosa"])(
    "keeps it as avoid only after '%s'", (reply) => {
      const said = readAllergies(["bina karela", reply]);
      expect([said.allergens, said.unknown, said.unclear, said.avoid, said.ask]).toEqual([[], [], null, ["karela"], undefined]);
    });

  it("reads only the very next message as the answer", () => {
    // An empty string stands for a button press in between.
    expect(readAllergies(["no karela", "", "yes"]).unknown).toEqual([]);
    expect(readAllergies(["no karela", "what is good here", "yes"]).unknown).toEqual([]);
  });

  it("leaves an unreadable allergy to the question that already handles it", () => {
    expect(readAllergies(["I have an allergy, and no karela"]).ask).toBeUndefined();
  });
});

describe("a food followed by other words", () => {
  it.each([
    ["bina karela dosa mangwa do", ["karela"]],
    ["no onion biryani", ["onion"]],
    ["बिना करेला पनीर", ["करेला"]],
    ["without onion under 300", ["onion"]],
    ["no onion, light dinner", ["onion"]],
  ])("%s", (message, foods) => {
    expect(avoidedFoods(message).map((f) => f.normalize("NFC"))).toEqual(foods.map((f) => f.normalize("NFC")));
  });

  it.each(["no chicken biryani", "no paneer today", "no leave it", "no time to cook", "no big deal", "no particular preference",
    "no stop", "no let's swap it", "no nahi chahiye", "no cutlery"])("is not seen in: %s", (message) => {
    expect(avoidedFoods(message)).toEqual([]);
  });
});

describe("answers that say it is an allergy", () => {
  it.each(["it's an allergy, not a preference", "yes, I can't eat it", "it's an allergy, please don't add it", "ji haan", "जी हाँ", "haan ji",
    "yes, I'm allergic to karela", "karela se allergy hai"])("%s", (reply) => {
    const said = readAllergies(["no karela", reply]);
    expect([said.unknown, said.unclear, said.avoid, said.ask]).toEqual([["karela"], null, undefined, undefined]);
  });

  it("keeps the asked food when the yes also names another allergy", () => {
    const said = readAllergies(["no karela", "yes, and I am allergic to peanuts"]);
    expect([said.allergens, said.unknown]).toEqual([["peanut"], ["karela"]]);
  });

  it.each(["no, not really", "yes, just avoid it", "not an allergy, I just don't like it", "haan, bas avoid karo"])(
    "but not: %s", (reply) => {
      const said = readAllergies(["no karela", reply]);
      expect([said.unknown, said.avoid]).toEqual([[], ["karela"]]);
    });
});
