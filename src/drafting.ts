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

/** Where it all goes, for the page where someone ticks what the AI reads. Blank when they stay with Cloudflare. */
export const whoReads = (ai: BoardAi | undefined) => (ai?.paid ? `All of it goes through Cloudflare to ${modelName(ai.paid.model)}, an AI made by Anthropic.` : '');

export interface Drafted {
  text: string;
  /** The model that wrote it. */
  model: string;
  neurons: number;
  /** What the paid model read and wrote, which is what it charges for, even when its answer wasn't used. */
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

/** The ways Claude can stop short of a whole answer. The log names only these, since anything else could be quoting the meeting. */
const STOPS = ['refusal', 'max_tokens', 'model_context_window_exceeded', 'pause_turn', 'stop_sequence', 'tool_use'];

/** An answer that can't be used, with what it cost. */
class NoDraft extends Error {
  reason: string;
  tokens: Drafted['tokens'];
  constructor(reason: string, tokens: Drafted['tokens']) {
    super(reason);
    this.reason = reason;
    this.tokens = tokens;
  }
}

/** Claude's answer, or an error when it declined, said nothing or ran out of room: half a meeting's minutes would read as all of it. */
function claudeAnswer(result: unknown): { text: string; tokens: Drafted['tokens'] } {
  const r = result as { content?: Array<{ type?: unknown; text?: unknown }>; stop_reason?: unknown; usage?: Record<string, unknown> } | null;
  const count = (k: string) => Number(r?.usage?.[k]) || 0;
  const tokens = r?.usage ? { read: count('input_tokens') + count('cache_creation_input_tokens') + count('cache_read_input_tokens'), wrote: count('output_tokens') } : undefined;
  if (r?.stop_reason !== 'end_turn' || !Array.isArray(r.content)) throw new NoDraft(STOPS.find((s) => s === r?.stop_reason) || 'no answer', tokens);
  const text = r.content.map((b) => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('');
  if (!text.trim()) throw new NoDraft('blank', tokens);
  return { text, tokens };
}

/** Enough of an error to look up, and none of its message, which can quote what was sent: "2045", "refusal", "AiGatewayError". */
function kindOf(error: unknown): string {
  if (error instanceof NoDraft) return error.reason;
  const { message = '', name = '' } = (error ?? {}) as { message?: string; name?: string };
  return /^\s*(\d{3,5})\b/.exec(message)?.[1] || (/^[A-Z][A-Za-z]{0,30}Error$/.test(name) ? name : 'Error');
}

/** Asks for a draft. Its text is blank when no model gives one. */
export async function askForDraft(o: BoardAi, messages: Message[], room: number, wait: number): Promise<Drafted> {
  /** What the paid model leaves behind when it doesn't write the draft. */
  let paid: Pick<Drafted, 'tokens' | 'turnedAway'> = {};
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
      paid = { tokens: error instanceof NoDraft ? error.tokens : undefined, turnedAway: kindOf(error) };
      if (Date.now() - started > TOO_LATE) return { text: '', model: o.paid.model, neurons: 0, ...paid };
    }
  }
  try {
    const result = await withTimeout(o.ai.run(o.model, { messages, max_tokens: room, temperature: 0.2, chat_template_kwargs: { enable_thinking: false } }), wait);
    return { text: replyText(result), model: o.model, neurons: neuronsOf(result), ...paid };
  } catch {
    return { text: '', model: o.model, neurons: 0, ...paid };
  }
}

/** What the log keeps about a draft: counts and names, no text. */
export const draftFacts = (d: Partial<Drafted>) => ({ neurons: d.neurons ?? 0, ...(d.model ? { model: d.model } : {}), ...(d.tokens ? { tokensRead: d.tokens.read, tokensWritten: d.tokens.wrote } : {}), ...(d.turnedAway ? { turnedAway: d.turnedAway } : {}) });

/** Who wrote it, for the line under a draft. */
export const draftedBy = (d: { drafted_by: 'ai' | 'person'; ai_model: string | null }) => (d.drafted_by === 'person' ? 'Written' : `Drafted by an AI${d.ai_model ? ` (${modelName(d.ai_model)})` : ''}`);

export const USUAL_WROTE = "The paid AI didn't take this one, so the site's usual AI wrote it. If that keeps happening, the paid one may be out of credit or at its spending limit.";
