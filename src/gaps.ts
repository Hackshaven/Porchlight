// Gaps in a draft: something only staff can fill in, or a mark where a name or address was taken out
// before an AI read it. A reply or a decision letter can't go out while one is left in it, wherever it was written.

import { ADDRESS_REMOVED, CONTACT_REMOVED, NAME_REMOVED } from './private-text.ts';

const REMOVED = [NAME_REMOVED, ADDRESS_REMOVED, CONTACT_REMOVED].map((mark) => mark.slice(1, -1)).join('|');
const GAP = String.raw`\[(?:fill in\b[^\]]*|${REMOVED})\]`;
const STRAY = new RegExp(String.raw`[ \t]*\[(?!fill in\b|\d|(?:${REMOVED})\])[^\]]*\]`, 'gi');

/** The first gap still in a text. The editor may escape a bracket. */
export const gapIn = (text: string): string | null => new RegExp(GAP, 'i').exec(text.replace(/\\(?=[[\]])/g, ''))?.[0] ?? null;

/** A draft's HTML with its gaps marked, so they're easy to see. */
export const markGaps = (html: string): string => html.replace(new RegExp(GAP, 'gi'), '<mark>$&</mark>');

/** Leaves out links, and anything in square brackets that isn't a citation or a gap. */
export const onlyGaps = (text: string): string => text.replace(/\[([^\]]+)\]\([^)\s]*\)/g, '$1').replace(STRAY, '');
