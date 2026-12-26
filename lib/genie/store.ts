/** Chat history. Every read is scoped to the owner. */
import { and, asc, desc, eq } from "drizzle-orm";
import type { Db } from "../db/types";
import { chatMessages, chatSessions } from "../db/schema";
import { isUuid } from "../domain/input";
import type { Entry } from "./gate";

/** The chat if it is this user's; anyone else's id reads as not there. */
export async function ownChat(db: Db, userId: string, chatId: string): Promise<boolean> {
  if (!isUuid(chatId)) return false;
  const [row] = await db.select({ id: chatSessions.id }).from(chatSessions)
    .where(and(eq(chatSessions.id, chatId), eq(chatSessions.userId, userId)));
  return row !== undefined;
}

export async function createChat(db: Db, userId: string): Promise<string> {
  const [row] = await db.insert(chatSessions).values({ userId }).returning({ id: chatSessions.id });
  return row!.id;
}

export async function latestChat(db: Db, userId: string): Promise<string | null> {
  const [row] = await db.select({ id: chatSessions.id }).from(chatSessions)
    .where(eq(chatSessions.userId, userId)).orderBy(desc(chatSessions.createdAt)).limit(1);
  return row?.id ?? null;
}

export async function loadHistory(db: Db, chatId: string): Promise<Entry[]> {
  const rows = await db.select().from(chatMessages).where(eq(chatMessages.sessionId, chatId))
    .orderBy(asc(chatMessages.turn), asc(chatMessages.createdAt));
  return rows.map((r) => ({ ...(r.content as object), kind: r.role, turn: r.turn }) as Entry);
}

export async function append(db: Db, chatId: string, entry: Entry): Promise<void> {
  const { kind, turn, ...content } = entry;
  await db.insert(chatMessages).values({ sessionId: chatId, turn, role: kind, content });
}
