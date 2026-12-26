/** Which signed-in user is looking at a page. */
import { cookies } from "next/headers";
import { getDb } from "../db";
import { userIdForSession } from "../domain/auth";
import { SESSION_COOKIE } from "./auth";

export async function pageUserId(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? userIdForSession(getDb(), token) : null;
}
