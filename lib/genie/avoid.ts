/**
 * "bina karela": something the user does not want, that no dish label can answer for. It must not pass
 * unnoticed. It blocks nothing by itself: Genie asks once whether it is an allergy.
 *
 * Any word after "no", "without" or "bina" counts unless it is a dish word, an allergen the reader
 * already holds, or an ordinary non-food word. A word missing from that last list only costs a question.
 */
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
  रुके रुकावट देर पूछे बताए सोचे दिक्कत परेशानी किए किया झंझट बात
`);
/** Stepped over: "without any karela", "no more onion". */
const MODIFIERS = set("any extra added the a an more kisi koi bhi किसी");
const JOINS = set("and or nor aur ya & ,");
const ING_FOODS = set("pudding seasoning dressing topping frosting icing filling stuffing");

const forms = (w: string) => [w, w.replace(/ies$/, "y"), w.replace(/es$/, ""), w.replace(/s$/, "")];
const among = (words: Set<string>, w: string) => forms(w).some((f) => words.has(f));
const isFood = (w: string | undefined): w is string =>
  w !== undefined && /^\p{L}/u.test(w) && !NOT_FOOD.has(w) && !JOINS.has(w) && !["no", "without", "bina"].includes(w) &&
  !(w.length > 4 && w.endsWith("ing") && !ING_FOODS.has(w));

export function avoidedFoods(message: string): string[] {
  const tokens = toLatin(message).toLowerCase().replace(/[_-]+/g, " ").match(/[\p{L}\p{M}'’]+|[0-9]+|[,&.!?;:]/gu) ?? [];
  const found = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    if (!["no", "without", "bina"].includes(tokens[i]!)) continue;
    let at = i + 1;
    while (at < tokens.length) {
      while (MODIFIERS.has(tokens[at] ?? "")) at++;
      const first = tokens[at];
      if (!isFood(first)) break;
      // A dish named after "no" is a choice of dish, and a held allergen is already dealt with.
      const settled = (w: string) => among(DISH_WORDS, w) || among(HELD, w);
      // "bitter gourd" is one food; in "karela dosa" the dish name is not part of it.
      const next = tokens[at + 1];
      const second = !settled(first) && isFood(next) && !MODIFIERS.has(next) && !settled(next) ? next : undefined;
      const words = second ? [first, second] : [first];
      at += words.length;
      if (!settled(first)) found.add(words.join(" "));
      if (!JOINS.has(tokens[at] ?? "")) break;
      at++;
    }
  }
  return [...found];
}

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
