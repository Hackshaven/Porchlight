// The Model Context Protocol, as much of it as a server that only offers tools needs: one address
// that takes one JSON message in a POST and answers it, with nothing kept between messages. It
// speaks the 2026-07-28 version, where every request says its version, and the older ones that open
// with "initialize", because AI apps move over at their own pace. docs/agents.md says what it's for.
// Spec: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http

export const MODERN = '2026-07-28';
/** Versions that open with "initialize", newest first. */
export const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];

const META = 'io.modelcontextprotocol/';
/** Lists of tools change only when the app does. */
const LIST_TTL_MS = 3_600_000;

export interface ToolInput {
  type: 'string' | 'integer' | 'boolean';
  description: string;
  enum?: string[];
  maxLength?: number;
}

export interface Tool<Context> {
  name: string;
  title: string;
  description: string;
  input?: Record<string, ToolInput>;
  required?: string[];
  run(args: Record<string, string | number | boolean>, context: Context): Promise<unknown>;
}

/** Something the agent can fix by asking differently. Its words go back to the agent. */
export class ToolProblem extends Error {}

export interface McpServer<Context> {
  name: string;
  title: string;
  version: string;
  instructions: string;
  tools: Tool<Context>[];
}

/** An answer: an HTTP status, and a JSON body unless there is nothing to say. */
export interface McpAnswer {
  status: number;
  body?: Record<string, unknown>;
  /** What went wrong on this side, for the log. The agent isn't told. */
  failed?: unknown;
}

type Id = string | number;
type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

const fail = (status: number, id: Id | null, code: number, message: string, data?: unknown): McpAnswer => ({
  status,
  body: { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } },
});

/** A header that can't hold every character carries the rest as =?base64?...?=. */
function headerText(value: string | null): string | null {
  const coded = value === null ? null : /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(value);
  if (!coded) return value;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(coded[1]), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** The arguments, if they fit what the tool takes. Otherwise a ToolProblem that says what to change. */
function readArguments<C>(tool: Tool<C>, given: unknown): Record<string, string | number | boolean> {
  if (given !== undefined && given !== null && !isObject(given)) throw new ToolProblem('The arguments must be an object.');
  const input = tool.input || {};
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(given || {})) {
    const want = Object.hasOwn(input, key) ? input[key] : null;
    if (!want) throw new ToolProblem(`This tool takes no "${key.slice(0, 40)}". It takes: ${Object.keys(input).join(', ') || 'nothing'}.`);
    // Some apps send null for something left out.
    if (value === null || value === '') continue;
    const fits = want.type === 'integer' ? Number.isSafeInteger(value) : typeof value === want.type;
    if (!fits) throw new ToolProblem(`"${key}" must be ${want.type === 'integer' ? 'a whole number' : want.type === 'boolean' ? 'true or false' : 'text'}.`);
    if (want.enum && !want.enum.includes(value as string)) throw new ToolProblem(`"${key}" must be one of: ${want.enum.join(', ')}.`);
    if (typeof value === 'string' && value.length > (want.maxLength ?? 200)) throw new ToolProblem(`"${key}" is too long.`);
    out[key] = value as string | number | boolean;
  }
  for (const key of tool.required || []) if (!(key in out)) throw new ToolProblem(`This tool needs "${key}".`);
  return out;
}

const describe = <C>(t: Tool<C>) => ({
  name: t.name,
  title: t.title,
  description: t.description,
  inputSchema: { type: 'object', properties: t.input || {}, ...(t.required?.length ? { required: t.required } : {}), additionalProperties: false },
  annotations: { title: t.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
});

/** What the agent's app calls itself, in plain characters. Nothing checks that it's true. */
export function clientName(params: unknown, userAgent: string | null): string {
  const meta = isObject(params) && isObject(params._meta) ? params._meta[`${META}clientInfo`] : null;
  const said = isObject(meta) && typeof meta.name === 'string' ? meta.name : (userAgent || '').split(/[\s/(]/)[0];
  return said.replace(/[^A-Za-z0-9 ._-]+/g, ' ').trim().slice(0, 40);
}

/** Answers one message. `open` runs before each tool that is about to read, and gives it what it reads with. */
export async function answerMcp<C>(server: McpServer<C>, headers: Headers, text: string, open: (tool: string, client: string, params: unknown) => Promise<C>): Promise<McpAnswer> {
  let message: unknown;
  try {
    message = JSON.parse(text);
  } catch {
    return fail(400, null, -32700, 'That is not JSON.');
  }
  if (!isObject(message) || message.jsonrpc !== '2.0') return fail(400, null, -32600, 'Send one JSON-RPC 2.0 message at a time.');
  const { id, method, params } = message;
  // The server never asks the app anything, so an answer from it has nothing to go with.
  if (typeof method !== 'string') return 'result' in message || 'error' in message ? { status: 202 } : fail(400, null, -32600, 'The message has no method.');
  if (id === undefined) return { status: 202 };
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return fail(400, null, -32600, 'The id must be text or a whole number.');
  const to = id as Id;
  const args = isObject(params) ? params : {};

  const header = headers.get('mcp-protocol-version');
  const meta = isObject(args._meta) ? args._meta[`${META}protocolVersion`] : undefined;
  const modern = meta !== undefined || (header !== null && !LEGACY.includes(header) && method !== 'initialize');
  if (modern) {
    if (meta !== undefined && header !== meta) return fail(400, to, -32020, 'The MCP-Protocol-Version header must match the version in the message.');
    if (header !== MODERN) return fail(400, to, -32022, 'This server does not speak that version of the protocol.', { supported: [MODERN], requested: header });
    if (meta === undefined) return fail(400, to, -32020, `The message has no ${META}protocolVersion to match the MCP-Protocol-Version header.`);
    if (headerText(headers.get('mcp-method')) !== method) return fail(400, to, -32020, 'The Mcp-Method header must match the message.');
    if (method === 'tools/call' && headerText(headers.get('mcp-name')) !== args.name) return fail(400, to, -32020, 'The Mcp-Name header must match the tool in the message.');
  }

  const serverInfo = { name: server.name, title: server.title, version: server.version };
  const ok = (result: Json): McpAnswer => ({
    status: 200,
    body: { jsonrpc: '2.0', id: to, result: modern ? { resultType: 'complete', ...result, _meta: { [`${META}serverInfo`]: serverInfo } } : result },
  });
  const kept = modern ? { ttlMs: LIST_TTL_MS, cacheScope: 'private' } : {};

  if (modern && method === 'server/discover') return ok({ supportedVersions: [MODERN], capabilities: { tools: {} }, instructions: server.instructions, ...kept });
  if (!modern && method === 'initialize') {
    const asked = String(args.protocolVersion || '');
    return ok({ protocolVersion: LEGACY.includes(asked) ? asked : LEGACY[0], capabilities: { tools: {} }, serverInfo, instructions: server.instructions });
  }
  if (!modern && method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: server.tools.map(describe), ...kept });
  if (method === 'tools/call') {
    const tool = server.tools.find((t) => t.name === args.name);
    if (!tool) return fail(200, to, -32602, `There is no tool called "${String(args.name).slice(0, 60)}".`);
    try {
      const given = readArguments(tool, args.arguments);
      const found = await tool.run(given, await open(tool.name, clientName(params, headers.get('user-agent')), params));
      return ok({ content: [{ type: 'text', text: JSON.stringify(found, null, 1) }], isError: false });
    } catch (err) {
      if (err instanceof ToolProblem) return ok({ content: [{ type: 'text', text: err.message }], isError: true });
      return { ...fail(500, to, -32603, 'Something went wrong here. Try again in a minute.'), failed: err };
    }
  }
  return fail(modern ? 404 : 200, to, -32601, `This server has no "${method.slice(0, 60)}".`);
}
