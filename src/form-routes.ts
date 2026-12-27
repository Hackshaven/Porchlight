// The addresses of the community pack's forms: /forms for people, /desk/forms for staff.
// index.ts checks the staff sign-in before the desk's side runs, and lends the pieces both kinds
// of request form share (the rate limit, the check that the sender is a person, files, emails).

import type { DeskUser } from './access.ts';
import type { Database } from './db.ts';
import type { PreparedFile } from './files.ts';
import type { NewRequest } from './requests.ts';
import type { Person } from './signin.ts';
import type { Pack } from './types.ts';
import { QUESTION_MAX } from './ask.ts';
import { today } from './clocks.ts';
import { toCsv } from './csv.ts';
import { homeLabels, homesFor, type HomeRow } from './homes.ts';
import { timeZoneOf } from './requests.ts';
import {
  answerCounts, answersFor, answerTable, changeForm, closedForms, closeForm, earlierAnswers, fieldOf, findForm, homeForStaff, homesThatCount, inputName, openForms, perHome, readAbout, readAnswers,
  removeAnswer, reopenForm, requestCounts, requestFrom, saveAnswers, startForm, totals, typedAgain, typedFrom, whoFor, type LiveForm, type Typed,
  FORM_MAX,
} from './forms.ts';
import { addPage, deskForm, deskForms, fillPage, formsPage, shutPage, startPage, thanksPage } from './pages-forms.ts';

export const FORM_PATH = /^\/forms(?:\/([a-z0-9][a-z0-9-]{0,63}(?:\/[a-z0-9][a-z0-9-]{0,63})?))?$/;
const DESK_PATH = /^\/desk\/forms\/([a-z0-9][a-z0-9-]{0,63}(?:\/[a-z0-9][a-z0-9-]{0,63})?)(\.csv)?$/;

export interface FormHttp {
  /** `check` lets the page load the check that the sender is a person, and `spot` the script for marking a spot. */
  page(body: string, status?: number, needs?: { check?: boolean; spot?: boolean }): Response;
  redirect(location: string): Response;
  refused(status: number, text: string): Response;
  readForm(request: Request): Promise<FormData | null>;
  notFound(): Response;
  download(body: string, filename: string, type: string): Response;
}

/** What index.ts lends to any page that takes something from the public (see `sending` there). */
export interface Sending {
  person: Person | null;
  /** Safe HTML for inside the form, or ''. */
  check: string;
  uploads: boolean;
  /** Without uploads, the note beside a box for files that is switched off, or '' for no box. */
  filesOff: string;
  emailsSender: boolean;
  /** Staff can ask an AI about a request, so the forms say so. */
  aiHelps: boolean;
  /**
   * Reads what was posted. A Response answers a post that can't be read. Without a form, it wasn't read
   * because its files were too large, or because this address has sent too many.
   */
  read(): Promise<{ form: FormData } | { form: null; problems: string[]; status: 413 | 429 } | Response>;
  /** The problem, if this address has sent too many forms in the last minute. */
  tooMany(): Promise<string[]>;
  /** The problem, if nothing shows that the sender is a person. */
  noPerson(form: FormData): Promise<string[]>;
  /** Checks the files that came with a form. */
  files(form: FormData): Promise<{ files: PreparedFile[]; problems: string[] }>;
  /** What to say when a form with files comes back with a problem. */
  chooseAgain(form: FormData): string[];
  /**
   * Saves a request with its files, sends the emails and goes to its private page. With `kept`, nothing is
   * saved unless its condition holds at that moment, and `instead` answers when it doesn't.
   */
  send(request: NewRequest, files: PreparedFile[], kept?: { sql: string; values: unknown[]; instead: () => Response }): Promise<Response>;
}

async function mayAnswer(db: Database, form: LiveForm, person: Person | null): Promise<HomeRow[]> {
  return perHome(form.def) && person ? homesThatCount(form.def, await homesFor(db, person.id)) : [];
}

/** /forms, and one form. */
export async function formRoutes(request: Request, url: URL, key: string | undefined, db: Database, pack: Pack, signinOn: boolean, sending: Sending, http: FormHttp, now = new Date()): Promise<Response> {
  const isPost = request.method === 'POST';
  const { person } = sending;

  if (!key) {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const open = (await openForms(db, pack, now)).filter((f) => whoFor(f.def) !== 'staff');
    const homes = person ? await homesFor(db, person.id) : [];
    const mine = open.filter((f) => !perHome(f.def) || homesThatCount(f.def, homes).length);
    return http.page(formsPage(pack, mine, !person && signinOn && mine.length < open.length));
  }

  const form = await findForm(db, pack, key, now);
  if (!form || whoFor(form.def) === 'staff') return http.notFound();
  const homes = await mayAnswer(db, form, person);
  const allowed = !perHome(form.def) || homes.length > 0;
  if (!isPost && allowed && url.searchParams.has('sent')) return http.page(thanksPage(pack, form, Boolean(person)));
  if (!form.open) return http.page(shutPage(pack, form, 'closed'), isPost ? 409 : 200);
  if (!allowed) return http.page(shutPage(pack, form, person ? 'no-home' : signinOn ? 'sign-in' : 'sign-in-off'), isPost ? 403 : 200);

  const isRequest = form.def.becomes === 'request';
  const earlier = person && !isRequest ? await earlierAnswers(db, form, person.id, homes) : [];
  const page = (typed: Typed, problems: string[], status = 200) =>
    http.page(fillPage(pack, form, { typed, problems, signedInAs: person?.email, homes, earlier, personId: person?.id, check: sending.check, uploads: sending.uploads, filesOff: sending.filesOff, emailsSender: sending.emailsSender, aiHelps: sending.aiHelps }), status, { check: Boolean(sending.check), spot: Boolean(fieldOf(form.def, 'spot')) });

  if (!isPost) {
    // People see their own earlier answer to change it, never someone else's in the same home.
    const own = earlier.length === 1 && earlier[0].person_id === person?.id ? earlier[0] : null;
    const typed: Typed = own ? { ...typedAgain(own), home: own.home_id ? [own.home_id] : [] } : {};
    if (person && !own) {
      const linked = isRequest ? new Map((await homesFor(db, person.id)).map((h) => [h.id, h.label])) : new Map<string, string>();
      if (person.display_name) typed.name = [person.display_name];
      if (person.phone) typed.phone = [person.phone];
      typed.email = [person.email];
      if (linked.size === 1) typed.place = [...linked.values()];
    }
    // "Report a problem with this" brings the part it was pressed for.
    const part = url.searchParams.get('part');
    const asks = fieldOf(form.def, 'part');
    if (part && asks) typed[inputName(asks)] = [part];
    // The Ask page brings what someone typed there (docs/ask.md): as the subject if it fits, or as the description.
    const words = url.searchParams.get('words')?.trim().slice(0, QUESTION_MAX);
    const fields = form.def.sections.flatMap((s) => s.fields);
    const subject = fields.find((f) => f.id === form.def.subject && f.type === 'text');
    const place = [subject, fields.find((f) => f.type === 'paragraph')].find((f) => f && words && words.length <= (f.max ?? FORM_MAX[f.type as 'text' | 'paragraph']));
    if (isRequest && words && place) typed[inputName(place)] = [words];
    return page(typed, []);
  }

  const got = await sending.read();
  if (got instanceof Response) return got;
  if (!got.form) return page({}, got.problems, got.status);
  const typed = typedFrom(got.form);
  const again = sending.chooseAgain(got.form);
  const tooMany = await sending.tooMany();
  if (tooMany.length) return page(typed, [...tooMany, ...again], 429);
  const { answers, problems } = readAnswers(form.def, typed, pack);
  const { about, problems: aboutProblems } = readAbout(form.def, typed);
  problems.unshift(...aboutProblems);
  const home = perHome(form.def) ? homes.find((h) => h.id === typed.home?.[0]) : undefined;
  if (perHome(form.def) && !home) problems.unshift('Choose which home this is for.');
  if (!problems.length) problems.push(...(await sending.noPerson(got.form)));
  const attached = isRequest ? await sending.files(got.form) : { files: [], problems: [] };
  problems.push(...attached.problems);
  if (problems.length) return page(typed, [...problems, ...again], 422);

  if (isRequest) return sending.send(requestFrom(form.def, answers, about), attached.files);
  const saved = await saveAnswers(db, form, today(timeZoneOf(pack), now), { personId: person?.id, home, about }, answers, now);
  if (saved !== 'saved') return http.page(shutPage(pack, form, 'closed'), 409);
  return http.redirect(`/forms/${form.key}?sent=1`);
}

const alreadyHas = (place: string) => `${place} already has an answer. If this one replaces it, remove that one first.`;

/** /desk/forms: starting forms, and what came in. */
export async function deskFormRoutes(request: Request, url: URL, path: string, db: Database, pack: Pack, user: DeskUser, http: FormHttp, now = new Date()): Promise<Response> {
  const isPost = request.method === 'POST';
  const staff = user.who;
  const posted = isPost ? await http.readForm(request) : null;
  if (isPost && !posted) return http.refused(400, 'That form could not be read.');
  const typed = posted ? typedFrom(posted) : {};

  if (path === '/desk/forms') {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const [answers, requests] = [await answerCounts(db), await requestCounts(db)];
    const closed = await closedForms(db, pack, url.searchParams.get('closed') === 'all' ? 5000 : 50, now);
    const forms = [...(await openForms(db, pack, now)), ...closed.forms].map((f) => {
      const count = (f.def.becomes === 'request' ? requests : answers).get(f.key);
      return { ...f, answers: count?.n ?? 0, last: count?.last ?? null };
    });
    return http.page(deskForms(pack, forms, user.canAct, closed.more));
  }

  if (path === '/desk/forms/new') {
    const from = isPost ? typed.from?.[0] : url.searchParams.get('from');
    const def = (pack.forms || []).find((f) => f.id === from && f.template);
    if (!def) return http.notFound();
    if (!isPost) return http.page(startPage(pack, def, {}, []));
    const made = await startForm(db, pack, def, staff, typed, now);
    if ('problems' in made) return http.page(startPage(pack, def, typed, made.problems), 422);
    return http.redirect(`/desk/forms/${made.key}?started=1`);
  }

  const [, key, csv] = DESK_PATH.exec(path) || [];
  const form = key ? await findForm(db, pack, key, now) : null;
  if (!form || form.def.becomes !== 'answers') return http.notFound();
  const here = `/desk/forms/${form.key}`;

  if (csv) {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const name = `${form.key.replace('/', '-')}-${today(timeZoneOf(pack), now)}.csv`;
    return http.download(toCsv(answerTable(form.def, await answersFor(db, form.key))), name, 'text/csv; charset=utf-8');
  }

  const adding = async (problems: string[] = []) => http.page(addPage(pack, form, typed, problems, perHome(form.def) ? await homeLabels(db) : []), problems.length ? 422 : 200);
  // Where each home has one answer, closing the form ends the count, on paper too.
  const canAdd = form.open || !perHome(form.def);
  const closedNow = 'This form is closed. Open it again to add an answer.';
  let problems: string[] = [];
  if (isPost) {
    const action = typed.action?.[0];
    if (action === 'add' && canAdd) {
      const { answers, problems: wrong } = readAnswers(form.def, typed);
      const { about, problems: aboutWrong } = readAbout(form.def, typed);
      wrong.unshift(...aboutWrong);
      let home: { id: string; label: string } | undefined;
      if (perHome(form.def)) {
        const found = await homeForStaff(db, form.key, (typed.place?.[0] || '').slice(0, 200));
        if (!found.place) wrong.unshift('Fill in which home it is for.');
        else if (found.taken) wrong.unshift(alreadyHas(found.place));
        about.place = found.place;
        home = found.home;
      }
      if (wrong.length) return adding(wrong);
      const saved = await saveAnswers(db, form, today(timeZoneOf(pack), now), { home, addedBy: staff, about }, answers, now);
      if (saved === 'saved') return http.redirect(`${here}?added=1`);
      return adding([saved === 'taken' ? alreadyHas(about.place || '') : closedNow]);
    }
    if (action === 'remove') {
      await removeAnswer(db, form.key, Number(typed.answer?.[0]), staff, now);
      return http.redirect(`${here}?removed=1`);
    }
    if (action === 'add') problems = [closedNow];
    else if (form.started && (action === 'close' || action === 'reopen' || action === 'change')) {
      if (action === 'close') await closeForm(db, form, staff, now);
      else if (action === 'reopen') await reopenForm(db, pack, form, staff, now);
      else problems = await changeForm(db, pack, form, staff, typed, now);
      if (!problems.length) return http.redirect(here);
    } else problems = ['Unknown action.'];
  }
  if (!isPost && url.searchParams.get('view') === 'add') return user.canAct && canAdd ? adding() : http.redirect(here);

  const rows = await answersFor(db, form.key);
  const has = (k: string) => url.searchParams.has(k);
  const notice = isPost ? '' : has('started') ? 'The form is open. Share its link with the people it is for.' : has('added') ? 'Saved.' : has('removed') ? 'Removed.' : '';
  const settings: Typed = typed.action?.[0] === 'change' ? typed : { title: [form.title], details: [form.details || ''], closes_on: [form.closesOn || ''] };
  return http.page(deskForm(pack, form, { link: `${url.origin}/forms/${form.key}`, rows, totals: whoFor(form.def) === 'staff' ? [] : totals(form.def, rows), typed: settings, problems, notice, canAct: user.canAct }), problems.length ? 422 : 200);
}
