import { describe, expect, it } from "vitest";
import { replyLanguage } from "../../lib/genie/language";

describe("replyLanguage", () => {
  it.each([
    [["bhai kuch teekha paneer wala mangwa do 400 ke andar"], "Hinglish"],
    [["haan kar do"], "Hinglish"],
    [["make it three"], "English"],
    [["order a paneer dish to my room"], "English"],
    [["bhai paneer mangwa do", "yes"], "Hinglish"],
    [["kuch meetha chahiye", "add one veg biryani to my cart"], "English"],
    [["मुझे पनीर चाहिए"], "Hinglish"],
  ])("%j -> %s", (messages, language) => expect(replyLanguage(messages)).toBe(language));
});
