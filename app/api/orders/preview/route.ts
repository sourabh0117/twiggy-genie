import { z } from "zod";
import { previewOrder } from "@/lib/domain/orders";
import { caller, jsonBody } from "@/lib/http/commerce";
import { json, route } from "@/lib/http/respond";

export const POST = route(async (req) => {
  const { db, userId } = await caller(req);
  await jsonBody(req, z.strictObject({}));
  return json(await previewOrder(db, userId));
});
