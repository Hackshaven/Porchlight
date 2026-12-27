// The parts of the board room that stay closed to people's own AI agents until an administrator opens
// them, one by one (docs/agents.md#parts). A role says what a person may see. This says what may also
// go to the company that runs their agent, which is a different question, so an agent needs both.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { opens, type DeskUser } from './roles.ts';
import { stamp } from './signin.ts';

export const AGENT_PARTS = {
  money: { name: 'Money', about: 'The budget against what was spent, the reserves, the insurance and the bank accounts. The dues planner stays closed to agents.' },
  reports: { name: "The manager's reports", about: 'Each monthly report, with the balances and spending in it, and the questions the board has sent with what the manager answered.' },
  contracts: { name: 'Contracts', about: "What each vendor charges and when each contract ends. With the manager's reports on too: what stands out in them, and the questions the board hasn't sent." },
  forms: { name: 'Filled-in forms', about: 'An agent can hand you a link to the form for a project, a date or a decision with the words already in it. It saves nothing. You read it and press the button.' },
} as const;

export type AgentPart = keyof typeof AGENT_PARTS;
export const PART_IDS = Object.keys(AGENT_PARTS) as AgentPart[];

/** The parts this site has. Balances and spending come from the manager's reports, so without those there is no money either. */
export const partsOf = (pack: Pack): AgentPart[] => PART_IDS.filter((p) => pack.board && (pack.board.reports || (p !== 'money' && p !== 'reports')));

export interface OpenPart {
  part: AgentPart;
  on_since: string;
  on_by: string;
}

/** The parts an administrator has opened to agents. */
export async function openParts(db: Database, pack: Pack): Promise<OpenPart[]> {
  const rows = (await db.prepare('SELECT part, on_since, on_by FROM agent_parts').all<OpenPart>()).results;
  return partsOf(pack).flatMap((p) => rows.filter((r) => r.part === p));
}

/** What a person's role has to open for their agent to have a part. A form is no use to someone who can't save it. */
const roleOpens = (user: DeskUser, part: AgentPart): boolean => (part === 'forms' ? opens(user, 'board', 'change') : opens(user, part));

/** The parts this person's agent has: opened by an administrator, and by the person's own role. */
export async function partsFor(db: Database, pack: Pack, user: DeskUser): Promise<Set<AgentPart>> {
  return new Set((await openParts(db, pack)).map((o) => o.part).filter((p) => roleOpens(user, p)));
}

/** Opens a part to agents, or closes it. It counts from an agent's next question. */
export async function setPart(db: Database, part: AgentPart, on: boolean, actor: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  await db.batch([
    // Kept with the other changes to who gets in, and only when this changes something.
    db.prepare(`INSERT INTO audit_log (at, actor, action, target) SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM agent_parts WHERE part = ?) = ?`)
      .bind(at, actor, on ? 'access:agents-on' : 'access:agents-off', AGENT_PARTS[part].name, part, on ? 0 : 1),
    on
      ? db.prepare('INSERT INTO agent_parts (part, on_since, on_by) VALUES (?, ?, ?) ON CONFLICT (part) DO NOTHING').bind(part, at, actor)
      : db.prepare('DELETE FROM agent_parts WHERE part = ?').bind(part),
  ]);
}
