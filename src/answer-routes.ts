// The addresses of the knowledge base: /faq for people, /faq.md for other tools, and /desk/answers
// for staff. index.ts checks the staff sign-in before the desk's side runs.

import type { DeskUser } from './access.ts';
import type { AiBinding, AnswerDraft } from './ask.ts';
import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import { draftAnswer } from './ask.ts';
import { dueDate, today } from './clocks.ts';
import { searchLibrary } from './library.ts';
import { slugify } from './markdown.ts';
import { timeZoneOf } from './requests.ts';
import { stamp } from './signin.ts';
import { versionLine } from './skill.ts';
import {
  actOn, addAnswer, addNote, ANSWER_ID, ANSWER_MAX, answerProblems, answersMoved, changedFields, cleanBody, deskAnswer, deskAnswers, findNote, isDate, LAST_CHECKED, listFrom, logOf, nextCheck, noteDone, openNotes,
  packAnswers, planImport, publishedAnswers, readAnswerFile, saveVersions, searchAnswers, tagCounts, versionOf, writeAnswerFile, type Answer, type AnswerText, type NoteRow, type Save,
} from './answers.ts';
import { addLink, homeLinks, LABEL_MAX, linkChoices, linkProblems, LINKS_MAX, linkStates, moveLink, removeLink, saveLink, type LinkText } from './home-links.ts';
import { homeLinksPage, LINKS_PATH, suggestCard, suggestedNow, type LinksDesk } from './pages-home-links.ts';
import { answerPage, deskAnswersPage, editorPage, faqAll, faqHome, importAnswersPage, inShow, SHOWS, suggestPage, suggestThanks, typedFor, type EditorParts, type Show, type Typed } from './pages-answers.ts';

export const FAQ_PATH = /^\/faq(?:\.md|\/([a-z0-9][a-z0-9-]{0,63}))?$/;

export interface AnswerHttp {
  /** A page anyone may keep for a moment, but must ask for again, so an edit shows right away. */
  open(body: string, status?: number): Response;
  /** A page for one person: never kept. `check` lets it load the check that the sender is a person. */
  page(body: string, status?: number, check?: boolean): Response;
  text(body: string): Response;
  redirect(location: string): Response;
  refused(status: number, text: string): Response;
  readForm(request: Request, limit?: number): Promise<FormData | null>;
  notFound(): Response;
}

/** What guards the form anyone can send. */
export interface Guards {
  /** Safe HTML for inside the form, or ''. */
  check: string;
  /** What's wrong with this sender or how often they send. Empty when it may go through. */
  problems(form: FormData): Promise<string[]>;
}

const word = (url: URL, k: string, max = 64) => (url.searchParams.get(k) || '').trim().slice(0, max);

/** What /faq.md says: the published answers, and the version of the AI helper's download if there is one. */
export function answersAsFile(pack: Pack, all: Answer[]): string {
  const file = packAnswers(pack);
  return writeAnswerFile(file.title || `${pack.community.name}: questions and answers`, [file.intro, versionLine(pack)].filter(Boolean).join('\n\n'), all, pack.community.homeTypes);
}

/** /faq, one answer, /faq/suggest and /faq.md. */
export async function answerRoutes(request: Request, url: URL, path: string, db: Database | undefined, pack: Pack, guards: Guards, http: AnswerHttp, now = new Date()): Promise<Response> {
  const isPost = request.method === 'POST';
  const id = FAQ_PATH.exec(path)?.[1];
  if (isPost && id !== 'suggest') return http.refused(405, 'Nothing to send here.');
  const all = await publishedAnswers(db, pack);
  const day = today(timeZoneOf(pack), now);

  if (path === '/faq.md') {
    return http.text(answersAsFile(pack, all));
  }

  if (id === 'suggest') {
    if (!db) return http.redirect('/request?kind=question');
    if (url.searchParams.has('sent')) return http.page(suggestThanks(pack));
    const form = isPost ? await http.readForm(request) : null;
    if (isPost && (!form || String(form.get('website') || ''))) return http.refused(400, 'That form could not be read.');
    const about = all.find((a) => a.id === (form ? String(form.get('answer') || '') : word(url, 'answer'))) || null;
    const text = form ? cleanBody(String(form.get('text') || '')) : word(url, 'text', ANSWER_MAX.note);
    const page = (problems: string[], status = 200) => http.page(suggestPage(pack, about, text, problems, guards.check), status, Boolean(guards.check));
    if (!form) return page([]);
    if (text.length < 5 || !/\p{L}/u.test(text)) return page(['Write a few words first.'], 422);
    if (text.length > ANSWER_MAX.note) return page([`Keep it under ${ANSWER_MAX.note} characters.`], 422);
    const problems = await guards.problems(form);
    if (problems.length) return page(problems, 422);
    if (!(await addNote(db, about?.id ?? null, text, stamp(now)))) return page(['A lot of notes are waiting to be read just now. Please try again in a few days, or send a request.'], 503);
    return http.redirect('/faq/suggest?sent=1');
  }

  if (id) {
    const answer = all.find((a) => a.id === id);
    return answer ? http.open(answerPage(pack, answer, all, day)) : http.notFound();
  }

  if (word(url, 'view') === 'all') return http.open(faqAll(pack, all, packAnswers(pack).intro));
  const q = word(url, 'q', 200);
  const home = pack.community.homeTypes.some((t) => t.id === word(url, 'home')) ? word(url, 'home') : '';
  const view = { q, home, topic: q ? '' : slugify(word(url, 'topic')), tag: q ? '' : slugify(word(url, 'tag')) };
  const results = q ? searchAnswers(all.filter((a) => !home || !a.homes.length || a.homes.includes(home)), q, all.length) : null;
  const docs = q && db && pack.library ? (await searchLibrary(db, q, { limit: 3 })).hits : [];
  return http.open(faqHome(pack, all, view, results, docs, packAnswers(pack).intro));
}

/** The editor's fields as an answer. */
function answerFrom(t: Typed, known: string[]): AnswerText {
  // A tag typed with other capitals is the same tag.
  const sameTag = (tag: string) => known.find((k) => slugify(k) === slugify(tag)) ?? tag;
  const line = (s: string) => listFrom(s, /\n/)[0] || '';
  return {
    question: line(t.question), topic: line(t.topic), body: cleanBody(t.body), tags: [...new Set(listFrom(t.tags).map(sameTag))], words: listFrom(t.words), sources: listFrom(t.sources, /\n/), homes: t.homes,
  };
}

function typedIn(form: FormData): Typed {
  const get = (k: string, max: number) => String(form.get(k) || '').slice(0, max);
  return {
    question: get('question', 1000), topic: get('topic', 200), body: get('body', 20_000), tags: get('tags', 1000), words: get('words', 4000), sources: get('sources', 6000), check_on: get('check_on', 20),
    homes: form.getAll('homes').map(String).slice(0, 20),
  };
}

const NOTICES: Record<string, string> = {
  published: 'Published. The site shows it now.',
  drafted: 'Saved as a draft. The site hasn’t changed.',
  dropped: 'The draft is gone. Its text is still in the history.',
  hidden: 'It’s off the site. Its text is still here, and you can publish it again.',
  checked: 'Noted. It’s due for another check a year from now.',
  restored: 'That text is now the draft. Publish it when you’re ready.',
  same: 'Nothing had changed, so nothing was saved.',
  moved: 'The answers are here now. Edit any of them below.',
  saved: 'Saved.',
  done: 'The note is marked done.',
  suggested: 'It’s one of the suggested questions on the home page.',
};
const STALE = 'Someone changed this answer after you opened it. Your text is still in the form. Look at what they did in the history, then save again.';
const STALE_STEP = 'Someone changed this answer after you opened it, so nothing was done. This is how it is now.';

const LINK_NOTICES: Record<string, string> = {
  added: 'Added at the end of the list.',
  saved: 'Saved.',
  moved: 'Moved.',
  removed: 'It’s off the list.',
};

/** /desk/answers/suggested: the suggested questions on the home page. */
async function suggestedRoutes(form: FormData | null, url: URL, db: Database, pack: Pack, user: DeskUser, http: AnswerHttp, by: { actor: string; at: string; today: string }): Promise<Response> {
  let links = await homeLinks(db, pack);
  const choices = linkChoices(pack, await publishedAnswers(db, pack));
  const page = async (problems: string[] = [], typed?: LinksDesk['typed'], notice = '') =>
    http.page(homeLinksPage(pack, { links: await linkStates(db, pack, links, Number(by.today.slice(5, 7))), choices, canAct: user.canAct, problems, notice, typed }), problems.length ? 422 : 200);
  if (!form) {
    const did = word(url, 'did');
    return page([], links.find((l) => l.id === Number(word(url, 'change'))), Object.hasOwn(LINK_NOTICES, did) ? LINK_NOTICES[did] : '');
  }
  const action = String(form.get('action') || '');
  const back = (did: string, id?: number) => http.redirect(`${LINKS_PATH}?did=${did}${id ? `#link-${id}` : ''}`);
  const old = links.find((l) => l.id === Number(form.get('id')));
  if (action !== 'add' && !old) return page(['That one isn’t on the list any more. This is how the list is now.']);
  if (action === 'remove') return removeLink(db, pack, old!.id, by).then(() => back('removed'));
  if (action === 'up' || action === 'down') return moveLink(db, pack, old!.id, action === 'up' ? -1 : 1, by).then(() => back('moved', old!.id));
  if (action !== 'add' && action !== 'save') return http.refused(400, 'Unknown action.');

  const month = (k: string) => {
    const n = Number(form.get(k));
    return Number.isInteger(n) && n >= 1 && n <= 12 ? n : null;
  };
  // An answer's own page says which answer it is. The list's page sends the address that was picked.
  const answer = String(form.get('answer') || '');
  const typed: LinkText = {
    label: String(form.get('label') || '').slice(0, LABEL_MAX * 4).replace(/\s+/g, ' ').trim(),
    href: answer ? `/faq/${answer}` : String(form.get('href') || ''), from_month: month('from_month'), to_month: month('to_month'),
  };
  const adding = action === 'add';
  const problems = linkProblems(typed, [...choices.map((c) => c.href), ...(old && !adding ? [old.href] : [])]);
  const same = adding || typed.href !== old!.href ? links.find((l) => l.href === typed.href) : undefined;
  if (same) problems.push(`“${same.label}” already opens that. Change it instead.`);
  if (adding && links.length >= LINKS_MAX) problems.push('The list is full. Take one off first.');
  const again = { ...typed, id: adding ? null : old!.id };
  if (problems.length) return page(problems, again);
  if (!(await (adding ? addLink(db, pack, typed, by) : saveLink(db, pack, old!.id, typed, by)))) {
    links = await homeLinks(db, pack);
    return page(['Someone else changed the list just now, so this wasn’t saved. Look at how it is, then try again.'], again);
  }
  if (!adding) return back('saved', old!.id);
  return answer ? http.redirect(`/desk/answers/${answer}?did=suggested`) : back('added');
}

export interface AnswerAi {
  ai?: AiBinding;
  model?: string;
  log(data: Record<string, unknown>): void;
}

/** /desk/answers: what needs someone, writing and editing, and bringing in a file. */
export async function deskAnswerRoutes(request: Request, url: URL, path: string, db: Database, pack: Pack, user: DeskUser, http: AnswerHttp, { ai, model, log }: AnswerAi, now = new Date()): Promise<Response> {
  const isPost = request.method === 'POST';
  const staff = user.who;
  const day = today(timeZoneOf(pack), now);
  const at = stamp(now);
  const by = { actor: staff, at, today: day };
  // A whole file goes through the import form, once typed and once again to confirm.
  const form = isPost ? await http.readForm(request, path === '/desk/answers/import' ? ANSWER_MAX.file * 3 : undefined) : null;
  if (isPost && !form) return http.refused(400, 'That form could not be read.');
  const action = String(form?.get('action') || '');
  const did = word(url, 'did');
  const notice = !isPost && Object.hasOwn(NOTICES, did) ? NOTICES[did] : '';
  const file = packAnswers(pack);

  if (path === LINKS_PATH) return suggestedRoutes(form, url, db, pack, user, http, by);

  if (path === '/desk/answers') {
    if (action === 'note-done') {
      await noteDone(db, Number(form!.get('note')), staff, at);
      return http.redirect('/desk/answers?did=done#notes');
    }
    const moved = await answersMoved(db);
    if (action === 'bring-in') {
      if (!moved) await saveVersions(db, file.answers.map((a) => ({ ...a, seen: 0 })), { ...by, publish: true, how: 'file', keepChecked: true });
      return http.redirect('/desk/answers?did=moved');
    }
    if (isPost) return http.refused(400, 'Unknown action.');
    const all = await deskAnswers(db);
    const q = word(url, 'q', 200);
    const show = (Object.hasOwn(SHOWS, word(url, 'show')) ? word(url, 'show') : 'all') as Show;
    const topic = slugify(word(url, 'topic'));
    let shown = all.filter((a) => inShow(a, show, day) && (!topic || slugify(a.topic) === topic));
    if (q) {
      const ids = searchAnswers(shown, q, shown.length).hits.map((h) => h.answer.id);
      shown = ids.map((i) => shown.find((a) => a.id === i)!);
    }
    return http.page(deskAnswersPage(pack, all, shown, { q, topic, show }, { moved, inPack: file.answers.length, notes: await openNotes(db), canAct: user.canAct, today: day, notice, suggested: suggestedNow(await linkStates(db, pack, await homeLinks(db, pack), Number(day.slice(5, 7))), user.canAct) }));
  }

  // The first answer saved here would hide every one in the pack's file, so those come in first.
  if (file.answers.length && !(await answersMoved(db))) return http.redirect('/desk/answers');

  if (path === '/desk/answers/import') {
    let have = await deskAnswers(db);
    const packHasMore = have.length ? file.answers.filter((a) => !have.some((h) => h.id === a.id)).length : 0;
    const text = action === 'from-pack' ? pack.faq || '' : String(form?.get('text') || '');
    const page = (problems: string[], rest: Partial<Parameters<typeof importAnswersPage>[1]> = {}) => http.page(importAnswersPage(pack, { text, problems, packHasMore, ...rest }), problems.length ? 422 : 200);
    if (!isPost) return page([]);
    if (text.length > ANSWER_MAX.file) return page([`That's too long. Bring in up to ${ANSWER_MAX.file.toLocaleString('en-US')} characters at a time.`]);
    const read = readAnswerFile(text, pack.community.homeTypes);
    if (read.problems.length) return page(read.problems.slice(0, 20));
    if (!read.answers.length) return page(['No questions were found. Each one starts with “### ” under a topic that starts with “## ”.']);
    // Every change to any answer moves the stamp.
    const compare = (problems: string[] = []) => page(problems, { plan: planImport(read.answers, have), stamp: have.reduce((sum, h) => sum + h.rev, 0) });
    const changed = 'Someone changed an answer since you looked, so nothing was saved. Here is what the file would change now.';
    if (action !== 'publish' && action !== 'drafts') return compare();
    if (Number(form!.get('stamp')) !== have.reduce((sum, h) => sum + h.rev, 0)) return compare([changed]);
    const plan = planImport(read.answers, have);
    const edits = action === 'publish' ? plan.changed : plan.changed.filter((c) => c.fields.some((f) => f !== LAST_CHECKED));
    const items: Save[] = [...plan.added.map((a) => ({ ...a, seen: 0 })), ...edits.map((c) => ({ ...c.answer, seen: c.before.rev }))];
    const saved = await saveVersions(db, items, { ...by, publish: action === 'publish', how: 'file', keepChecked: true });
    if (items.length && !saved.length) {
      have = await deskAnswers(db);
      return compare([changed]);
    }
    return http.redirect(`/desk/answers?did=saved${action === 'drafts' ? '&show=drafts' : ''}`);
  }

  const id = /^\/desk\/answers\/([a-z0-9][a-z0-9-]{0,63})$/.exec(path)?.[1];
  if (!id) return http.notFound();
  const isNew = id === 'new';
  const answer = !isNew && ANSWER_ID.test(id) ? await deskAnswer(db, id) : null;
  if (!isNew && !answer) return http.notFound();

  const others = await deskAnswers(db);
  const tags = tagCounts(others).map((t) => t.tag);
  const note: NoteRow | null = isNew ? await findNote(db, Number(isPost ? form!.get('note') || NaN : word(url, 'note') || NaN)) : null;
  const typed: Typed = isPost && action !== 'restore' && form!.has('question') ? typedIn(form!)
    : answer ? typedFor({ ...answer, checkOn: nextCheck(answer) })
    : { question: note && !note.answer_id ? note.text.split('\n')[0].slice(0, ANSWER_MAX.question) : '', topic: '', body: '', tags: '', words: '', sources: '', homes: [], check_on: '' };
  const helper = Boolean(form?.get('helper'));
  const editor = async (problems: string[], extra: Partial<EditorParts> = {}, status = problems.length ? 422 : 200) => {
    const past = answer && !isPost && word(url, 'version') ? await versionOf(db, answer.id, Number(word(url, 'version'))) : null;
    return http.page(editorPage(pack, {
      typed, problems, notice, helper, note, tags, past,
      topics: [...new Set(others.map((a) => a.topic))], canAct: user.canAct, aiOn: Boolean(ai && pack.library), today: day,
      suggest: answer?.live && user.canAct ? suggestCard(answer, await homeLinks(db, pack)) : '',
      answer: answer ?? undefined, log: answer ? await logOf(db, answer.id) : [],
      liveText: answer?.live && answer.draft ? await versionOf(db, answer.id, answer.live) : null, ...extra,
    }), status);
  };
  if (!isPost) return editor([]);

  if (action === 'ai' && isNew && ai && pack.library) {
    const question = typed.question.replace(/\s+/g, ' ').trim().slice(0, ANSWER_MAX.question);
    if (question.length < 5) return editor(['Type the question first.']);
    const draft = await draftAnswer({ db, ai, model, communityName: pack.community.name, homeTypes: pack.community.homeTypes, answers: await publishedAnswers(db, pack), maintenance: pack.maintenance }, question);
    log({ event: 'answer-draft', status: draft.status, sources: draft.sources.length, neurons: Math.round(draft.neurons * 10) / 10 });
    const filled: Typed = { ...typed, question, body: draft.body, sources: draft.from.join('\n'), words: draft.words.join(', ') };
    return editor(draft.status === 'answered' ? [] : [AI_PROBLEMS[draft.status]], { typed: filled, draft, helper: draft.status === 'answered' });
  }

  const here = `/desk/answers/${id}`;
  const seen = Number(form!.get('seen'));
  const stale = () => editor([form!.has('question') ? STALE : STALE_STEP], {}, 409);
  // Before anything else: showing the form again would make an old page look like a new one.
  if (answer && seen !== answer.rev) return stale();

  if (answer && action === 'restore') {
    const old = await versionOf(db, id, Number(form!.get('version')));
    if (!old) return editor(['That text is no longer here.']);
    const { question, topic, body, tags: t, words, homes, sources } = old;
    const saved = await saveVersions(db, [{ id, question, topic, body, tags: t, words, homes, sources, seen, checkOn: nextCheck(answer) }], { ...by, publish: false, how: 'restored' });
    return saved.length ? http.redirect(`${here}?did=restored`) : stale();
  }
  if (answer && (action === 'check' || action === 'hide' || action === 'drop')) {
    const done = await actOn(db, id, action, seen, { ...by, checkOn: dueDate(day, 365, 'calendar') });
    return done ? http.redirect(`${here}?did=${{ check: 'checked', hide: 'hidden', drop: 'dropped' }[action]}`) : stale();
  }
  if (action !== 'publish' && action !== 'draft' && action !== 'preview') return editor(['Unknown action.']);

  const text = answerFrom(typed, tags);
  const checkOn = typed.check_on.trim() || null;
  const problems = answerProblems(text, pack.community.homeTypes);
  if (checkOn && !isDate(checkOn)) problems.push('Choose a day for the next check, or leave it empty.');
  if (action === 'publish' && checkOn && checkOn <= day) problems.push('The next check has to be after today. Choose a later day, or leave it empty.');
  if (problems.length) return editor(problems);
  if (action === 'preview') return editor([], { preview: text });

  const publish = action === 'publish';
  const save = { ...by, publish, how: helper ? 'helper' : 'typed' } as const;
  if (!answer) {
    const added = await addAnswer(db, { ...text, checkOn }, save);
    if (!added) return editor(['Another question already uses these words. Change the question a little and save again.']);
    if (note) await noteDone(db, note.id, staff, at);
    return http.redirect(`/desk/answers/${added}?did=${publish ? 'published' : 'drafted'}`);
  }
  // The same words again need no new version: a waiting draft goes live as it is, or only the date is new.
  if (!changedFields(text, answer).length) {
    const sameDate = checkOn === nextCheck(answer);
    const onSite = answer.live !== null && answer.draft === null;
    if (sameDate && (!publish || onSite)) return http.redirect(`${here}?did=same`);
    if (sameDate) return (await actOn(db, id, 'publish', seen, by)) ? http.redirect(`${here}?did=published`) : stale();
    if (publish && onSite) return (await actOn(db, id, 'date', seen, { ...by, checkOn })) ? http.redirect(`${here}?did=saved`) : stale();
  }
  const saved = await saveVersions(db, [{ ...text, id, seen, checkOn }], save);
  return saved.length ? http.redirect(`${here}?did=${publish ? 'published' : 'drafted'}`) : stale();
}

const AI_PROBLEMS: Record<Exclude<AnswerDraft['status'], 'answered'>, string> = {
  'not-found': "The documents don't seem to answer that, so there's no draft. What came closest is listed on this page.",
  'no-sources': 'Nothing in the published answers or documents matches that question. Try other words, or write the answer yourself.',
  unavailable: "The AI helper can't write a draft right now. What came closest is listed on this page.",
};
