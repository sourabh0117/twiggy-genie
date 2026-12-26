/** Which language to answer in. Decided here because the model guessed wrong in both directions. */
const HINDI = new Set((
  "hai hain nahi nahin haan kya kyu kyun kaise kitna kab kahan mera meri mujhe mujhko hum humko aap tum bhai yaar " +
  "kar karo kardo karde karna de dena dijiye mangwa mangwao mangao mangana chahiye khana khaana khilao kuch koi " +
  "wala wali wale andar tak se aur ek thoda zyada kam teekha tikha meetha mitha jaldi abhi isko usko ise yeh ye woh " +
  "hata hatao nikalo badal badlo lagao dalo daal accha acha theek thik bas mat bina liye"
).split(" "));

const isHindi = (message: string) =>
  /[\u0900-\u097f]/.test(message) || (message.toLowerCase().match(/[a-z]+/g) ?? []).some((w) => HINDI.has(w));

/** `messages` are the user's, oldest first. A bare "yes" or "ok" keeps the language before it. */
export function replyLanguage(messages: string[]): "Hinglish" | "English" {
  for (const message of [...messages].reverse()) {
    if (isHindi(message)) return "Hinglish";
    if (message.trim().split(/\s+/).length > 2) return "English";
  }
  return "English";
}
