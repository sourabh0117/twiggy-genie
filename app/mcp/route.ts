import { mcp } from "@/lib/mcp/http";

// GET and DELETE are routed too, so they also need a token before the handler answers 405.
export { mcp as DELETE, mcp as GET, mcp as POST };
