/** The web app's own routes: a signed-in browser only, never a bearer token. */
import { getDb } from "../db";
import { AppError } from "../domain/errors";
import { authenticate } from "./auth";

export async function sessionCaller(req: Request) {
  const db = getDb();
  const { userId, via } = await authenticate(db, req);
  if (via !== "session") throw new AppError("forbidden", "This is for the signed-in web app.", "Use /mcp or the REST API with a token.");
  return { db, userId };
}
