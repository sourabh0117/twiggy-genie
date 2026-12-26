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
  // A question ("place order?") is not agreement.
  if (/[?？]/.test(message)) return false;
  const words = message.normalize("NFC").toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}'’\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 10) return false;
  if (!words.every((w) => AGREE.has(w) || FILLER.has(w))) return false;
  const text = words.join(" ");
  // "do kar do" is Hinglish for "make it two".
  if (/\bdo (kar|karo|karde|kardo)\b/.test(text)) return false;
  return words.some((w) => AGREE.has(w)) || PHRASE.test(text);
}
