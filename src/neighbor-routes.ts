// The addresses for neighbor cards, Lend a hand and messages (docs/neighbors.md): /neighbors for people
// who signed in and are linked to a home, and /desk/neighbors for whoever checks what they report.
// index.ts only comes here when the pack turns this on, and checks the staff sign-in for the desk's side.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { DeskUser } from './roles.ts';
import { dueDate, today } from './clocks.ts';
import { FORM_LIMIT_PROBLEM } from './guard.ts';
import { homesFor } from './homes.ts';
import { neighborDesk, DESK_NEIGHBORS } from './pages-neighbor-desk.ts';
import { tellCheckers, tellOfMessage, tellOfNote, type NeighborMail } from './neighbor-mail.ts';
import { capital, ENJOY, finds, GROUP_IDS, groupName, inGroup, mayBeOurs, OWN_MAX, OWN_MOST, sameWord, stops, tooMuch } from './neighbor-words.ts';
import {
  addPost, BLANK, cardOf, cardProblems, circle, decideWord, faceById, faceOf, hideCard, hideFrom, mayWrite, MESSAGE_MAX, MOST, newWords, openCases, otherOf, placesFor, POST_MAX, postsFor, readCard, readNote, removeCard, report, reportable,
  saveCard, saveName, sawTalk, settle, shownCards, SPANS, stopPerson, stoppedPeople, suggestions, takeDownPost, talkAsText, talkBetween, talkFor, talksFor, tidy, unreadFor, WHYS, words, writeTo, CARD_MAX,
  type CardText, type Circle, type Face, type NewReport, type PostKind, type PostText, type Verdict,
} from './neighbors.ts';
import {
  cardShown, cardsPage, deletePage, editPage, EMPTY, handPage, handsPage, messagesPage, NEIGHBORS, noHomePage, OPENERS, personPage, postPage, postShown, reportPage, STEP, talkPage, type Draft, type EditView,
} from './pages-neighbors.ts';
import { hasFixes } from './render.ts';
import { timeZoneOf } from './requests.ts';
import { currentPerson, stamp } from './signin.ts';

export interface NeighborHttp {
  /** A page nobody else's browser or cache may keep. */
  page(body: string, status?: number): Response;
  redirect(location: string): Response;
  refused(status: number, text: string): Response;
  readForm(request: Request): Promise<FormData | null>;
  notFound(): Response;
}

export interface NeighborWork {
  /** Null when the site can't send email. */
  mail: NeighborMail | null;
  later: (work: Promise<unknown>) => Promise<void>;
  /** Whether this visitor may send another form now. */
  allowed: () => Promise<boolean>;
  /** The emails of the people trying it out now, or null when it's there for everyone. */
  testers: () => Promise<string[] | null>;
}

export const isNeighborsPath = (path: string): boolean => path === NEIGHBORS || path.startsWith(`${NEIGHBORS}/`);

const CARD = `${NEIGHBORS}/card`;
const HANDS = `${NEIGHBORS}/hands`;
const MESSAGES = `${NEIGHBORS}/messages`;

const NOTICES: Record<string, string> = {
  shared: 'Your card is up. Signed-in neighbors can see it, and you can change or hide it any time.',
  saved: 'Your changes are saved.',
  hidden: 'Saved and hidden. Only you can see your card until you share it.',
  deleted: 'Your card is deleted.',
  hid: "They can't see your card or write to you now. We don't tell them.",
  unhid: 'They can see your card and write to you again.',
  'reported-card': 'Thank you. The card is hidden until someone has looked at it.',
  'reported-line': 'Thank you. That line is hidden until someone has looked at it. The rest of the card is still up.',
  'line-gone': "That line isn't on the card any more, so there's nothing to report.",
  'reported-post': 'Thank you. The post is hidden until someone has looked at it.',
  'reported-talk': 'Thank you. Someone will read this conversation.',
  reported: 'Thank you. Someone will look at it.',
  'too-many': "You've reported a lot today. Someone will look at those first, so please come back to this one tomorrow.",
  down: 'Your post is down.',
  sent: "Sent. If they write back, you'll get an email with a link to this page.",
};

const isSpan = (n: number): n is keyof typeof SPANS => Object.hasOwn(SPANS, n);

/** The day and time of a message, where the community is: "Dec 23, 4:10 PM". */
const whenIn = (pack: Pack) => {
  const words = new Intl.DateTimeFormat('en-US', { timeZone: timeZoneOf(pack), month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return (at: string) => words.format(new Date(at));
};

/** /neighbors and everything under it. */
export async function neighborRoutes(request: Request, url: URL, path: string, db: Database, pack: Pack, http: NeighborHttp, work: NeighborWork, now = new Date()): Promise<Response> {
  const person = await currentPerson(db, request, now);
  if (!person) return http.redirect('/signin?notice=neighbors');
  const me = person.id;
  const isPost = request.method === 'POST';
  const form = isPost ? await http.readForm(request) : null;
  if (isPost && !form) return http.refused(400, 'That form could not be read.');
  // Asked once the form is in, so what is saved goes by who is in a trial now.
  const testers = await work.testers();
  if (testers && !testers.includes(person.email)) return http.notFound();
  const action = String(form?.get('action') || '');
  const line = (k: string, max: number) => String((form ?? url.searchParams).get(k) || '').slice(0, max * 4).replace(/\s+/g, ' ').trim().slice(0, max);
  const text = (k: string, max: number) => String(form?.get(k) || '').slice(0, max * 2).replace(/\r\n?/g, '\n').trim().slice(0, max);
  const did = url.searchParams.get('did') || '';
  const notice = !isPost && Object.hasOwn(NOTICES, did) ? NOTICES[did] : '';

  const homes = await homesFor(db, me);
  if (!homes.length) {
    // Someone who moved away can still take back what they wrote.
    const card = await cardOf(db, me);
    if (path !== `${CARD}/delete` || !card) return http.page(noHomePage(pack, Boolean(card)), 403);
    if (!isPost) return http.page(deletePage(pack, card));
    await removeCard(db, me);
    return http.redirect('/me');
  }

  const day = today(timeZoneOf(pack), now);
  const c = await circle(db, pack, me, testers);
  if (isPost) await work.later(tidy(db, day, now));

  if (path === NEIGHBORS) {
    if (isPost) return http.refused(405, 'Nothing to send here.');
    const cards = shownCards(c);
    const q = line('q', 40);
    const like = GROUP_IDS.find((g) => g === url.searchParams.get('like')) ?? '';
    const found = cards.filter((f) => (!like || inGroup(like, f.likes)) && finds(q, [f.name, f.where, f.ask, ...f.likes, f.pets, f.langs]));
    const n = Number(url.searchParams.get('n'));
    return http.page(cardsPage(pack, {
      circle: c, unread: await unreadFor(db, me), notice, q, like, found, all: cards.length,
      groups: GROUP_IDS.filter((g) => g === like || cards.some((f) => inGroup(g, f.likes))).map((id) => ({ id, name: groupName(id) })),
      most: Number.isInteger(n) && n > STEP && n <= 1000 ? n : STEP,
    }));
  }

  if (path === CARD) return editCard();
  if (path === `${CARD}/delete`) {
    if (!c.mine) return http.redirect(CARD);
    if (!isPost) return http.page(deletePage(pack, c.mine));
    await removeCard(db, me);
    return http.redirect(`${NEIGHBORS}?did=deleted`);
  }

  const [, cardId, reportCard] = /^\/neighbors\/c\/(\d{1,9})(\/report)?$/.exec(path) || [];
  if (cardId) {
    const f = faceById(c, Number(cardId));
    if (f?.person === me) return http.redirect(CARD);
    if (!f?.up) return http.notFound();
    const here = `${NEIGHBORS}/c/${f.id}`;
    if (reportCard) {
      const parts = reportable(f);
      if (isPost) {
        const part = parts.find((p) => p.value === form!.get('part'));
        // Hidden since the page opened, or changed by its owner. Taking the whole card instead would be too much.
        if (!part) return http.redirect(`${here}?did=line-gone`);
        return takeReport({ kind: part.field ? 'line' : 'card', ref: f.id, field: part.field, text: part.text, about: f }, NEIGHBORS);
      }
      return http.page(reportPage(pack, {
        title: `Report ${f.name}'s card`, up: [[NEIGHBORS, 'Neighbors']], action: `${here}/report`, back: here, parts, stop: '', problem: '', shown: cardShown(pack, f),
        what: `Whatever you pick is hidden from everyone until a person has looked at it. If it's one line, the rest of the card stays up. ${f.name} isn't told who reported it.`,
      }));
    }
    const talk = await talkBetween(db, me, f.person);
    const say = url.searchParams.get('say') || '';
    const opener = !isPost && Object.hasOwn(OPENERS, say) ? OPENERS[say].text(f).slice(0, MESSAGE_MAX) : '';
    if (!isPost) return http.page(personPage(pack, c, f, { ...EMPTY, text: opener }, notice, talk));
    if (action === 'hide' || action === 'unhide') {
      await hideFrom(db, me, f.person, action === 'hide', now);
      return http.redirect(`${here}?did=${action === 'hide' ? 'hid' : 'unhid'}`);
    }
    return send(f, '', Boolean(talk?.closed_at), (d, status) => http.page(personPage(pack, c, f, d, '', talk), status));
  }

  if (path === HANDS || path.startsWith(`${HANDS}/`)) return hands();
  if (path === MESSAGES || path.startsWith(`${MESSAGES}/`)) return messages();
  return http.notFound();

  // ---- Your own card

  async function editCard(): Promise<Response> {
    const places = placesFor(pack, homes);
    if (action === 'read') {
      await readNote(db, me);
      return http.redirect(NEIGHBORS);
    }
    if (action === 'just-hide') {
      await hideCard(db, me, now);
      return http.redirect(`${NEIGHBORS}?did=hidden`);
    }
    const known = await words(db);
    const offers = suggestions(c, known);
    let card: CardText = form ? readCard(form, places) : (c.mine ?? BLANK);
    let own: EditView['own'] = { typed: '', problem: '', note: '' };
    // A word still in the box counts, whichever button was pressed.
    const typed = isPost ? line('own', OWN_MAX) : '';
    if (typed) ({ card, own } = addOwn(card, typed, known.blocked, offers.map((o) => o.word)));
    const render = (problem: string, problems: EditView['problems'], status = 200) =>
      http.page(editPage(pack, {
        card: c.mine, text: card, places, preview: previewOf(card, places), problem, problems, own, held: c.held, stopped: c.stopped.has(me),
        enjoy: ENJOY.filter((l) => !stops(l, known.blocked)),
        offers: offers.map((o) => o.word).filter((w) => !card.likes.some((l) => sameWord(l, w))),
        used: offers.filter((o) => o.cards && !ENJOY.includes(o.word)).sort((a, b) => b.cards - a.cards).slice(0, 6),
      }), status);
    if (!isPost) return render('', {});
    const problems = cardProblems(card, known.blocked);
    if (card.likes.filter((l) => !ENJOY.includes(l)).length > OWN_MOST) problems.likes = FULL;
    if (action === 'add' || action === 'preview') return render('', problems);
    if (!(await work.allowed())) return render(FORM_LIMIT_PROBLEM, problems, 429);
    if (action === 'share') {
      if (c.stopped.has(me)) return render("You can't share a card right now. You can still save it for yourself.", problems, 403);
      if (!card.name) return render('Add a first name, or whatever you like to be called.', problems, 422);
      if (own.problem || Object.keys(problems).length) return render('One line needs a change before you share. Look for the note under it.', problems, 422);
      await saveCard(db, me, card, true, now);
      return http.redirect(`${NEIGHBORS}?did=${c.mine?.shared_at ? 'saved' : 'shared'}`);
    }
    if (action !== 'hide') return http.refused(400, 'Unknown action.');
    // Hiding always works, and what only they can see can say anything. A name still shows on posts and messages.
    if (problems.name) {
      if (c.mine?.shared_at) await hideCard(db, me, now);
      return render(c.mine?.shared_at ? 'Your card is hidden now. The name needs a change before the rest is saved.' : 'The name needs a change before this is saved.', { name: problems.name }, 422);
    }
    await saveCard(db, me, { ...card, likes: card.likes.slice(0, ENJOY.length + OWN_MOST) }, false, now);
    return http.redirect(`${NEIGHBORS}?did=hidden`);
  }

  // ---- Lend a hand

  async function hands(): Promise<Response> {
    const posts = await postsFor(db, c, day);
    if (path === HANDS) {
      if (isPost) return http.refused(405, 'Nothing to send here.');
      const q = line('q', 40);
      const span = Number(url.searchParams.get('days'));
      const posted = did === 'posted' && isSpan(span) ? `Your post is up until ${shortDay(dueDate(day, span, 'calendar'))}.` : notice;
      const found = posts.filter((p) => finds(q, [p.title, p.more, faceOf(c, p.person_id).name, faceOf(c, p.person_id).where]));
      return http.page(handsPage(pack, c, { posts: found, all: posts.length, q, unread: await unreadFor(db, me), notice: posted }));
    }
    if (path === `${HANDS}/new`) return newPost(posts.filter((p) => p.person_id === me).length);
    const [, id, reporting] = /^\/neighbors\/hands\/(\d{1,9})(\/report)?$/.exec(path) || [];
    const p = posts.find((x) => x.id === Number(id));
    if (!p) return http.notFound();
    const here = `${HANDS}/${p.id}`;
    if (p.person_id === me) {
      if (!isPost || action !== 'down') return http.page(handPage(pack, c, p, EMPTY, false));
      await takeDownPost(db, me, p.id);
      return http.redirect(`${HANDS}?did=down`);
    }
    const f = faceOf(c, p.person_id);
    if (reporting) {
      if (isPost) return takeReport({ kind: 'post', ref: p.id, field: '', text: [p.title, p.more].filter(Boolean).join('\n'), about: f }, HANDS);
      return http.page(reportPage(pack, {
        title: 'Report this post', up: [[NEIGHBORS, 'Neighbors'], [HANDS, 'Lend a hand']], action: `${here}/report`, back: here, parts: [], stop: '', problem: '', shown: postShown(pack, c, p),
        what: `The post is hidden from everyone until a person has looked at it. ${f.name} isn't told who reported it.`,
      }));
    }
    const talk = await talkBetween(db, me, p.person_id);
    const closed = Boolean(talk?.closed_at);
    if (!isPost) return http.page(handPage(pack, c, p, EMPTY, closed));
    if (action === 'unhide') {
      await hideFrom(db, me, p.person_id, false, now);
      return http.redirect(here);
    }
    return send(f, p.title, closed, (d, status) => http.page(handPage(pack, c, p, d, closed), status));
  }

  async function newPost(mine: number): Promise<Response> {
    if (c.stopped.has(me)) return http.redirect(HANDS);
    const post: PostText = { kind: (form?.get('kind') === 'offer' ? 'offer' : 'ask') as PostKind, title: line('title', POST_MAX.title), more: text('more', POST_MAX.more) };
    const chosen = Number(form?.get('span'));
    const span = isSpan(chosen) ? chosen : 14;
    const name = c.mine?.name || (isPost ? line('name', CARD_MAX.name) : '');
    const until = dueDate(day, span, 'calendar');
    const said = `${post.title} ${post.more}`;
    const ours = hasFixes(pack) && mayBeOurs(said);
    const { blocked } = await words(db);
    const why = stops(said, blocked);
    const render = (problem: string, status = 200) => http.page(postPage(pack, c, { text: post, span, until, name, problem, warn: isPost ? why : '', ours }), status);
    if (!isPost || action === 'preview') return render('');
    const problem = nameProblem(name, blocked) || (post.title.length < 3 ? 'Say what it is, in a few words.' : why ? 'This needs a change before it goes up. Look for the note under it.' : mine >= MOST.posts ? FULL_BOARD : '');
    if (problem) return render(problem, 422);
    if (ours && action !== 'post-anyway') return render('', 422);
    if (!(await work.allowed())) return render(FORM_LIMIT_PROBLEM, 429);
    if (!c.mine?.name) await saveName(db, me, name, now);
    if (!(await addPost(db, me, post, until, day, now))) return render(FULL_BOARD, 422);
    return http.redirect(`${HANDS}?did=posted&days=${span}`);
  }

  // ---- Messages

  async function messages(): Promise<Response> {
    if (path === MESSAGES) {
      if (isPost) {
        const f = faceById(c, Number(form!.get('who')));
        if (action === 'unhide' && f) await hideFrom(db, me, f.person, false, now);
        return http.redirect(`${MESSAGES}?did=unhid`);
      }
      return http.page(messagesPage(pack, c, await talksFor(db, me), notice));
    }
    const [, id, reporting] = /^\/neighbors\/messages\/(\d{1,9})(\/report)?$/.exec(path) || [];
    const before = /^\d{1,9}$/.exec(url.searchParams.get('before') || '')?.[0];
    const open = id ? await talkFor(db, me, Number(id), isPost || reporting ? 0 : Number(before ?? 0)) : null;
    if (!open) return http.notFound();
    const { talk, messages: all, earlier } = open;
    const f = faceOf(c, otherOf(talk, me));
    const here = `${MESSAGES}/${talk.id}`;
    if (reporting) {
      if (isPost) {
        if (form!.get('stop')) await hideFrom(db, me, f.person, true, now);
        return takeReport({ kind: 'talk', ref: talk.id, field: '', text: talkAsText(c, all), about: f }, MESSAGES);
      }
      return http.page(reportPage(pack, {
        title: 'Report this conversation', up: [[NEIGHBORS, 'Neighbors'], [MESSAGES, 'Messages']], action: `${here}/report`, back: here, parts: [], problem: '', shown: '',
        what: `Whoever checks reports will read the last 30 messages, with both your names on them. ${f.name} isn't told that you reported it.`,
        stop: mayWrite(c, f.person, Boolean(talk.closed_at)) === 'ok' ? `Stop messages from ${f.name} too` : '',
      }));
    }
    if (!isPost) {
      await sawTalk(db, me, talk, all[all.length - 1]?.id ?? 0);
      return http.page(talkPage(pack, c, talk, all, EMPTY, notice, whenIn(pack), { earlier, later: !isPost && Boolean(before) }));
    }
    if (action === 'hide' || action === 'unhide') {
      await hideFrom(db, me, f.person, action === 'hide', now);
      return http.redirect(action === 'hide' ? `${MESSAGES}?did=hid` : `${here}?did=unhid`);
    }
    return send(f, '', Boolean(talk.closed_at), (d, status) => http.page(talkPage(pack, c, talk, all, d, '', whenIn(pack), { earlier, later: !isPost && Boolean(before) }), status));
  }

  /** Sends what is in the form to one neighbor, or draws the page again with what stands in the way. */
  async function send(to: Face, about: string, closed: boolean, again: (d: Draft, status: number) => Response): Promise<Response> {
    const draft: Draft = { ...EMPTY, text: text('text', MESSAGE_MAX), name: c.mine?.name || line('name', CARD_MAX.name) };
    if (mayWrite(c, to.person, closed) !== 'ok') return again(draft, 409);
    const problem = nameProblem(draft.name, (await words(db)).blocked) || (draft.text ? '' : 'Write a few words first.');
    if (problem) return again({ ...draft, problem }, 422);
    const doubt = action === 'send-anyway' ? '' : tooMuch(draft.text);
    if (doubt) return again({ ...draft, doubt }, 422);
    if (!(await work.allowed())) return again({ ...draft, problem: FORM_LIMIT_PROBLEM }, 429);
    if (!c.mine?.name) await saveName(db, me, draft.name, now);
    const sent = await writeTo(db, me, to.person, about, draft.text, now);
    if (!sent) return again({ ...draft, problem: "That's a lot of messages for one day. Please send this one tomorrow." }, 429);
    if (sent.tell && work.mail) await work.later(tellOfMessage(db, work.mail, to.person, sent.talk));
    return http.redirect(`${MESSAGES}/${sent.talk}?did=sent`);
  }

  function nameProblem(name: string, blocked: string[]): string {
    if (c.mine?.name) return '';
    return name ? stops(name, blocked) : 'Add a first name, or whatever you like to be called.';
  }

  async function takeReport(r: Omit<NewReport, 'why'>, back: string): Promise<Response> {
    if (!(await work.allowed())) return http.refused(429, FORM_LIMIT_PROBLEM);
    const why = WHYS[Number(form!.get('why'))] ?? 'Something else';
    const { took, hidden, first } = await report(db, me, { ...r, why }, now);
    if (first && work.mail) await work.later(tellCheckers(db, work.mail));
    return http.redirect(`${back}?did=${!took ? 'too-many' : hidden || r.kind === 'talk' ? `reported-${r.kind}` : 'reported'}`);
  }
}

const FULL_BOARD = `You have ${MOST.posts} posts up already. Take one down to make room.`;
const FULL = `That's ${OWN_MOST} of your own already. Take one off to make room.`;
const shortDay = (day: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${day}T00:00:00Z`));

/** What a card would look like to others, from what's in its form. */
function previewOf(t: CardText, places: Array<{ value: string; label: string }>): Face {
  const shows = (l: CardText['off'][number]) => !t.off.includes(l);
  return {
    id: 0, person: '', name: t.name || 'You', block: t.block, color: t.color, where: places.find((p) => p.value === t.place)?.label ?? '', up: false, sharedAt: '',
    ask: shows('ask') ? t.ask : '', likes: shows('likes') ? t.likes : [], pets: shows('pets') ? t.pets : '', langs: shows('langs') ? t.langs : '',
  };
}

/** Puts a typed word on the card, or says why it can't go there. */
function addOwn(card: CardText, typed: string, blocked: string[], offers: string[]): { card: CardText; own: EditView['own'] } {
  const no = (problem: string) => ({ card, own: { typed, problem, note: '' } });
  const yes = (note: string, likes = card.likes) => ({ card: { ...card, likes }, own: { typed: '', problem: '', note } });
  const why = stops(typed, blocked);
  if (why) return no(why);
  if (card.likes.some((l) => sameWord(l, typed))) return yes(`${capital(typed)} is already on your card.`);
  const listed = ENJOY.find((l) => sameWord(l, typed));
  if (listed) return yes(`${listed} was on the list above, so we picked it for you.`, ENJOY.filter((l) => l === listed || card.likes.includes(l)).concat(card.likes.filter((l) => !ENJOY.includes(l))));
  if (card.likes.filter((l) => !ENJOY.includes(l)).length >= OWN_MOST) return no(FULL);
  // The same spelling as the word others already use, so search finds them together.
  const same = offers.find((l) => sameWord(l, typed));
  return yes('Added. Tap a word to take it off again.', [...card.likes, same ?? typed]);
}

// ---- For whoever checks reports

const DESK_NOTICES: Record<string, string> = {
  off: 'Done. They get a note saying what came down and why, and can write something else.',
  ban: "Done. It's off every card, and the app won't accept it again.",
  back: "It's back, and everyone can see it again.",
  closed: 'The conversation is closed. Neither can write to the other.',
  open: 'Left as it is.',
  stop: "They can't share or write now. The report is still here for you to settle.",
  'let-back': 'They can share and write again.',
  list: "It's on the list. The app now offers it as people type.",
  leave: "It stays on the card, and the app won't suggest it to others.",
  block: "It's off every card, and the app won't accept it again.",
  allow: 'People can use that word again.',
  gone: 'Someone settled that already.',
};
const WORD_ACTIONS = { list: 'listed', leave: 'left', block: 'blocked', allow: null } as const;

/** /desk/neighbors: what was reported, and the words people added. */
export async function deskNeighborRoutes(request: Request, url: URL, path: string, db: Database, pack: Pack, user: DeskUser, http: NeighborHttp, work: Pick<NeighborWork, 'mail' | 'later' | 'testers'>, now = new Date()): Promise<Response> {
  if (path !== DESK_NEIGHBORS) return http.notFound();
  const by = { actor: user.who, at: stamp(now) };
  const cases = await openCases(db);
  const me = (await db.prepare('SELECT id FROM people WHERE email = ?').bind(user.who.toLowerCase()).first<{ id: string }>())?.id ?? '';
  if (request.method === 'POST') {
    const form = await http.readForm(request);
    if (!form) return http.refused(400, 'That form could not be read.');
    const action = String(form.get('action') || '');
    const done = (what: string) => http.redirect(`${DESK_NEIGHBORS}?did=${what}`);
    const tell = async (people: string[]) => {
      if (work.mail) for (const p of people) await work.later(tellOfNote(db, work.mail, p));
    };
    if (Object.hasOwn(WORD_ACTIONS, action)) {
      const word = String(form.get('word') || '').trim().slice(0, OWN_MAX);
      if (!word) return done('gone');
      await tell(await decideWord(db, word, WORD_ACTIONS[action as keyof typeof WORD_ACTIONS], by));
      return done(action);
    }
    if (action === 'let-back') {
      const person = (await stoppedPeople(db)).find((s) => s.person_id === form.get('person'));
      if (!person || person.person_id === me) return done('gone');
      await stopPerson(db, { person: person.person_id, name: person.name }, false, by);
      return done(action);
    }
    const c = cases.find((x) => x.id === Number(form.get('report')));
    if (!c) return done('gone');
    if (c.about.some((p) => p.person === me)) return http.refused(403, 'This report is about you, so someone else has to settle it.');
    if (action === 'stop' || action === 'stop-other') {
      const who = c.about[action === 'stop' ? 0 : 1];
      if (!who) return done('gone');
      await stopPerson(db, who, true, by);
      return done('stop');
    }
    if (action !== 'off' && action !== 'back' && !(action === 'ban' && c.field === 'likes')) return http.refused(400, 'Unknown action.');
    const told = await settle(db, c, action as Verdict, by);
    if (!told) return done('gone');
    await tell(told);
    return done(c.kind === 'talk' ? (action === 'off' ? 'closed' : 'open') : action);
  }
  const known = await words(db);
  const did = url.searchParams.get('did') || '';
  return http.page(neighborDesk(pack, {
    cases, fresh: newWords(await circle(db, pack, '', await work.testers()), known), words: known, stopped: await stoppedPeople(db), me, canAct: user.canAct, when: whenIn(pack),
    notice: Object.hasOwn(DESK_NOTICES, did) ? DESK_NOTICES[did] : '',
    someoneHears: Boolean(work.mail && (await work.mail.checkers()).length),
  }));
}
