import { z } from "zod";
import { cancelOrder } from "@/lib/domain/orders";
import { caller, jsonBody } from "@/lib/http/commerce";
import { json, route } from "@/lib/http/respond";

export const POST = route(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { db, userId } = await caller(req);
  await jsonBody(req, z.strictObject({}));
  return json(await cancelOrder(db, userId, (await params).id));
});
