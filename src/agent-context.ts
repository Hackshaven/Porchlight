// What every tool an AI agent has works with: whose agent it is, and the rules a record's words go
// through before they're sent (docs/agents.md).

import type { AgentPart } from './agent-parts.ts';
import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { ToolProblem, type Tool } from './mcp.ts';
import { soundsPrivate, withoutContacts } from './private-text.ts';

export interface AgentContext {
  db: Database;
  pack: Pack;
  now: Date;
  /** The site's own address, for links a person can open. Links are left out without it. */
  site: string | null;
  /** The parts beyond the board room's first ones that this person's agent has (agent-parts.ts). */
  parts: ReadonlySet<AgentPart>;
}

/** A tool, with the parts an agent needs before it's offered. Without any, everyone who can connect an agent has it. */
export interface AgentTool extends Tool<AgentContext> {
  needs?: AgentPart[];
}

export type Args = Record<string, string | number | boolean>;
export type Out = Record<string, unknown>;

/** What stands where the board's words sound like a closed session's. */
export const LEFT_OUT = '[left out: this may be about a legal or collections matter. A director can read it in the board room.]';

/**
 * More words that keep a box from agents. Leaving out too much costs little, since a director can still
 * read it. "Collection" alone is as often about trash or leaves.
 */
const PRIVATE_TOO = /\b(?:attorneys|lawsuits|litigat\w*|legal (?:actions?|claims?|counsels?|disputes?|matters?|opinions?)|(?:executive|closed) sessions|payment plans|collections|collection (?:accounts?|actions?|agency|agencies|cases?|letters?|matters?|notices?|process)|lawyers?|legal advice|sued|suing|hardship|garnish\w*|arrears)\b/i;

/** The board's own words, as an agent may read them. */
export function shown<T extends string | null>(text: T): T | string {
  return text && (soundsPrivate(text) || PRIVATE_TOO.test(text) ? LEFT_OUT : withoutContacts(text));
}

/** What keeps its digits: a number in the books, and the app's own pages. */
const KEEPS_DIGITS = new Set(['account', 'page']);

/**
 * Takes contacts out of a whole answer, so a box that nobody thought of can't carry one. People type an
 * email or a phone number in any of them, and some of the app's own sentences name a vendor.
 */
export function clearedOfContacts(value: unknown): unknown {
  if (typeof value === 'string') return withoutContacts(value);
  if (Array.isArray(value)) return value.map(clearedOfContacts);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, KEEPS_DIGITS.has(k) ? v : clearedOfContacts(v)]));
}

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export function dayIn(args: Args, key: string): string | null {
  const v = args[key];
  if (v === undefined) return null;
  if (!DAY.test(String(v))) throw new ToolProblem(`"${key}" must be a date such as 2027-02-01.`);
  return String(v);
}

export const link = (c: AgentContext, path: string): Out => (c.site ? { page: `${c.site}${path}` } : {});
export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
