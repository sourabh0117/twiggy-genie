/**
 * Genie's side of /mcp: the same endpoint and tools an outside client gets. A token is minted for one
 * chat request, stays in this process and is revoked afterwards.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Db } from "../db/types";
import { createApiToken, revokeApiToken } from "../domain/auth";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
export interface ToolResult {
  ok: boolean;
  output: unknown;
}
export interface ToolSession {
  tools: McpTool[];
  instructions: string;
  call(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  close(): Promise<void>;
}
export type FetchLike = (url: string | URL, init?: RequestInit) => Promise<Response>;

/** Only trusted configuration decides where the token is sent, never a request header. */
export function mcpUrl(env: Record<string, string | undefined> = process.env): URL {
  if (env.GENIE_MCP_URL) return new URL(env.GENIE_MCP_URL);
  if (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL) {
    return new URL(`https://${env.VERCEL_PROJECT_PRODUCTION_URL}/mcp`);
  }
  return new URL(`http://127.0.0.1:${env.PORT || 3000}/mcp`);
}

export async function openToolSession(db: Db, userId: string, fetcher?: FetchLike): Promise<ToolSession> {
  const token = await createApiToken(db, userId);
  const client = new Client({ name: "twiggy-genie", version: "1.0.0" });
  const close = async () => {
    await client.close().catch(() => {});
    await revokeApiToken(db, token);
  };
  try {
    await client.connect(new StreamableHTTPClientTransport(mcpUrl(), {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
      ...(fetcher ? { fetch: fetcher } : {}),
    }));
    const { tools } = await client.listTools();
    return {
      tools: tools.map((t) => ({ name: t.name, description: t.description ?? "", inputSchema: t.inputSchema as Record<string, unknown> })),
      instructions: client.getInstructions() ?? "",
      async call(name, args) {
        const result = await client.callTool({ name, arguments: args });
        const [first] = result.content as { type: string; text?: string }[];
        return { ok: !result.isError, output: JSON.parse(first?.text ?? "null") };
      },
      close,
    };
  } catch (err) {
    await close();
    throw err;
  }
}
