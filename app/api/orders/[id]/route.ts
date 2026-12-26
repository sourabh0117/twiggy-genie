import { trackOrder } from "@/lib/domain/orders";
import { caller } from "@/lib/http/commerce";
import { json, route } from "@/lib/http/respond";

export const GET = route(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { db, userId } = await caller(req);
  return json(await trackOrder(db, userId, (await params).id));
});
