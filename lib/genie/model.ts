/** The LLM, chosen by env. Only Google is wired up; add a case to support another provider. */
import { google } from "@ai-sdk/google";
import type { LanguageModel } from "ai";

export const DEFAULT_MODEL = "gemini-3.5-flash-lite";

export function chatModel(env: Record<string, string | undefined> = process.env): LanguageModel {
  const provider = env.LLM_PROVIDER || "google";
  if (provider !== "google") throw new Error(`Unsupported LLM_PROVIDER: ${provider}`);
  return google(env.LLM_MODEL || DEFAULT_MODEL);
}
