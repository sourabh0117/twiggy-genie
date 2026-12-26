import { AppError } from "@/lib/domain/errors";
import { buttonInput, pressButton } from "@/lib/genie/buttons";
import { limitButtons } from "@/lib/genie/limits";
import { ownChat, loadHistory } from "@/lib/genie/store";
import { toUIMessages } from "@/lib/genie/view";
import { assertJson } from "@/lib/http/auth";
import { body, clientIp, json, route } from "@/lib/http/respond";
import { sessionCaller } from "@/lib/http/session";

/** A tap in the web app. It answers with the chat as it now stands. */
export const POST = route(async (req) => {
  const { db, userId } = await sessionCaller(req);
  assertJson(req);
  const input = await body(req, buttonInput);
  if (!(await ownChat(db, userId, input.chatId))) {
    throw new AppError("forbidden", "That chat is not yours.", "Reload the page to open your chat.");
  }
  await limitButtons(db, userId, clientIp(req));
  await pressButton(db, userId, input);
  return json({ messages: toUIMessages(await loadHistory(db, input.chatId)) });
});
