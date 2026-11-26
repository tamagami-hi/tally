import type { CallToolResult } from "./respond.ts";

const SESSION_ID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const SESSION = "<session>";

export const refusalText = (result: CallToolResult): string => result.content.map((part) => (part.type === "text" ? part.text : "")).join("\n").replace(SESSION_ID, SESSION);
