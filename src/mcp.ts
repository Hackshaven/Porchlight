// The Model Context Protocol, as much of it as a server that offers tools and skills needs: one
// address that takes one JSON message in a POST and answers it, with nothing kept between messages.
// It speaks the 2026-07-28 version, where every request says its version, and the older ones that
// open with "initialize", because AI apps move over at their own pace. docs/agents.md says what it's for.
// Spec: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
// Skills: https://github.com/modelcontextprotocol/ext-skills

export const MODERN = '2026-07-28';
/** Versions that open with "initialize", newest first. */
export const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];

const META = 'io.modelcontextprotocol/';
const SKILLS = `${META}skills`;
/** Lists of tools change when the app does, and when someone opens or closes a part to agents. */
const LIST_TTL_MS = 300_000;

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
  /** Text goes out as it is, and anything else as JSON. */
  run(args: Record<string, string | number | boolean>, context: Context): Promise<unknown>;
}

/** Something the agent can fix by asking differently. Its words go back to the agent. */
export class ToolProblem extends Error {}

/** Guides an app can load beside the tools: a folder of Markdown files, SKILL.md first. */
export interface ServedSkill {
  /** This and `description` are the whole front matter of SKILL.md, word for word. An app turns away a skill where they differ. */
  name: string;
  description: string;
  files: Array<{ path: string; text: string }>;
}

export interface McpServer<Context> {
  name: string;
  title: string;
  version: string;
  instructions: string;
  tools: Tool<Context>[];
  /** Why a tool that exists isn't offered to this person now. An app may have it on a list from before. */
  closed?(tool: string): string | undefined;
  skills?: ServedSkill[];
}

/** An answer: an HTTP status, and a JSON body unless there is nothing to say. */
export interface McpAnswer {
  status: number;
  body?: Record<string, unknown>;
  /** What went wrong on this side, for the log. The agent isn't told. */
  failed?: unknown;
  /** The app's name, when the message is one an app opens with. It comes before anything is asked for, so it says that the connection works. */
  opened?: string;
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

const skillUri = (skill: ServedSkill, path: string) => `skill://${skill.name}/${path}`;

/** A skill as an app lists it, with the size and checksum it holds every file to. */
async function describeSkill(skill: ServedSkill): Promise<Json> {
  const resources = await Promise.all(skill.files.map(async (f) => {
    const bytes = new TextEncoder().encode(f.text);
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    return { uri: skillUri(skill, f.path), digest: `sha256:${digest}`, size: bytes.length };
  }));
  return { uri: skillUri(skill, 'SKILL.md'), frontmatter: { name: skill.name, description: skill.description }, resources };
}

/** What the agent's app calls itself, in plain characters. Nothing checks that it's true. */
export function clientName(params: unknown, userAgent: string | null): string {
  const meta = isObject(params) && isObject(params._meta) ? params._meta[`${META}clientInfo`] : null;
  const first = isObject(params) ? params.clientInfo : null;
  const said = [meta, first].find((m): m is { name: string } => isObject(m) && typeof m.name === 'string')?.name ?? (userAgent || '').split(/[\s/(]/)[0];
  return said.replace(/[^A-Za-z0-9 ._-]+/g, ' ').trim().slice(0, 40);
}

/** What `open` hears in place of a tool's name when an app reads a file of a skill. */
export const READ_FILE = 'resources/read';

/** Answers one message. `open` runs before each tool that is about to read, and gives it what it reads with. It runs before a skill's file goes out too. */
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
    const named = method === 'tools/call' ? args.name : method === READ_FILE ? args.uri : null;
    if (named !== null && headerText(headers.get('mcp-name')) !== named) return fail(400, to, -32020, `The Mcp-Name header must match the ${method === READ_FILE ? 'uri' : 'tool'} in the message.`);
  }

  const serverInfo = { name: server.name, title: server.title, version: server.version };
  const ok = (result: Json): McpAnswer => ({
    status: 200,
    body: { jsonrpc: '2.0', id: to, result: modern ? { resultType: 'complete', ...result, _meta: { [`${META}serverInfo`]: serverInfo } } : result },
  });
  const kept = modern ? { ttlMs: LIST_TTL_MS, cacheScope: 'private' } : {};
  // Skills came with the version of 2026-07-28. An older app sees the tools alone.
  const skills = modern ? server.skills : undefined;
  const client = clientName(params, headers.get('user-agent'));
  const broke = (err: unknown): McpAnswer => ({ ...fail(500, to, -32603, 'Something went wrong here. Try again in a minute.'), failed: err });

  if (modern && method === 'server/discover') return { ...ok({ supportedVersions: [MODERN], capabilities: { tools: {}, ...(skills && { resources: {}, extensions: { [SKILLS]: {} } }) }, instructions: server.instructions, ...kept }), opened: client };
  if (!modern && method === 'initialize') {
    const asked = String(args.protocolVersion || '');
    return { ...ok({ protocolVersion: LEGACY.includes(asked) ? asked : LEGACY[0], capabilities: { tools: {} }, serverInfo, instructions: server.instructions }), opened: client };
  }
  if (!modern && method === 'ping') return ok({});
  // A 2026-07-28 app may skip server/discover and start here. An older one has said "initialize" by now.
  if (method === 'tools/list') return { ...ok({ tools: server.tools.map(describe), ...kept }), ...(modern && { opened: client }) };
  if (method === 'tools/call') {
    const tool = server.tools.find((t) => t.name === args.name);
    if (!tool) {
      const why = server.closed?.(String(args.name));
      return why ? ok({ content: [{ type: 'text', text: why }], isError: true }) : fail(200, to, -32602, `There is no tool called "${String(args.name).slice(0, 60)}".`);
    }
    try {
      const given = readArguments(tool, args.arguments);
      const found = await tool.run(given, await open(tool.name, client, params));
      return ok({ content: [{ type: 'text', text: typeof found === 'string' ? found : JSON.stringify(found, null, 1) }], isError: false });
    } catch (err) {
      if (err instanceof ToolProblem) return ok({ content: [{ type: 'text', text: err.message }], isError: true });
      return broke(err);
    }
  }
  if (skills) {
    if (method === 'skills/list') return ok({ skills: await Promise.all(skills.map(describeSkill)), ...kept });
    if (method === 'skills/get') {
      const skill = skills.find((s) => skillUri(s, 'SKILL.md') === args.uri);
      return skill ? ok({ skill: await describeSkill(skill), ...kept }) : fail(200, to, -32602, 'There is no skill at that uri.');
    }
    // The skills say what files they have, so there is nothing more to list.
    if (method === 'resources/list') return ok({ resources: [], ...kept });
    if (method === READ_FILE) {
      const file = skills.flatMap((s) => s.files.map((f) => ({ uri: skillUri(s, f.path), text: f.text }))).find((f) => f.uri === args.uri);
      if (!file) return fail(200, to, -32602, 'There is nothing to read at that uri.');
      try {
        await open(READ_FILE, client, params);
      } catch (err) {
        return broke(err);
      }
      return ok({ contents: [{ uri: file.uri, mimeType: 'text/markdown', text: file.text }], ...kept });
    }
  }
  return fail(modern ? 404 : 200, to, -32601, `This server has no "${method.slice(0, 60)}".`);
}
