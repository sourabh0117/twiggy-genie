import { describe, expect, it } from "vitest";
import { isAffirmative } from "../../lib/genie/affirm";

describe("isAffirmative", () => {
  it.each([
    "yes", "Yes!", "yes please", "yeah go ahead", "ok", "okay place it", "confirm", "Confirm the order",
    "place the order", "go ahead", "sure, do it", "haan", "haan kar do", "Haan, kar do bhai", "haan ji order kar do",
    "theek hai", "ok kardo", "kar do", "yes, place the order now", "हाँ", "yes do it", "de do haan", "ok 👍",
  ])("accepts %j", (text) => expect(isAffirmative(text)).toBe(true));

  it.each([
    "no", "No.", "wait", "ok wait", "yes but make it three", "yes, but not yet", "haan lekin do kar do", "do kar do",
    "nahi", "mat karo", "haan mat karo", "theek nahi hai", "don't", "do not order", "don't place it",
    "order now, don't ask me", "cancel", "yes cancel it", "place order?", "ok?", "is it ok", "thanks",
    "make it three", "2 kar do", "ek aur kar do", "no, yes", "yes and add a naan", "change it", "",
    "do order kar do", "haan do de do", "haan do", "do", "ok 👎", "yes ❌", "ha ha", "ok \u{1F621}",
    "yes yes yes yes yes yes yes yes yes yes yes",
  ])("rejects %j", (text) => expect(isAffirmative(text)).toBe(false));
});
