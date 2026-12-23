// Finds what an AI's draft of the minutes seems to have left out, or given to two people
// (docs/minutes.md). Nothing here changes what the draft says: it only asks a person to listen.

import { samePerson, topicWords } from './minutes-heard.ts';
import type { Part } from './transcript.ts';

/** Fewer words than this in a part is a goodbye or a pause. Three minutes of talk is about 400. */
const TALK = 80;

/** Stretches of the parts, by index, that no line comes from. `used` holds part numbers, which start at 1. */
export function gapsIn(parts: Part[], used: Set<number>, end = parts.length): number[][] {
  const gaps: number[][] = [];
  parts.slice(0, end).forEach((p, i) => {
    if (used.has(i + 1) || p.text.split(/\s+/).length < TALK) return;
    const last = gaps[gaps.length - 1];
    if (last && last[last.length - 1] === i - 1) last.push(i);
    else gaps.push([i]);
  });
  return gaps;
}

const FILLS = /\b(?:appoint|elect|chose|named|serve)(?:s|d|ed)?\b|\bas (?:the )?(?:vice|secretary|treasurer|president|chair)/i;
const OFFICE = /\b(?:vice[- ](?:president|chair)|secretary|treasurer)\b/gi;
const HEAD = /(?<!\b(?:vice|past|previous|former|last|outgoing|departing)[- ])\b(?:president|chair(?:person|man|woman)?)\b/i;

/** The last line that fills an office, when the draft fills two or more and no president's. -1 when that isn't so. */
export function noPresident(lines: string[]): number {
  const filling = lines.map((l) => (FILLS.test(l) ? (l.match(OFFICE) || []).length : 0));
  const named = lines.some((l, i) => FILLS.test(l) && HEAD.test(l) && (filling[i] > 0 || l.startsWith('!')));
  return named || filling.reduce((a, b) => a + b, 0) < 2 ? -1 : filling.findLastIndex((n) => n > 0);
}

export interface Task {
  who: string;
  /** The words that say what it is. */
  about: Set<string>;
  /** The part numbers it came from. */
  named: number[];
}

/** A line such as "Casey: call the paint company", or null when it doesn't start with who has it. */
export function taskIn(words: string, named: number[]): Task | null {
  const m = /^([^:]{2,60}):\s+(.+)$/.exec(words);
  return m ? { who: m[1].trim(), about: topicWords(m[2]), named } : null;
}

/** Someone else with the same task in the same stretch, or ''. A task that passes from one person to another often ends up with both. */
export function alsoHas(task: Task, tasks: Task[], everyone: string[]): string {
  return tasks.find((t) => {
    const shared = [...task.about].filter((w) => t.about.has(w)).length;
    return shared > 1 && shared / (task.about.size + t.about.size - shared) >= 0.8
      && t.named.some((n) => task.named.some((k) => Math.abs(n - k) < 2)) && !samePerson(t.who, task.who, everyone);
  })?.who || '';
}
