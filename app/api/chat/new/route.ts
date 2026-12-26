import { hit } from "@/lib/domain/rate-limit";
import { createChat } from "@/lib/genie/store";
import { json, route } from "@/lib/http/respond";
import { sessionCaller } from "@/lib/http/session";

export const POST = route(async (req) => {
  const { db, userId } = await sessionCaller(req);
  await hit(db, `genie:new:${userId}`, { max: 30, windowSeconds: 3600 });
  return json({ chatId: await createChat(db, userId) }, { status: 201 });
});
