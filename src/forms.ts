// Forms described in the community pack (forms.json): reading what someone filled in, and keeping
// it. A form becomes a request, or one of a set of answers staff see together. docs/forms.md
// explains the format. Nothing here renders HTML.

import type { FormDef, FormField, FormWho, OnlyWhen, Pack } from './types.ts';
import type { Database } from './db.ts';
import { showDate, today } from './clocks.ts';
import { cleanAddress, type HomeRow } from './homes.ts';
import { timeZoneOf, type Kind, type NewRequest } from './requests.ts';
import { stamp } from './signin.ts';

export const FORM_MAX = { text: 200, paragraph: 3000, number: 9999, title: 100, details: 1000, options: 30, option: 120, label: 300 };
export const ABOUT_MAX = { name: 120, place: 200, email: 200, phone: 40 };
export type About = keyof typeof ABOUT_MAX;
export const ABOUT_KEYS = Object.keys(ABOUT_MAX) as About[];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** One question with what the person answered, worded as they saw it. */
export interface Answer {
  id: string;
  label: string;
  type: FormField['type'];
  value: string | string[];
}

/** What was typed, by input name, to fill the form in again after a problem. */
export type Typed = Record<string, string[]>;

export function whoFor(def: FormDef): FormWho {
  return def.who || 'anyone';
}

/** Forms that take one answer per home, from someone staff have linked to it. */
export function perHome(def: FormDef): boolean {
  return whoFor(def) === 'residents' || whoFor(def) === 'owners';
}

export const inputName = (field: { id: string }) => `f-${field.id}`;

/** Words without the marks for links and bold, for spreadsheets and plain text. */
export function plainWords(text: string): string {
  return text.replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1');
}

/** The form that takes this kind of request in place of /request, if the pack has one. */
export function formForKind(pack: Pack, kind: string): FormDef | undefined {
  return (pack.forms || []).find((f) => f.becomes === 'request' && f.kind === kind);
}

/** The form that stands in for a library document. */
export function formForDocument(pack: Pack, documentId: string): FormDef | undefined {
  return (pack.forms || []).find((f) => !f.template && whoFor(f) !== 'staff' && f.replaces?.includes(documentId));
}

// ---------------------------------------------------------------------------
// Reading a filled-in form

export function typedFrom(form: FormData): Typed {
  const typed: Typed = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string') (typed[k] ||= []).push(v);
  return typed;
}

function realDate(value: string): boolean {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  return Boolean(d && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value));
}

/** Questions that show only after another answer don't count while they're hidden. */
export function shows(only: OnlyWhen | undefined, typed: Typed): boolean {
  return !only || (typed[inputName({ id: only.field })] || []).some((v) => only.is.includes(v));
}

/** Checks the answers to a form's own questions. Problems are worded for the person. */
export function readAnswers(def: FormDef, typed: Typed): { answers: Answer[]; problems: string[] } {
  const answers: Answer[] = [];
  const problems: string[] = [];
  for (const section of def.sections) {
    if (!shows(section.only, typed)) continue;
    for (const f of section.fields) {
      if (f.type === 'files' || !shows(f.only, typed)) continue;
      const label = plainWords(f.label);
      const given = (typed[inputName(f)] || []).map((v) => v.replace(/\r\n?/g, '\n').trim()).filter(Boolean);
      const problem = (text: string) => problems.push(`${/[.?!]$/.test(label) ? label : `${label}:`} ${text}`);
      if (!given.length) {
        if (f.required) problem(f.type === 'agree' ? 'Tick the box to go on.' : f.type === 'choice' || f.type === 'choices' ? 'Pick an answer.' : 'Fill this in.');
        continue;
      }
      const one = given[0];
      const add = (value: string | string[]) => answers.push({ id: f.id, label: f.label, type: f.type, value });
      switch (f.type) {
        case 'choice':
          if (f.options!.includes(one)) add(one);
          else problem('Pick an answer from the list.');
          break;
        case 'choices':
          if (given.every((v) => f.options!.includes(v))) add(f.options!.filter((o) => given.includes(o)));
          else problem('Pick answers from the list.');
          break;
        case 'date':
          if (realDate(one)) add(one);
          else problem('Give a date, such as 2027-06-12.');
          break;
        case 'number': {
          const max = f.max ?? FORM_MAX.number;
          if (/^\d{1,9}$/.test(one) && Number(one) <= max) add(String(Number(one)));
          else problem(`Give a whole number from 0 to ${max}.`);
          break;
        }
        case 'agree':
          add('Yes');
          break;
        default: {
          const max = f.max ?? FORM_MAX[f.type as 'text' | 'paragraph'];
          if (one.length > max) problem(`Keep it under ${max} characters.`);
          else add(f.type === 'text' ? one.replace(/\s+/g, ' ') : one);
        }
      }
    }
  }
  return { answers, problems };
}

export type AboutPerson = Partial<Record<About, string>>;

/** Checks the name, address, email and phone the form asks for. */
export function readAbout(def: FormDef, typed: Typed): { about: AboutPerson; problems: string[] } {
  const about: AboutPerson = {};
  const problems: string[] = [];
  const names: Record<About, string> = { name: 'your name', place: 'your address', email: 'your email', phone: 'your phone number' };
  for (const key of ABOUT_KEYS) {
    const asked = def.about?.[key];
    if (!asked) continue;
    const value = (typed[key]?.[0] || '').replace(/\s+/g, ' ').trim();
    if (!value) {
      if (asked === 'required') problems.push(`Fill in ${names[key]}.`);
    } else if (value.length > ABOUT_MAX[key]) problems.push(`Keep ${names[key]} under ${ABOUT_MAX[key]} characters.`);
    else if (key === 'email' && !EMAIL.test(value)) problems.push('Check the email address.');
    else about[key] = value;
  }
  return { about, problems };
}

/** An answer as words: dates written out, several choices joined. */
export function answerText(a: Answer): string {
  if (Array.isArray(a.value)) return a.value.join(', ');
  return a.type === 'date' ? showDate(a.value) : a.value;
}

export function parseAnswers(json: string | null | undefined): Answer[] | null {
  if (!json) return null;
  try {
    const list = JSON.parse(json) as Answer[];
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

/** A request made from a form. Its body is the answers as plain text, so anything that reads requests can read it. */
export function requestFrom(def: FormDef, answers: Answer[], about: AboutPerson): NewRequest {
  const subject = answers.find((a) => a.id === def.subject);
  const title = subject ? `${def.title}: ${answerText(subject)}` : def.title;
  return {
    kind: def.kind as Kind,
    title: title.length > 140 ? `${title.slice(0, 139).trimEnd()}…` : title,
    body: answers.map((a) => (a.type === 'agree' ? `Agreed: ${plainWords(a.label)}` : `${plainWords(a.label)}\n${answerText(a)}`)).join('\n\n') || def.title,
    where: about.place,
    name: about.name,
    email: about.email,
    phone: about.phone,
    urgency: 'routine',
    form: { id: def.id, answers: JSON.stringify(answers) },
  };
}

// ---------------------------------------------------------------------------
// Forms people can answer: always open, or started by staff from a template

/** A form at one address, ready to show. */
export interface LiveForm {
  /** Its address after /forms/ and /desk/forms/. */
  key: string;
  def: FormDef;
  title: string;
  /** What staff wrote about this one. */
  details: string | null;
  closesOn: string | null;
  open: boolean;
  /** Set when staff started it. */
  started: { at: string; by: string; closedAt: string | null } | null;
}

interface StartRow {
  key: string;
  template_id: string;
  title: string;
  details: string | null;
  form: string;
  closes_on: string | null;
  closed_at: string | null;
  created_at: string;
  created_by: string;
}

function fromPack(def: FormDef): LiveForm {
  return { key: def.id, def, title: def.title, details: null, closesOn: null, open: true, started: null };
}

function fromRow(row: StartRow, day: string): LiveForm {
  return {
    key: row.key,
    def: JSON.parse(row.form) as FormDef,
    title: row.title,
    details: row.details,
    closesOn: row.closes_on,
    open: !row.closed_at && (!row.closes_on || row.closes_on >= day),
    started: { at: row.created_at, by: row.created_by, closedAt: row.closed_at },
  };
}

/** The forms in the pack that are always open, then the ones staff started, newest first. */
export async function listForms(db: Database, pack: Pack, now = new Date()): Promise<LiveForm[]> {
  const rows = (await db.prepare('SELECT * FROM form_starts ORDER BY created_at DESC, key LIMIT 200').all<StartRow>()).results;
  const day = today(timeZoneOf(pack), now);
  return [...(pack.forms || []).filter((f) => !f.template).map(fromPack), ...rows.map((r) => fromRow(r, day))];
}

export async function findForm(db: Database, pack: Pack, key: string, now = new Date()): Promise<LiveForm | null> {
  if (!key.includes('/')) {
    const def = (pack.forms || []).find((f) => f.id === key && !f.template);
    return def ? fromPack(def) : null;
  }
  const row = await db.prepare('SELECT * FROM form_starts WHERE key = ?').bind(key).first<StartRow>();
  return row ? fromRow(row, today(timeZoneOf(pack), now)) : null;
}

/** The title and details staff give a form, and when it closes. */
export interface FormSetup {
  title: string;
  details: string | null;
  closesOn: string | null;
}

function readSetup(typed: Typed, day: string): { setup: FormSetup; problems: string[] } {
  const get = (k: string) => (typed[k]?.[0] || '').replace(/\r\n?/g, '\n').trim();
  const problems: string[] = [];
  const title = get('title').replace(/\s+/g, ' ');
  if (!title) problems.push('Give the form a title.');
  if (title.length > FORM_MAX.title) problems.push(`Keep the title under ${FORM_MAX.title} characters.`);
  const details = get('details');
  if (details.length > FORM_MAX.details) problems.push(`Keep the details under ${FORM_MAX.details} characters.`);
  const closesOn = get('closes_on');
  if (closesOn && !realDate(closesOn)) problems.push('Give the closing date as a date, such as 2027-06-12.');
  else if (closesOn && closesOn < day) problems.push('The closing date has already passed.');
  return { setup: { title, details: details || null, closesOn: closesOn || null }, problems };
}

/** The questions staff may reword when they start this template. */
export function editable(def: FormDef): FormField[] {
  return def.sections.flatMap((s) => s.fields).filter((f) => f.edit);
}

/** Starts a form from a template. Returns its key, or the problems to show. */
export async function startForm(db: Database, pack: Pack, def: FormDef, staff: string, typed: Typed, now = new Date()): Promise<{ key: string } | { problems: string[] }> {
  const { setup, problems } = readSetup(typed, today(timeZoneOf(pack), now));
  const form = structuredClone(def);
  form.title = setup.title;
  for (const f of editable(form)) {
    const label = (typed[`label-${f.id}`]?.[0] || '').replace(/\s+/g, ' ').trim();
    if (!label) problems.push('Write each question.');
    else if (label.length > FORM_MAX.label) problems.push(`Keep each question under ${FORM_MAX.label} characters.`);
    f.label = label;
    if (!f.options) continue;
    const options = [...new Set((typed[`options-${f.id}`]?.[0] || '').split('\n').map((o) => o.replace(/\s+/g, ' ').trim()).filter(Boolean))];
    if (options.length < 2 || options.length > FORM_MAX.options) problems.push(`Give 2 to ${FORM_MAX.options} answers to pick from, one on each line.`);
    if (options.some((o) => o.length > FORM_MAX.option)) problems.push(`Keep each answer under ${FORM_MAX.option} characters.`);
    f.options = options;
  }
  if (problems.length) return { problems: [...new Set(problems)] };
  const slug = setup.title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50).replace(/-$/, '') || 'form';
  const at = stamp(now);
  for (let n = 1; n <= 50; n++) {
    const key = `${def.id}/${n === 1 ? slug : `${slug}-${n}`}`;
    const made = await db
      .prepare('INSERT INTO form_starts (key, template_id, title, details, form, closes_on, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(key) DO NOTHING RETURNING key')
      .bind(key, def.id, setup.title, setup.details, JSON.stringify(form), setup.closesOn, at, staff)
      .first<{ key: string }>();
    if (!made) continue;
    await audit(db, at, staff, 'form:start', key).run();
    return { key };
  }
  return { problems: ['There are already many forms with that title. Give this one a different title.'] };
}

function audit(db: Database, at: string, staff: string, action: string, target: string) {
  return db.prepare('INSERT INTO audit_log (at, actor, action, target) VALUES (?, ?, ?, ?)').bind(at, staff, action, target);
}

/** Changes the title, details or closing date of a started form. Returns problems to show. */
export async function changeForm(db: Database, pack: Pack, form: LiveForm, staff: string, typed: Typed, now = new Date()): Promise<string[]> {
  const day = today(timeZoneOf(pack), now);
  // A date that has already passed is fine when it's the one the form had.
  const { setup, problems } = readSetup(typed, form.closesOn && form.closesOn < day && typed.closes_on?.[0] === form.closesOn ? form.closesOn : day);
  if (problems.length) return problems;
  const at = stamp(now);
  await db.batch([
    db.prepare('UPDATE form_starts SET title = ?, details = ?, closes_on = ? WHERE key = ?').bind(setup.title, setup.details, setup.closesOn, form.key),
    audit(db, at, staff, 'form:change', form.key),
  ]);
  return [];
}

export async function closeForm(db: Database, form: LiveForm, staff: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  await db.batch([db.prepare('UPDATE form_starts SET closed_at = ? WHERE key = ? AND closed_at IS NULL').bind(at, form.key), audit(db, at, staff, 'form:close', form.key)]);
}

/** Opens a form again. A closing date that has passed is taken off, or it would close at once. */
export async function reopenForm(db: Database, pack: Pack, form: LiveForm, staff: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  await db.batch([
    db.prepare('UPDATE form_starts SET closed_at = NULL, closes_on = CASE WHEN closes_on < ? THEN NULL ELSE closes_on END WHERE key = ?').bind(today(timeZoneOf(pack), now), form.key),
    audit(db, at, staff, 'form:reopen', form.key),
  ]);
}

// ---------------------------------------------------------------------------
// Answers that aren't requests

export interface AnswerRow {
  id: number;
  person_id: string | null;
  person_email: string | null;
  home_id: string | null;
  added_by: string | null;
  name: string | null;
  place: string | null;
  email: string | null;
  phone: string | null;
  answers: string;
  created_at: string;
  updated_at: string;
}

export interface Sender {
  personId?: string;
  home?: { id: string; label: string };
  addedBy?: string;
  about: AboutPerson;
}

/**
 * Keeps one filled-in form. On a form with one answer per home, a new one replaces the home's
 * last one; elsewhere a signed-in person's replaces their own.
 */
export async function saveAnswers(db: Database, key: string, sender: Sender, answers: Answer[], now = new Date()): Promise<void> {
  const at = stamp(now);
  const conflict = sender.home
    ? 'ON CONFLICT(form_key, home_id) WHERE home_id IS NOT NULL AND removed_at IS NULL'
    : 'ON CONFLICT(form_key, person_id) WHERE home_id IS NULL AND person_id IS NOT NULL AND removed_at IS NULL';
  const replace = sender.home || sender.personId
    ? `${conflict} DO UPDATE SET person_id = excluded.person_id, added_by = excluded.added_by, name = excluded.name, place = excluded.place,
       email = excluded.email, phone = excluded.phone, answers = excluded.answers, updated_at = excluded.updated_at`
    : '';
  // Staff may have typed this home's answer in from paper before anyone was linked to it. It
  // belongs to the home now, so the new answer replaces it too.
  const adopt = sender.home
    ? [db
        .prepare(`UPDATE form_answers SET home_id = ? WHERE id = (SELECT MIN(id) FROM form_answers WHERE form_key = ? AND home_id IS NULL AND removed_at IS NULL AND lower(place) = lower(?))
          AND NOT EXISTS (SELECT 1 FROM form_answers WHERE form_key = ? AND home_id = ? AND removed_at IS NULL)`)
        .bind(sender.home.id, key, sender.home.label, key, sender.home.id)]
    : [];
  const save = db
    .prepare(`INSERT INTO form_answers (form_key, person_id, home_id, added_by, name, place, email, phone, answers, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ${replace}`)
    .bind(key, sender.personId ?? null, sender.home?.id ?? null, sender.addedBy ?? null, sender.about.name ?? null, sender.home?.label ?? sender.about.place ?? null,
      sender.about.email ?? null, sender.about.phone ?? null, JSON.stringify(answers), at, at);
  await db.batch([...adopt, save]);
}

const ANSWER_COLUMNS = 'a.id, a.person_id, p.email AS person_email, a.home_id, a.added_by, a.name, a.place, a.email, a.phone, a.answers, a.created_at, a.updated_at';

/** What came in on one form, oldest first. */
export async function answersFor(db: Database, key: string): Promise<AnswerRow[]> {
  const sql = `SELECT ${ANSWER_COLUMNS} FROM form_answers a LEFT JOIN people p ON p.id = a.person_id WHERE a.form_key = ? AND a.removed_at IS NULL ORDER BY a.id LIMIT 2000`;
  return (await db.prepare(sql).bind(key).all<AnswerRow>()).results;
}

/** The answers new ones from these homes, or from this person, would replace. */
export async function earlierAnswers(db: Database, form: LiveForm, personId: string, homes: HomeRow[]): Promise<AnswerRow[]> {
  const byHome = perHome(form.def);
  const who = byHome ? homes.map((h) => h.id) : [personId];
  if (!who.length) return [];
  const where = byHome ? `a.home_id IN (${who.map(() => '?').join(', ')})` : 'a.home_id IS NULL AND a.person_id = ?';
  const sql = `SELECT ${ANSWER_COLUMNS} FROM form_answers a LEFT JOIN people p ON p.id = a.person_id WHERE a.form_key = ? AND ${where} AND a.removed_at IS NULL`;
  return (await db.prepare(sql).bind(form.key, ...who).all<AnswerRow>()).results;
}

/** An earlier answer, as the form's inputs would send it. */
export function typedAgain(row: AnswerRow): Typed {
  const typed: Typed = {};
  for (const key of ABOUT_KEYS) if (row[key]) typed[key] = [row[key]];
  for (const a of parseAnswers(row.answers) || []) typed[inputName(a)] = [a.value].flat();
  return typed;
}

/** How many answers each form has, and when the last one came. */
export async function answerCounts(db: Database): Promise<Map<string, { n: number; last: string }>> {
  const rows = (await db.prepare('SELECT form_key, COUNT(*) AS n, MAX(updated_at) AS last FROM form_answers WHERE removed_at IS NULL GROUP BY form_key').all<{ form_key: string; n: number; last: string }>()).results;
  return new Map(rows.map((r) => [r.form_key, { n: r.n, last: r.last }]));
}

/** Requests that came in on each of the pack's request forms. */
export async function requestCounts(db: Database): Promise<Map<string, { n: number; last: string }>> {
  const rows = (await db.prepare('SELECT a.form_id, COUNT(*) AS n, MAX(r.created_at) AS last FROM request_answers a JOIN requests r ON r.id = a.request_id GROUP BY a.form_id').all<{ form_id: string; n: number; last: string }>()).results;
  return new Map(rows.map((r) => [r.form_id, { n: r.n, last: r.last }]));
}

export async function removeAnswer(db: Database, key: string, id: number, staff: string, now = new Date()): Promise<void> {
  const at = stamp(now);
  await db.batch([
    db.prepare('UPDATE form_answers SET removed_at = ?, removed_by = ? WHERE id = ? AND form_key = ? AND removed_at IS NULL').bind(at, staff, id, key),
    audit(db, at, staff, 'form:remove-answer', `${key} ${id}`),
  ]);
}

/** The homes this person may answer for. Owners' forms take only homes they own. */
export function homesThatCount(def: FormDef, homes: HomeRow[]): HomeRow[] {
  const seen = new Set<string>();
  return homes.filter((h) => (whoFor(def) !== 'owners' || h.role === 'owner') && !seen.has(h.id) && Boolean(seen.add(h.id)));
}

/**
 * The home staff typed for an answer that came on paper or by phone. A home the site doesn't know
 * yet is kept as its address. `taken` means that home has an answer already.
 */
export async function homeForStaff(db: Database, key: string, typedPlace: string): Promise<{ home?: { id: string; label: string }; place: string; taken: boolean }> {
  const place = cleanAddress(typedPlace);
  const home = await db.prepare('SELECT id, label FROM homes WHERE lower(label) = lower(?)').bind(place).first<{ id: string; label: string }>();
  const taken = await db.prepare('SELECT 1 AS yes FROM form_answers WHERE form_key = ? AND removed_at IS NULL AND (home_id = ? OR lower(place) = lower(?))').bind(key, home?.id ?? '', place).first();
  return { home: home ?? undefined, place, taken: Boolean(taken) };
}

/** Open forms started by staff that this person can answer and hasn't yet, for their home page. */
export async function waitingFor(db: Database, pack: Pack, personId: string, homes: HomeRow[], now = new Date()): Promise<LiveForm[]> {
  if (!pack.forms) return [];
  const open = (await listForms(db, pack, now)).filter((f) => f.started && f.open && whoFor(f.def) !== 'staff' && (!perHome(f.def) || homesThatCount(f.def, homes).length));
  if (!open.length) return [];
  const homeIds = [...new Set(homes.map((h) => h.id))];
  const marks = homeIds.map(() => '?').join(', ') || "''";
  const done = (await db.prepare(`SELECT form_key, home_id FROM form_answers WHERE removed_at IS NULL AND (person_id = ? OR home_id IN (${marks}))`).bind(personId, ...homeIds).all<{ form_key: string; home_id: string | null }>()).results;
  return open.filter((f) => {
    const mine = done.filter((d) => d.form_key === f.key);
    return perHome(f.def) ? homesThatCount(f.def, homes).some((h) => !mine.some((d) => d.home_id === h.id)) : !mine.length;
  });
}

// ---------------------------------------------------------------------------
// Totals

export interface Total {
  label: string;
  /** For choices: each answer and how many picked it. For numbers: the sum. */
  counts?: Array<{ option: string; n: number }>;
  sum?: number;
  answered: number;
}

/** Adds up the questions that can be added up: picks and numbers. */
export function totals(def: FormDef, rows: AnswerRow[]): Total[] {
  const sets = rows.map((r) => new Map((parseAnswers(r.answers) || []).map((a) => [a.id, a.value])));
  const out: Total[] = [];
  for (const f of def.sections.flatMap((s) => s.fields)) {
    const values = sets.map((s) => s.get(f.id)).filter((v) => v !== undefined);
    if (f.type === 'number') out.push({ label: f.label, sum: values.reduce((n, v) => n + Number(v), 0), answered: values.length });
    if (f.type !== 'choice' && f.type !== 'choices') continue;
    const picks = values.flat();
    const options = [...new Set([...f.options!, ...picks])];
    out.push({ label: f.label, counts: options.map((option) => ({ option, n: picks.filter((p) => p === option).length })), answered: values.length });
  }
  return out;
}

/** Every answer as rows for a spreadsheet. */
export function answerTable(def: FormDef, rows: AnswerRow[]): string[][] {
  const fields = def.sections.flatMap((s) => s.fields).filter((f) => f.type !== 'files');
  const who: Array<[string, (r: AnswerRow) => string]> = [
    ['Name', (r) => r.name || ''],
    [perHome(def) ? 'Home' : 'Address', (r) => r.place || ''],
    ['Email', (r) => r.email || r.person_email || ''],
    ['Phone', (r) => r.phone || ''],
    ['Added by', (r) => r.added_by || ''],
  ];
  const used = who.filter(([, get]) => rows.some(get));
  return [
    ['Received', ...used.map(([name]) => name), ...fields.map((f) => plainWords(f.label))],
    ...rows.map((r) => {
      const values = new Map((parseAnswers(r.answers) || []).map((a) => [a.id, Array.isArray(a.value) ? a.value.join('; ') : a.value]));
      return [r.updated_at, ...used.map(([, get]) => get(r)), ...fields.map((f) => values.get(f.id) || '')];
    }),
  ];
}
