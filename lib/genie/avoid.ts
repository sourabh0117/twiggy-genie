/**
 * "bina karela", "karele ke bina": something the user does not want. It must not pass unnoticed.
 * A food that stands for a known allergen is held like any stated allergy. One that no dish label can
 * answer for blocks nothing by itself: Genie asks once whether it is an allergy.
 *
 * A word after "no", "without", "bina" or "bagair", or before "ke bina", "nahi chahiye" or "mat daalna",
 * counts unless it is a dish word or an ordinary non-food word. A word missing from that last list only
 * costs a question.
 */
import { normalizeAllergens } from "../domain/normalize";
import { toLatin } from "./devanagari";

const set = (words: string) => new Set(words.normalize("NFC").split(/\s+/).filter(Boolean));

/** Every word of every dish name in the catalogue (a test checks none is missing). */
export const DISH_WORDS = set(`
  aloo paratha bhel puri butter chicken chettinad kathi roll chilli paneer chocolate brownie chole bhature
  crab masala dabeli dal makhani egg biryani fried rice fish fry fruit custard grilled bowl gulab jamun
  hyderabadi idli sambar jeera kadai kung pao lemon dosa medu vada millet khichdi mutton mysore tikka salad
  pani pav bhaji peanut chikki prawn curry quinoa rasmalai rava upma rogan josh schezwan sprouts chaat veg
  dum hakka noodles manchurian thali
`);

/** Already held as allergens by the allergy reader's own "no X" rule. */
const HELD = set("peanut groundnut nut tree dairy milk lactose gluten egg soy soya shellfish seafood moongphali mungfali");

/** Words that follow "no", "without" or "bina" and are not food. */
const NOT_FOOD = set(`
  a an and any at all also or of for to in on with the this that these those it its it's i you we me my your
  he she they is are was am be not do does don't dont so too then than but if
  problem problems issue issues worries worry need thanks thank idea rush hurry wait delay longer one way matter
  other thing things confirmation confirm change changes order orders delivery fee fees charge charges cash money
  restriction restrictions preference preferences allergy allergies allergic intolerance fuss doubt stress bother
  chance offense offence limit budget matter sorry worry question questions
  actually really seriously definitely basically honestly literally obviously instead again wrong right good fine nope cool great
  spice spices spicy mild teekha tikha meetha mitha sweet non nonveg vegetarian vegan jain
  make add give get send bring show want wanna call cancel remove try keep tell check ask just only please pls plz
  ok okay yes sure dinner lunch breakfast meal meals food foods dish dishes restaurant item items
  today tonight now abhi jaldi kal aaj something anything nothing everything surprise less more kam zyada thoda
  ek do teen two three four five sir bro yaar bhai ji hai hain ho ka ki ke ko se wala wali wale
  ruke rukavat rukawat puche pooche puchhe bataye batae soche der deri dikkat pareshani jhanjhat tension shak
  baat kiye kiya karna kare karo kar koi kisi kuch bhi mangwa mangao chahiye khana mere mera meri mujhe
  under below within above around from by light leave stop let's swap time big deal particular specific nahi nahin mat rehne cutlery
  bhej bhejo bhejna bhejiye dena dijiye lao laga lagana banao bana bol bolo uske uski iske unke inke tere ab aisa isme usme ismein usmein ye yeh woh wo vo humein mein me hi aur
  thanda garam itna utna mehnga mahanga sasta bahut isse usse paise wapas plate half full quantity dusra doosra pehle dobara phir fir sab itne
  इतना इतनी ठंडा गरम महंगा सस्ता ज़्यादा ज्यादा पैसे
  bas haan hume hamein humko mujhko mereko usko
  बस हाँ हां हमें हमको मुझको मेरेको उसको
  रुके रुकावट देर पूछे बताए सोचे दिक्कत परेशानी किए किया झंझट बात
`);
/** Stepped over: "without any karela", "no more onion". */
const MODIFIERS = set("any extra added the a an more kisi koi bhi किसी");
const JOINS = set("and or nor aur ya & ,");
const ING_FOODS = set("pudding seasoning dressing topping frosting icing filling stuffing");

/** The word and the forms it may be an ending of: karele/karela, badamon/badam, moongphaliyon/moongphali. */
const candidates = (w: string) => [
  w, w.replace(/ies$/, "y"), w.replace(/es$/, ""), w.replace(/s$/, ""), w.replace(/e$/, "a"), w.replace(/on$/, ""),
  w.replace(/iy[oa]n$/, "i"), w.replace(/े$/, "ा"), w.replace(/ों$/, ""), w.replace(/ियों$/, "ी"),
];
const among = (words: Set<string>, w: string) => candidates(w).some((c) => words.has(c));
/** Are two words forms of one food? */
export const sameFood = (a: string, b: string) => candidates(a).some((c) => candidates(b).includes(c));
/** The form of a word that names a known allergen, if any does. */
const allergenIn = (w: string) => candidates(w).map(toLatin).find((c) => c.length > 2 && normalizeAllergens([c]).allergens.length > 0);

const isFood = (w: string | undefined): w is string =>
  w !== undefined && /^\p{L}/u.test(w) && !NOT_FOOD.has(w) && !JOINS.has(w) && !["no", "without", "bina", "bagair", "baghair"].includes(w) &&
  !(w.length > 4 && w.endsWith("ing") && !ING_FOODS.has(w));

const BEFORE_FOOD = new Set(["no", "without", "bina", "bagair", "baghair"]);
const OF = new Set(["ke", "ki", "ka"]);
const PUT_IN = new Set("daal daalna dalna daalo dalo daalen dalen daaliye daliye dalana dalwana".split(" "));
const EMPHASIS = new Set("bilkul bhi to toh ji please pls plz zara bhai yaar".split(" "));
/** "der kiye bina", "bina" after one of these is about the verb, not about the food that follows. */
const DONE_WITHOUT = set("kiye kiya ruke puche pooche puchhe bataye batae soche bole किए किये रुके पूछे बताए सोचे बोले");
/** Words that make one food of the word after them when the food comes first: "bitter gourd ke bina". */
const PART_OF_NAME = new Set("bitter lady bottle spring green red black white sweet tree ground cold".split(" "));

interface Found { ask: Set<string>; held: Set<string> }

/** Sorts one named food: held as an allergen, a choice of dish (nothing to do), or to be asked about. */
function sort(words: string[], found: Found) {
  // A listed two-word allergen ("tree nuts", "peanut butter") is read whole, before either word.
  const phrase = words.length > 1 ? allergenIn(words.join(" ")) : undefined;
  const held = words.find((w) => among(HELD, w) && allergenIn(w));
  if (phrase) found.held.add(phrase);
  else if (held) found.held.add(allergenIn(held)!);
  else if (words.some((w) => among(DISH_WORDS, w) || among(HELD, w))) return;
  else if (words.some(allergenIn)) words.forEach((w) => { const a = allergenIn(w); if (a) found.held.add(a); });
  else found.ask.add(words.join(" "));
}
const settled = (w: string) => among(DISH_WORDS, w) || among(HELD, w) || allergenIn(w) !== undefined;

/** The food comes first: walks back from the words that reject it. Returns whether it named anything. */
function backwards(tokens: string[], end: number, found: Found): boolean {
  let at = end;
  while (EMPHASIS.has(tokens[at] ?? "")) at--;
  let named = false;
  while (at >= 0 && isFood(tokens[at])) {
    const word = tokens[at]!;
    const before = tokens[at - 1] ?? "";
    const phrase = isFood(before) ? allergenIn(`${before} ${word}`) : undefined;
    // "cashew paste", "soy sauce": the allergen is the word in front. "egg biryani" is a dish.
    const carried = !among(DISH_WORDS, word) && !allergenIn(word) && isFood(before) ? allergenIn(before) : undefined;
    const paired = PART_OF_NAME.has(before);
    let used = 1;
    if (phrase ?? carried) {
      found.held.add((phrase ?? carried)!);
      used = 2;
    } else {
      sort(paired ? [before, word] : [word], found);
      if (paired) used = 2;
    }
    named = true;
    at -= used;
    if (!JOINS.has(tokens[at] ?? "")) break;
    at--;
  }
  return named;
}

function forwards(tokens: string[], start: number, found: Found) {
  let at = start;
  let joined = false;
  while (at < tokens.length) {
    while (MODIFIERS.has(tokens[at] ?? "")) at++;
    const first = tokens[at];
    if (!isFood(first)) return;
    const next = tokens[at + 1];
    // "no onion, egg biryani please": after a join, a word followed by a dish word begins an order.
    if (joined && among(DISH_WORDS, next ?? "")) return;
    // "bitter gourd" and "tree nuts" are one food; in "karela dosa" the dish name is its own.
    const second = isFood(next) && !MODIFIERS.has(next) &&
      (allergenIn(`${first} ${next}`) !== undefined || (!settled(first) && !settled(next))) ? next : undefined;
    sort(second ? [first, second] : [first], found);
    at += second ? 2 : 1;
    if (!JOINS.has(tokens[at] ?? "")) return;
    joined = true;
    at++;
  }
}

function read(message: string): Found {
  const tokens = toLatin(message).toLowerCase().replace(/[_-]+/g, " ").match(/[\p{L}\p{M}'’]+|[0-9]+|[,&.!?;:]/gu) ?? [];
  const found: Found = { ask: new Set(), held: new Set() };
  tokens.forEach((word, i) => {
    const next = tokens[i + 1] ?? "";
    if ((word === "nahi" || word === "nahin") && /^cha(hi|i)y?e$/.test(next)) backwards(tokens, i - 1, found);
    else if (word === "mat" && PUT_IN.has(next)) backwards(tokens, i - 1, found);
    else if (BEFORE_FOOD.has(word)) {
      // "X ke bina" points back; only if nothing is there does it point forward.
      if (word !== "no" && word !== "without") {
        if (DONE_WITHOUT.has(tokens[i - 1] ?? "")) return;
        if (OF.has(tokens[i - 1] ?? "") && backwards(tokens, i - 2, found)) return;
      }
      forwards(tokens, i + 1, found);
    }
  });
  return found;
}

/** Foods the user does not want that no label can answer for. */
export const avoidedFoods = (message: string): string[] => [...read(message).ask];
/** Foods the user does not want that are a known allergen, as words the allergen list understands. */
export const rejectedAllergens = (message: string): string[] => [...read(message).held];

const YES = set("yes yeah yep yup ya haan han ha haanji hanji हाँ हां");
/** "not an allergy", "no allergy", "allergy nahi". "Not a preference" is not a denial of the allergy. */
const DENIES_ALLERGY = /(?:(?:\bnot|n['’]t|\bno|\bnever)(?: (?:really|actually|a|an|any))* (?:allerg|intoleran))|(?:(?:allerg|intoleran)\S* (?:nahi|nahin|नहीं))/;
const ONLY_AVOID = /(?:^|\s)(?:no|not|nahi+|nahin|avoid|just|bas|prefer\w*|pasand|नहीं)(?=\s|[,.!?]|$)/;

/** Does a reply begin with yes? "ji haan" and "haan ji" both do. */
export function startsWithYes(reply: string): boolean {
  const words = toLatin(reply).toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  const [first, second] = words;
  return YES.has(first ?? "") || (["ji", "जी"].includes(first ?? "") && YES.has(second ?? ""));
}

/**
 * A reply to "is it an allergy?" that says it is. Denying the allergy wins, then any mention of one,
 * then a plain yes that does not go on to say only avoid it.
 */
export function saysItIsAllergy(reply: string): boolean {
  const text = toLatin(reply).toLowerCase().trim();
  if (DENIES_ALLERGY.test(text)) return false;
  if (/allerg|intoleran/.test(text)) return true;
  // A yes that goes on to "I can't eat it" has a negation but still means yes.
  return startsWithYes(reply) && !ONLY_AVOID.test(text);
}
