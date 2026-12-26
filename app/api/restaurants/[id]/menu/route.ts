import { getMenu } from "@/lib/domain/catalog";
import { caller } from "@/lib/http/commerce";
import { json, route } from "@/lib/http/respond";

export const GET = route(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const { db, userId } = await caller(req);
  return json(await getMenu(db, userId, (await params).id));
});
