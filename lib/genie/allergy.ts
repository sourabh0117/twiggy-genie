/**
 * Allergies typed into the chat. The profile is what the tools enforce; this adds to it for one chat,
 * so "I'm allergic to peanuts" is held in code too. It can only block more, never less.
 */
import { ALLERGEN_WORDS, normalizeAllergens } from "../domain/normalize";
import type { Allergen } from "../domain/vocab";

const KNOWN = Object.values(ALLERGEN_WORDS).flat().concat("nut");
/** Without the word "allergy", only an allergen's own name counts: "no paneer" is a choice of dish. */
const NAMES = "peanut|groundnut|nut|tree nut|dairy|milk|lactose|gluten|egg|soy|soya|shellfish|seafood|moongphali|mungfali";
const NOT_A_FOOD = new Set((
  "a an the my food some any have has had having got no not is am are i im me mujhe mera meri hum ko se ki ka hai " +
  "koi kuch severe serious bad mild strong kind of with and or also this that very due please it them these those " +
  "anything everything something allergy allergies allergic"
).split(" "));

const hasWord = (text: string, word: string) => new RegExp(`(^|[^a-z])${word}(e?s)?([^a-z]|$)`).test(text);

export function statedAllergies(message: string): { allergens: Allergen[]; unknown: string[] } {
  const text = message.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  const terms: string[] = [];
  if (/allerg|intoleran|एलर्जी/.test(text)) {
    terms.push(...KNOWN.filter((w) => hasWord(text, w)));
    if (hasWord(text, "seafood")) terms.push("seafood");
    // Foods we cannot check, named right next to the word. These block every dish, as on the profile.
    const named = [
      ...[...text.matchAll(/(?:allergic|allergy|intolerant) to ([a-z ,]+)/g)].flatMap((m) => m[1]!.split(/,| and | aur | or /)),
      ...[...text.matchAll(/([a-z]+) (?:se |ki )?(?:allergy|intolerance)/g)].map((m) => m[1]!),
    ];
    for (const phrase of named) {
      const word = phrase.trim().split(" ")[0]!;
      if (word && !NOT_A_FOOD.has(word) && !KNOWN.some((k) => hasWord(phrase, k)) && word !== "seafood") terms.push(word);
    }
  } else {
    const without = new RegExp(`(?:\\bno|\\bwithout|\\bbina) (${NAMES})(?:e?s)?\\b|\\b(${NAMES})(?:e?s)? free\\b`, "g");
    for (const m of text.matchAll(without)) terms.push(m[1] ?? m[2]!);
  }
  return normalizeAllergens(terms);
}
