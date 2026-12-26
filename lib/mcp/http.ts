/** HTTP front of the MCP server: bearer token only, then the stateless Streamable HTTP handler. */
import { createMcpHandler } from "mcp-handler";
import { getDb } from "../db";
import { userIdForApiToken } from "../domain/auth";
import { assertSameOrigin } from "../http/auth";
import { json } from "../http/respond";
import { INSTRUCTIONS, registerTools } from "./tools";

const handler = createMcpHandler(registerTools, {
  serverInfo: { name: "twiggy", version: "1.0.0" },
  instructions: INSTRUCTIONS,
  telemetry: false,
  // The tool list never changes. A subscriptions/listen stream would hold a function open until it times out.
  maxSubscriptions: 0,
});

const refuse = (status: number, code: string, message: string, hint: string, headers?: HeadersInit) =>
  json({ error: { code, message, hint } }, { status, headers });

export async function mcp(req: Request): Promise<Response> {
  // Deliberately not the REST authenticate(): a browser cookie must never reach the tools.
  const token = /^Bearer ([A-Za-z0-9_-]+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  let userId: string | null;
  try {
    userId = token ? await userIdForApiToken(getDb(), token) : null;
  } catch (err) {
    console.error("mcp auth error:", err instanceof Error ? err.name : typeof err);
    return refuse(500, "internal", "Something went wrong on our side.", "Retry once.");
  }
  if (!userId) {
    return refuse(401, "unauthorized", "Missing or invalid bearer token.",
      "Send Authorization: Bearer <token>. Get a test token from POST /api/eval/token.",
      { "www-authenticate": 'Bearer realm="twiggy"' });
  }
  try {
    assertSameOrigin(req);
  } catch {
    return refuse(403, "forbidden", "Cross-site request refused.", "Call /mcp from an MCP client, not from another website.");
  }
  // The raw token is not passed on; tools only need to know who is calling.
  const authed = Object.assign(req, { auth: { token: "", clientId: userId, scopes: [], extra: { userId } } });
  return handler(authed);
}
