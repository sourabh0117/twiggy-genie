/** Spoken Hindi comes as Devanagari; an allergy said that way must be held just the same. */
import { describe, expect, it } from "vitest";
import { isAffirmative } from "../../lib/genie/affirm";
import { readAllergies, statedAllergies } from "../../lib/genie/allergy";

describe("allergies said in Devanagari", () => {
  it.each([
    ["मुझे मूंगफली से एलर्जी है", ["peanut"]],
    ["मुझे दूध से एलर्जी है।", ["dairy"]],
    ["मुझे काजू और बादाम से अलर्जी है", ["tree_nut"]],
    ["अंडे से एलर्जी है मुझे", ["egg"]],
    ["मुझे peanuts से एलर्जी है", ["peanut"]],
  ])("reads %s", (message, allergens) => {
    expect(statedAllergies(message)).toMatchObject({ allergens, unclear: null });
  });

  it("reads 'without' and any spelling of allergy", () => {
    expect(statedAllergies("बिना मूंगफली के कुछ मंगवा दो").allergens).toEqual(["peanut"]);
    for (const word of ["एलर्जी", "अलर्जी", "ऎलर्जि", "एलरजी", "एलर्ज़ी"]) {
      expect(statedAllergies(`मुझे काजू से ${word} है`), word).toMatchObject({ allergens: ["tree_nut"], unclear: null });
      expect(statedAllergies(`मुझे करेले से ${word} है`).unclear, word).not.toBeNull();
    }
  });

  it("blocks and asks when the food cannot be read", () => {
    expect(statedAllergies("मुझे करेले से एलर्जी है").unclear).not.toBeNull();
    // One food read, one not: still open, or the second would slip through.
    expect(statedAllergies("करेले और मूंगफली से एलर्जी")).toMatchObject({ allergens: ["peanut"], unclear: [] });
    expect(statedAllergies("मुझे एलर्जी है मूंगफली से").unclear).not.toBeNull();
  });

  it("takes the answer in Devanagari too", () => {
    expect(readAllergies(["मुझे करेले से एलर्जी है", "मूंगफली से"])).toMatchObject({ allergens: ["peanut"], unclear: null });
    expect(readAllergies(["मुझे करेले से एलर्जी है", "कोई नहीं"]).unclear).toBeNull();
  });

  it("does not see an allergy where there is none", () => {
    expect(statedAllergies("कुछ मीठा मंगवा दो")).toEqual({ allergens: [], unknown: [], unclear: null });
    expect(statedAllergies("मुझे कोई एलर्जी नहीं है")).toEqual({ allergens: [], unknown: [], unclear: null });
  });

  it("accepts a spoken Hindi yes and nothing longer that changes its meaning", () => {
    expect(isAffirmative("हाँ")).toBe(true);
    expect(isAffirmative("हाँ पर एक और")).toBe(false);
    expect(isAffirmative("नहीं")).toBe(false);
  });
});
