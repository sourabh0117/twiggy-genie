/**
 * Spoken Hindi arrives in Devanagari, and the allergy reader reads Latin letters. This rewrites the
 * words that reader needs. Anything left in Devanagari is a word nobody mapped, and an allergy message
 * with such a word in it is treated as unreadable, which blocks ordering and asks.
 */
const WORDS: [string, string][] = [
  // Foods.
  ["मूंगफली", "peanut"], ["मूँगफली", "peanut"], ["मुंगफली", "peanut"], ["पीनट", "peanut"],
  ["दूध", "doodh"], ["डेयरी", "dairy"], ["डेरी", "dairy"], ["पनीर", "paneer"], ["दही", "dahi"], ["घी", "ghee"], ["मक्खन", "butter"],
  ["अंडा", "egg"], ["अंडे", "egg"], ["अण्डा", "egg"], ["अण्डे", "egg"], ["एग", "egg"],
  ["ग्लूटेन", "gluten"], ["गेहूं", "wheat"], ["गेहूँ", "wheat"], ["मैदा", "maida"],
  ["सोया", "soya"], ["सोय", "soy"], ["काजू", "kaju"], ["बादाम", "badam"], ["पिस्ता", "pista"], ["अखरोट", "walnut"],
  ["झींगा", "prawn"], ["झींगे", "prawn"], ["केकड़ा", "crab"], ["केकड़े", "crab"], ["मछली", "machli"], ["तिल", "til"], ["सरसों", "sarson"],
  ["नट्स", "nuts"], ["नट", "nut"],
  // What surrounds them.
  ["मुझे", "mujhe"], ["मुझको", "mujhe"], ["हमें", "hamein"], ["मेरी", "meri"], ["मेरा", "mera"], ["मैं", "i"],
  ["से", "se"], ["की", "ki"], ["मत", "mat"], ["डाल", "daal"], ["डालना", "daalna"], ["डालो", "daalo"], ["डालें", "daalen"], ["डालिए", "daaliye"], ["डालिये", "daaliye"], ["के", "ke"], ["बिना", "bina"], ["बगैर", "bina"], ["का", "ka"], ["को", "ko"], ["है", "hai"], ["हैं", "hain"], ["हूँ", "hai"], ["हूं", "hai"],
  ["और", "aur"], ["भी", "bhi"], ["कोई", "koi"], ["कुछ", "kuch"], ["नहीं", "nahi"], ["नही", "nahi"], ["ना", "na"],
  ["खाने", "khana"], ["खाना", "khana"], ["चाहिए", "chahiye"], ["मंगवा", "mangwa"], ["दो", "do"], ["यार", "yaar"], ["भाई", "bhai"],
];
const LOOKUP = new Map(WORDS.map(([hindi, latin]) => [hindi.normalize("NFC"), latin]));
const DEVANAGARI_WORD = /[\u0900-\u0963\u0971-\u097f]+/g;

/** "Allergy" is spelt many ways, so any word with its stem counts. */
const STEM = /ल(?:र्|र|ऱ्)ज/;
const latin = (word: string) => (STEM.test(word) ? (word.endsWith("िक") ? "allergic" : "allergy") : LOOKUP.get(word) ?? word);

export const toLatin = (message: string) =>
  message.normalize("NFC").replace(/[।॥]/g, ".").replace(DEVANAGARI_WORD, latin);

export const hasUnmapped = (text: string) => /[\u0900-\u097f]/.test(text);
