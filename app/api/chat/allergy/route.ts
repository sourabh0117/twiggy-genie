import { z } from "zod";
import { AppError } from "@/lib/domain/errors";
import { allergyOffer, saveAllergyOffer } from "@/lib/genie/allergy-offer";
import { ownChat } from "@/lib/genie/store";
import { assertJson } from "@/lib/http/auth";
import { body, json, route } from "@/lib/http/respond";
import { sessionCaller } from "@/lib/http/session";

const chat = z.strictObject({ chatId: z.uuid() });

async function mine(req: Request, chatId: string) {
  const caller = await sessionCaller(req);
  if (!(await ownChat(caller.db, caller.userId, chatId))) {
    throw new AppError("forbidden", "That chat is not yours.", "Reload the page to open your chat.");
  }
  return caller;
}

export const GET = route(async (req) => {
  const parsed = chat.safeParse({ chatId: new URL(req.url).searchParams.get("chatId") });
  if (!parsed.success) throw new AppError("invalid_input", "chatId is required.", "Reload the page.");
  const { db, userId } = await mine(req, parsed.data.chatId);
  return json({ offer: await allergyOffer(db, userId, parsed.data.chatId) });
});

export const POST = route(async (req) => {
  assertJson(req);
  const { chatId } = await body(req, chat);
  const { db, userId } = await mine(req, chatId);
  return json({ saved: await saveAllergyOffer(db, userId, chatId) });
});
