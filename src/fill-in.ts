// A link that opens one of the board room's own forms with words already in it: ?fill-title=Fountain
// (docs/agents.md#filled-in-forms). An AI agent writes these, and following one saves nothing. The
// page says that a link filled it in, and which boxes, because whoever made the link isn't the
// person who presses the button.

/** Set apart from what else an address can hold, such as ?saved=1. A pack can name a column anything. */
const MARK = 'fill-';

/** What a link may fill, by form. Not a project's ID, and no links: an address is easy to miss in a full form. */
export const FILLABLE = {
  project: ['title', 'owner', 'status', 'due', 'next'],
  date: ['date', 'title', 'time', 'place', 'category', 'owner', 'note'],
  decision: ['decided_on', 'text', 'result', 'vote', 'project_id', 'source'],
} as const;

export type FormName = keyof typeof FILLABLE;

/** The address of a form with these words in it. Empty ones are left out. */
export function fillLink(path: string, values: Record<string, string>, at = ''): string {
  const query = new URLSearchParams(Object.entries(values).filter(([, v]) => v).map(([k, v]) => [MARK + k, v]));
  return `${path}?${query}${at && `#${at}`}`;
}

/** What a link filled in, or null when it filled in nothing. The form's own limits still count when it's saved. */
export function filledBy(query: URLSearchParams, form: FormName): Record<string, string> | null {
  const found = FILLABLE[form].flatMap((key) => {
    const v = (query.get(MARK + key) || '').replace(/\r\n?/g, '\n').trim().slice(0, 4000);
    return v ? [[key, v]] : [];
  });
  return found.length ? Object.fromEntries(found) : null;
}

/** The next step with a link's words under what's there now, or null when the box can't hold both. Words it already has aren't added again. */
export function nextWith(current: string, added: string, limit: number): string | null {
  const next = current.includes(added) ? current : [current, added].filter(Boolean).join('\n');
  return next.length > limit ? null : next;
}

/** What the page says when the link's words don't fit, with the words, so nothing is lost without a sign. */
export const fullNote = (box: string, added: string): string => `"${box}" has no room for what the link adds, so it isn't in the form. Shorten the box, then add this yourself: ${added}`;

/** What the page says above a form that a link filled in: which boxes, by the names on the form. */
export const filledNote = (boxes: string[], button: string): string =>
  `A link filled in ${boxes.map((b) => `"${b}"`).join(', ').replace(/, (?=[^,]*$)/, boxes.length > 2 ? ', and ' : ' and ')}. It may have come from an AI, so read every box and change what you like. Nothing is saved until you press "${button}".`;
