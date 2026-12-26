/**
 * Allergies typed into the chat. The profile is what the tools enforce; this adds to it for one chat,
 * so "I'm allergic to peanuts" is held in code too. It can only block more, never less.
 *
 * A food counts by where it stands, next to the words that say "allergy". A dish named elsewhere in the
 * same message is an order, not an allergy.
 */
import { ALLERGEN_WORDS, normalizeAllergens } from "../domain/normalize";
import type { Allergen } from "../domain/vocab";

const KNOWN = [...Object.values(ALLERGEN_WORDS).flat(), "nut", "seafood"];
/** Common allergies that no dish is labelled for. Naming one blocks every dish, as on the profile. */
const UNLABELLED = (
  "sesame til fish machli mustard sarson kiwi mango banana strawberry pineapple coconut apple orange citrus " +
  "corn maize onion garlic tomato brinjal potato spinach capsicum mushroom chickpea chana lentil dal rice " +
  "chicken mutton beef pork meat chocolate honey sulphite msg"
).split(" ");
/** Without the word "allergy", only an allergen's own name counts: "no paneer" is a choice of dish. */
const NAMES = "peanut|groundnut|nut|tree nut|dairy|milk|lactose|gluten|egg|soy|soya|shellfish|seafood|moongphali|mungfali";
const NOT_A_FOOD = new Set((
  "a an the any some my food severe serious bad mild strong kind of very all both certain many these those it them " +
  "this that please thanks thank you ok okay so too " +
  "anything everything something nothing none really actually only also now today tonight urgent food breakfast lunch " +
  "dinner help hurry hungry jaldi bhai yaar ji hai bro dude man sir pls plz thx hmm"
).split(" "));

const alternatives = (words: string[]) => [...words].sort((a, b) => b.length - a.length).join("|");
const FOOD = `(?:${alternatives([...KNOWN, ...UNLABELLED])})(?:e?s)?`;
const JOIN = "(?: ?, ?(?:and )?| and | aur | or | & )";
const FOOD_LIST = `${FOOD}(?:${JOIN}${FOOD})*`;
const WHOLE_FOOD = new RegExp(`^(?:${FOOD})$`);
const STARTS_WITH_FOOD = new RegExp(`^(?:${FOOD})(?![a-z])`);

/** "peanuts and sesame allergy", "peanut se mujhe allergy", "lactose intolerant". */
const BEFORE = new RegExp(`(?<![a-z])(${FOOD_LIST}) (?:se |ki |ka )?(?:mujhe )?(?:allerg|intoleran)`, "g");
/** "allergic to X, Y": whatever comes first is the allergen, known or not. */
const AFTER_TO = /(?:allergic|allergy|allergies|intolerant) to ((?:(?! but | lekin )[^.!?;:\n])+)/g;
/** "my allergies are X, Y": only foods we recognise. */
const AFTER_IS = /(?:allergy|allergies) ?(?:is |are |: ?|- ?)([^.!?;\n]+)/g;

/** "not allergic to", "don't have an allergy to". */
const NEGATED = /(?:\bnot|n['’]t|\bno|\bnever)(?: (?:actually|really|have|having|got|any|an|a))* ?$/;

const split = (list: string) => list.split(new RegExp(JOIN)).map((item) => item.trim().replace(/( (please|too|also|so))+$/, ""));

/** The items of a list that starts an allergy phrase, up to the first thing that is not a food. */
function listed(list: string, firstMayBeUnknown: boolean): string[] {
  const found: string[] = [];
  for (const [i, item] of split(list).entries()) {
    const food = item.match(STARTS_WITH_FOOD)?.[0];
    if (i === 0 && food) found.push(food);
    else if (i === 0 && firstMayBeUnknown) {
      const word = item.split(" ").find((w) => w && !NOT_A_FOOD.has(w));
      if (word) found.push(item.split(" ").find((w) => WHOLE_FOOD.test(w)) ?? word);
    } else if (WHOLE_FOOD.test(item) || (firstMayBeUnknown && /^[a-z]+$/.test(item) && !NOT_A_FOOD.has(item))) found.push(item);
    else break;
  }
  return found;
}

export function statedAllergies(message: string): { allergens: Allergen[]; unknown: string[] } {
  const text = message.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  const terms = [
    ...[...text.matchAll(BEFORE)].flatMap((m) => split(m[1]!)),
    ...[...text.matchAll(AFTER_TO)].flatMap((m) => (NEGATED.test(text.slice(0, m.index)) ? [] : listed(m[1]!, true))),
    ...[...text.matchAll(AFTER_IS)].flatMap((m) => listed(m[1]!, false)),
  ];
  const without = new RegExp(`(?:\\bno|\\bwithout|\\bbina) (${NAMES})(?:e?s)?\\b|\\b(${NAMES})(?:e?s)? free\\b`, "g");
  for (const m of text.matchAll(without)) terms.push(m[1] ?? m[2]!);
  return normalizeAllergens(terms);
}
