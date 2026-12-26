/**
 * Does this whole message agree to place the order? Every word must be known, so anything extra
 * ("yes but make it two", "no", "wait", "ok, don't") fails closed and the user is simply asked again.
 */
const FILLER = new Set([
  "a", "the", "this", "that", "it", "my", "order", "please", "pls", "plz", "now", "go", "ahead", "do", "then",
  "bhai", "yaar", "ji", "hai", "hain", "isko", "ise", "yeh", "ye", "abhi", "kar", "karo", "karde", "kardo",
  "de", "dena", "dijiye", "dijie", "lo", "place", "thanks", "thank", "you", "looks", "good", "great", "perfect",
]);
const AGREE = new Set([
  "yes", "yeah", "yep", "yup", "ya", "sure", "ok", "okay", "confirm", "confirmed", "proceed",
  "haan", "han", "ha", "haa", "haanji", "hanji", "theek", "thik", "thike", "sahi", "bilkul", "chalega",
  "हाँ", "हां", "ठीक", "है", "जी",
]);
/** Phrases that agree without any word from AGREE. */
const PHRASE = /\b(go ahead|place (it|the order|this order|my order|order)|kar (do|de|dijiye)|order (kar|karo|kardo|karde)|kardo|karde|do it|looks good)\b/;

export function isAffirmative(message: string): boolean {
  // Only plain punctuation and a thumbs up may be dropped. A question mark or any other symbol
  // ("ok 👎", "yes ❌") could change the meaning, so it fails.
  const plain = message.normalize("NFC").toLowerCase().replace(/👍[\u{1F3FB}-\u{1F3FF}]?|[.,!;:'’"-]/gu, " ");
  if (/[^\p{L}\p{M}\p{N}\s]/u.test(plain)) return false;
  const words = plain.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 10) return false;
  if (!words.every((w) => AGREE.has(w) || FILLER.has(w))) return false;
  const text = words.join(" ");
  // "do" is also Hindi for "two". It only passes as the verb: "kar do", "de do", or English "do it".
  const counts = words.some((w, i) =>
    w === "do" && !["kar", "de"].includes(words[i - 1] ?? "") && !["it", "this", "that"].includes(words[i + 1] ?? ""));
  if (counts) return false;
  if (words.filter((w) => w === "ha").length > 1) return false; // laughter
  return words.some((w) => AGREE.has(w)) || PHRASE.test(text);
}
