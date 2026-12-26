/**
 * Reads a free-text search such as "spicy chinese noodles". Words that name a diet, spice level,
 * cuisine or course become filters; every other word has to be found in a name. Unknown words are
 * never dropped, so a dish that does not exist stays not found.
 */

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** "biryanis" matches "biryani"; "7" does not match "17". */
function hasWord(haystack: string[], token: string): boolean {
  if (/^\d+$/.test(token)) return haystack.includes(token);
  const forms = [token, token.replace(/ies$/, "y"), token.replace(/es$/, ""), token.replace(/s$/, "")];
  return haystack.some((w) => forms.some((f) => f.length > 1 && w.startsWith(f)));
}

export function matchesWords(tokens: string[], text: string): boolean {
  const haystack = words(text);
  return tokens.every((t) => hasWord(haystack, t));
}

export interface QueryDish {
  name: string;
  vegType: string | null;
  jainFriendly: boolean | null;
  spiceLevel: number;
}

export interface QueryFilter {
  /** The words the user typed that this filter came from. */
  said: string;
  means: string;
  /** Set when the words name a kind of restaurant. */
  cuisine?: string;
  test: (dish: QueryDish, cuisine: string) => boolean;
}

export const SPICY_FROM = 3;
export const MILD_UP_TO = 2;

/** No dish in the data is labelled by course, so this is our judgement and results say so. */
const STARTERS = ["chilli paneer", "veg manchurian", "medu vada", "sprouts chaat", "bhel puri", "pani puri", "fish fry"];
const baseName = (name: string) => name.toLowerCase().replace(/\s*\((combo|large|regular|special)\)$/, "");

const spiceFrom = (min: number) => ({ means: `spice level ${min} or more`, test: (d: QueryDish) => d.spiceLevel >= min });
const mild = { means: `spice level ${MILD_UP_TO} or less`, test: (d: QueryDish) => d.spiceLevel <= MILD_UP_TO };
const cuisine = (name: string) => ({
  cuisine: name,
  means: `${name} restaurants`,
  test: (_: QueryDish, c: string) => c === name,
});
const veg = { means: "vegetarian dishes", test: (d: QueryDish) => d.vegType === "veg" };
const nonveg = { means: "non-vegetarian dishes", test: (d: QueryDish) => d.vegType === "nonveg" };
const starter = { means: "starters", test: (d: QueryDish) => STARTERS.includes(baseName(d.name)) };

// Checked in this order, so longer phrases win: "not spicy" before "spicy", "non veg" before "veg".
// "biryani" is left out although it is a cuisine: it is first of all a dish name.
const PHRASES: [string, Omit<QueryFilter, "said">][] = [
  ...["not too spicy", "not very spicy", "not spicy", "less spicy", "non spicy", "no spice", "mild"]
    .map((p) => [p, mild] as [string, typeof mild]),
  ["very spicy", spiceFrom(4)], ["extra spicy", spiceFrom(4)], ["spicy", spiceFrom(SPICY_FROM)],
  ["non vegetarian", nonveg], ["non veg", nonveg], ["nonveg", nonveg],
  ["pure veg", veg], ["vegetarian", veg], ["veg", veg],
  ["jain", { means: "Jain-friendly dishes", test: (d) => d.vegType === "veg" && d.jainFriendly === true }],
  ["eggetarian", { means: "vegetarian or egg dishes", test: (d) => d.vegType === "veg" || d.vegType === "egg" }],
  ["south indian", cuisine("South Indian")], ["north indian", cuisine("North Indian")],
  ["street food", cuisine("Street Food")], ["sea food", cuisine("Seafood")], ["seafood", cuisine("Seafood")],
  ["chinese", cuisine("Chinese")], ["healthy", cuisine("Healthy")],
  ["desserts", cuisine("Desserts")], ["dessert", cuisine("Desserts")],
  ["starters", starter], ["starter", starter], ["appetizers", starter], ["appetizer", starter],
];

const FILLER = new Set(["a", "an", "the", "some", "something", "any", "food", "dish", "dishes", "please", "and", "with"]);

export function parseQuery(query: string) {
  const typed = words(query);
  let rest = ` ${typed.join(" ")} `;
  const filters: QueryFilter[] = [];
  for (const [phrase, filter] of PHRASES) {
    if (!rest.includes(` ${phrase} `)) continue;
    rest = rest.replace(` ${phrase} `, " ");
    filters.push({ said: phrase, ...filter });
  }
  return {
    typed,
    filters,
    text: rest.split(" ").filter((w) => w && !FILLER.has(w)),
    usesStarterList: filters.some((f) => f.means === starter.means),
  };
}
