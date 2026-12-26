/**
 * Allergies typed into the chat. The profile is what the tools enforce; this adds to it for one chat,
 * so "I'm allergic to peanuts" is held in code too. It can only block more, never less.
 *
 * A food counts by where it stands, next to the words that say "allergy". A dish named elsewhere in the
 * same message is an order, not an allergy.
 */
import { ALLERGEN_WORDS, normalizeAllergens } from "../domain/normalize";
import type { Allergen } from "../domain/vocab";
import { avoidedFoods, rejectedAllergens, sameFood, saysItIsAllergy, startsWithYes } from "./avoid";
import { hasUnmapped, toLatin } from "./devanagari";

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

const clean = (message: string) => toLatin(message).toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();

/** A food this file has a name for. Anything else after "allergic to" may not be a food at all. */
const isListed = (term: string) => new RegExp(`^(?:${FOOD})$`).test(term);

/** Someone speaking about an allergy, not asking what the app knows about allergies. */
const MENTION = /(?:\b(?:i|i['’]?m|i['’]ve|we|mujhe|mera|meri|mere|my|hamein|humein)\b[^.!?;\n]{0,40}(?:allerg|intoleran))|\b(?:allergic|intolerant)\b|allerg(?:y|ies) (?:hai|h\b|to\b)|(?:allerg(?:y|ies)|intolerance) ?:/;
/** "no allergies", "I'm not allergic", "koi allergy nahi". */
const DENIED = /(?:\b(?:no|not|never|koi)\b|n['’]t\b)[^.!?;\n]{0,20}(?:allerg|intoleran)|(?:allerg\w*|intoleran\w*) (?:nahi|nahin)\b|\ballergy free\b|(?:allergic|allergy) to (?:nothing|none)\b/;

export interface Stated {
  allergens: Allergen[];
  /** Named foods that no dish is labelled for. They block every dish. */
  unknown: string[];
  /** Set when an allergy was mentioned that could not be read. Holds the words that were not recognised. */
  unclear: string[] | null;
  /** Foods the user does not want, not known to be an allergy. They block nothing. */
  avoid?: string[];
  /** Foods the latest message added to that list: ask once whether they are an allergy. */
  ask?: string[];
}

export function statedAllergies(message: string): Stated {
  const text = clean(message);
  const terms = [
    ...[...text.matchAll(BEFORE)].flatMap((m) => split(m[1]!)),
    ...[...text.matchAll(AFTER_TO)].flatMap((m) => (NEGATED.test(text.slice(0, m.index)) ? [] : listed(m[1]!, true))),
    ...[...text.matchAll(AFTER_IS)].flatMap((m) => listed(m[1]!, false)),
  ];
  const without = new RegExp(`(?:\\bno|\\bwithout) (${NAMES})(?:e?s)?\\b|\\b(${NAMES})(?:e?s)? free\\b`, "g");
  for (const m of text.matchAll(without)) terms.push(m[1] ?? m[2]!);
  terms.push(...rejectedAllergens(message));
  const { allergens, unknown } = normalizeAllergens(terms);
  const named = unknown.filter(isListed);
  const unrecognised = unknown.filter((u) => !isListed(u));
  const unread = allergens.length === 0 && named.length === 0 && MENTION.test(text) && !DENIED.test(text);
  // A Hindi word nobody mapped may be the food itself, even when another food in the message was read.
  const partRead = hasUnmapped(text) && /allerg/.test(text) && !DENIED.test(text);
  return { allergens, unknown: named, unclear: unrecognised.length > 0 ? unrecognised : unread || partRead ? [] : null };
}

/** Words that can surround the food in a short answer to "which food?". */
const ANSWER_FILLER = new Set(("i am im i'm i’m allergic allergy to it is its it's only just the a an my have got " +
  "hai he se ko mujhe wali wala please thanks").split(" "));
const NOTHING = /^(?:no(?:ne|thing| allerg\w*)?|nahi+|koi nahi+|koi bhi nahi+)[.! ]*$/;

/** What a reply to "which food?" says: foods, "none", or null if it is not an answer. */
function answer(message: string, asked: string[]): { allergens: Allergen[]; unknown: string[] } | null {
  const text = clean(message);
  if (NOTHING.test(text)) return { allergens: [], unknown: [] };
  const items = text.replace(/[.!?]+$/, "").split(new RegExp(`${JOIN}|,`))
    .map((item) => item.split(" ").filter((w) => w && !ANSWER_FILLER.has(w)).join(" ")).filter(Boolean);
  // Saying an unrecognised word again confirms that it is the allergen.
  if (items.length === 0 || !items.every((i) => isListed(i) || asked.includes(i))) return null;
  const { allergens, unknown } = normalizeAllergens(items);
  return { allergens, unknown };
}

/**
 * Everything a chat's user messages say about allergies, oldest first. An unreadable mention stays open
 * until a later message answers it. `onProfile` lets "my allergy" mean the ones already saved. An empty
 * string holds the place of a button press, so that only the very next message answers a question.
 */
export function readAllergies(messages: string[], onProfile = false): Stated {
  const allergens = new Set<Allergen>();
  const unknown = new Set<string>();
  const avoid = new Set<string>();
  const seen = new Set<string>();
  let unclear: string[] | null = null;
  let asked: string[] = [];
  const take = (found: { allergens: Allergen[]; unknown: string[] }) => {
    found.allergens.forEach((a) => allergens.add(a));
    found.unknown.forEach((u) => unknown.add(u));
  };
  for (const message of messages) {
    let said = statedAllergies(message);
    // A yes to "is it an allergy?" states one. A message naming only some other allergy is read as usual.
    const askedWords = asked.flatMap((food) => [food, ...food.split(" ")]);
    // Words the reader could not place are fine if they are just the foods asked about, said again.
    const aboutAsked = (said.unclear ?? []).every((word) => askedWords.some((food) => sameFood(food, word)));
    const namesAnother = said.allergens.length + said.unknown.length > 0;
    if (asked.length > 0 && aboutAsked && (!namesAnother || startsWithYes(message)) && saysItIsAllergy(message)) {
      take(normalizeAllergens(asked));
      asked.forEach((food) => avoid.delete(food));
      said = { ...said, unclear: null };
    }
    asked = [];
    take(said);
    const reply = unclear ? answer(message, unclear) : null;
    if (reply) {
      take(reply);
      unclear = null;
    } else if (said.unclear) {
      const meansProfile = onProfile && said.unclear.length === 0 && /\bmy allerg/.test(clean(message));
      if (!meansProfile) unclear = said.unclear;
    } else if (unclear && (said.allergens.length > 0 || said.unknown.length > 0 || DENIED.test(clean(message)))) {
      unclear = null;
    }
    // While another allergy question is open, that one is asked first.
    if (unclear) continue;
    asked = avoidedFoods(message).filter((food) => ![...seen, ...unknown].some((old) => sameFood(old, food)));
    asked.forEach((food) => {
      seen.add(food);
      avoid.add(food);
    });
  }
  return {
    allergens: [...allergens].sort(), unknown: [...unknown].sort(), unclear,
    ...(avoid.size > 0 && { avoid: [...avoid] }), ...(asked.length > 0 && { ask: asked }),
  };
}
