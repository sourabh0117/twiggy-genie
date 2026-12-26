import { consumeStream, createUIMessageStreamResponse } from "ai";
import { after } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/domain/errors";
import { MAX_MESSAGE_LENGTH, runTurn } from "@/lib/genie/agent";
import { pendingConfirmation } from "@/lib/genie/gate";
import { limitButtons, limitMessages } from "@/lib/genie/limits";
import { chatModel } from "@/lib/genie/model";
import { createChat, latestChat, loadHistory, ownChat } from "@/lib/genie/store";
import { toUIMessages } from "@/lib/genie/view";
import { assertJson } from "@/lib/http/auth";
import { body, clientIp, json, route } from "@/lib/http/respond";
import { sessionCaller } from "@/lib/http/session";

// Above the model's time limit in the agent, and below its run lock.
export const maxDuration = 75;

const chatId = z.uuid();
const chatInput = z.union([
  z.strictObject({ chatId, message: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH).refine((s) => !s.includes("\0")) }),
  z.strictObject({ chatId, confirm: z.uuid() }),
]);

/** The latest chat, or a new one. */
export const GET = route(async (req) => {
  const { db, userId } = await sessionCaller(req);
  const id = (await latestChat(db, userId)) ?? (await createChat(db, userId));
  const history = await loadHistory(db, id);
  return json({ chatId: id, messages: toUIMessages(history), pending: pendingConfirmation(history)?.id ?? null });
});

export const POST = route(async (req) => {
  const { db, userId } = await sessionCaller(req);
  assertJson(req);
  const input = await body(req, chatInput);
  if (!(await ownChat(db, userId, input.chatId))) {
    throw new AppError("forbidden", "That chat is not yours.", "Reload the page to open your chat.");
  }
  // Confirm calls no model, so it counts as a tap and still works when chat messages have run out.
  await ("confirm" in input ? limitButtons : limitMessages)(db, userId, clientIp(req));
  const stream = await runTurn({
    db, userId, chatId: input.chatId, model: chatModel,
    input: "confirm" in input ? { confirm: input.confirm } : { message: input.message },
  });
  return createUIMessageStreamResponse({
    stream,
    // Finish and save the turn even if the browser goes away.
    consumeSseStream: ({ stream }) => after(consumeStream({ stream })),
  });
});
