// Which AI writes the board's drafts: minutes and packet summaries.
//
// They use the site's own model (AI_MODEL) unless a community chooses to pay for a better one from
// another company, through Cloudflare's AI Gateway (docs/paid-ai.md). That is off until both
// BOARD_AI_MODEL and BOARD_AI_GATEWAY are set. Residents' questions never use the paid one.

import { DEFAULT_MODEL, neuronsOf, replyText, withTimeout, type AiBinding } from './ask.ts';

export interface BoardAi {
  ai: AiBinding;
  /** On Workers AI, so what it reads stays with Cloudflare. */
  model: string;
  /** Another company's model. When it turns a draft away, `model` writes it. */
  paid?: { model: string; gateway: string };
}

export interface BoardAiSettings {
  AI?: AiBinding;
  AI_MODEL?: string;
  BOARD_AI_MODEL?: string;
  BOARD_AI_GATEWAY?: string;
}

/** Only Claude for now: every company's models take a request in a different form. */
const PAID = /^anthropic\/[\w.-]+$/;

/** The AI for the board's drafts, or undefined when the site has none. Anything half set up leaves the paid one off. */
export function boardAi(env: BoardAiSettings): BoardAi | undefined {
  if (!env.AI) return undefined;
  const wanted = env.BOARD_AI_MODEL?.trim() || '';
  const gateway = env.BOARD_AI_GATEWAY?.trim() || '';
  const usual = env.AI_MODEL || DEFAULT_MODEL;
  if (wanted.startsWith('@cf/')) return { ai: env.AI, model: wanted };
  return PAID.test(wanted) && gateway ? { ai: env.AI, model: usual, paid: { model: wanted, gateway } } : { ai: env.AI, model: usual };
}

/** A model's name for people: "Claude Sonnet 5.6", "Gemma 4". */
export function modelName(id: string): string {
  const words = (id.split('/').pop() || id).split('-');
  const size = words.findIndex((w, i) => i > 0 && /^\d+b$/i.test(w));
  return words.slice(0, size < 0 ? undefined : size).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/** Where the ticked parts go, for the page where someone ticks them. Blank when they stay with Cloudflare. */
export const whoReads = (ai: BoardAi | undefined) => (ai?.paid ? `They go through Cloudflare to ${modelName(ai.paid.model)}, an AI made by Anthropic.` : '');

export interface Drafted {
  text: string;
  /** The model that wrote it. */
  model: string;
  neurons: number;
  /** What the paid model read and wrote, which is what it charges for. */
  tokens?: { read: number; wrote: number };
  /** Why the paid model didn't write it: a code or a kind of error, never its message. */
  turnedAway?: string;
}

/** Room for the paid model to think as well as write. It thinks before it answers, and both count. */
const PAID_ROOM = 16_000;
const PAID_WAIT = 180_000;
/** After this long someone has waited enough, so a failure is a failure. */
const TOO_LATE = 30_000;

type Message = { role: string; content: string };

/** Claude's answer, or an error when it declined or ran out of room: half a meeting's minutes would read as all of it. */
function claudeAnswer(result: unknown): { text: string; tokens: { read: number; wrote: number } } {
  const r = result as { content?: Array<{ type?: unknown; text?: unknown }>; stop_reason?: unknown; usage?: Record<string, unknown> } | null;
  if (r?.stop_reason !== 'end_turn' || !Array.isArray(r.content)) throw new Error(String(r?.stop_reason || 'no answer'));
  const count = (k: string) => Number(r.usage?.[k]) || 0;
  return {
    text: r.content.map((b) => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join(''),
    tokens: { read: count('input_tokens') + count('cache_creation_input_tokens') + count('cache_read_input_tokens'), wrote: count('output_tokens') },
  };
}

/** Enough of an error to look up, and nothing it might quote: "2045", "refusal", "AiGatewayError". */
function kindOf(error: unknown): string {
  const { message = '', name = 'Error' } = (error ?? {}) as { message?: string; name?: string };
  return /^\s*(\d{3,5})\b/.exec(message)?.[1] || (/^[a-z_ ]{1,40}$/.test(message) ? message : name);
}

/** Asks for a draft. Throws when no model gives one. */
export async function askForDraft(o: BoardAi, messages: Message[], room: number, wait: number): Promise<Drafted> {
  let turnedAway: string | undefined;
  if (o.paid) {
    const started = Date.now();
    try {
      const { text, tokens } = claudeAnswer(
        await withTimeout(
          o.ai.run(
            o.paid.model,
            { system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n'), messages: messages.filter((m) => m.role !== 'system'), max_tokens: PAID_ROOM },
            // The gateway keeps no copy of a meeting: not in its log, and not in its cache.
            { gateway: { id: o.paid.gateway, collectLog: false, skipCache: true } },
          ),
          PAID_WAIT,
        ),
      );
      return { text, model: o.paid.model, neurons: 0, tokens };
    } catch (error) {
      if (Date.now() - started > TOO_LATE) throw error;
      turnedAway = kindOf(error);
    }
  }
  const result = await withTimeout(o.ai.run(o.model, { messages, max_tokens: room, temperature: 0.2, chat_template_kwargs: { enable_thinking: false } }), wait);
  return { text: replyText(result), model: o.model, neurons: neuronsOf(result), ...(turnedAway ? { turnedAway } : {}) };
}

/** What the log keeps about a draft: counts and names, no text. */
export const draftFacts = (d: Partial<Drafted>) => ({ neurons: d.neurons ?? 0, ...(d.model ? { model: d.model } : {}), ...(d.tokens ? { tokensRead: d.tokens.read, tokensWritten: d.tokens.wrote } : {}), ...(d.turnedAway ? { turnedAway: d.turnedAway } : {}) });

/** Who wrote it, for the line under a draft. */
export const draftedBy = (d: { drafted_by: 'ai' | 'person'; ai_model: string | null }) => (d.drafted_by === 'person' ? 'Written' : `Drafted by an AI${d.ai_model ? ` (${modelName(d.ai_model)})` : ''}`);

export const USUAL_WROTE = "The paid AI didn't take this one, so the site's usual AI wrote it. If that keeps happening, the paid one may be out of credit or at its spending limit.";
