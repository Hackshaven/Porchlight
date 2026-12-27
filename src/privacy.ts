// "Your privacy": what the site does with what people send it. The site writes the parts about itself from
// what is turned on, so a part that's off isn't mentioned. The pack fills in what the association decides,
// such as how long requests are kept, and can bring words of its own. docs/privacy.md explains it.
//
// The words are Markdown and speak for the association, so each one has to be true of the code. When you
// change what the site keeps, who sees it or where it goes, change them here too. test/privacy.test.ts
// checks that they're plain, and that every cookie is on the page.

import { escapeHtml as e, renderMarkdown } from './markdown.ts';
import { layout } from './render.ts';
import { letterDate } from './reviews.ts';
import { SESSION_DAYS } from './signin.ts';
import type { Contact, Pack } from './types.ts';

export const PRIVACY_PATH = '/privacy';

/** What the site has turned on that the pack doesn't say. */
export interface PrivacyFacts {
  /** People can send requests, because there's a database for them. */
  requests?: boolean;
  /** The form offers "Only the board". */
  boardOnly?: boolean;
  /** People take answers that aren't requests, such as an RSVP, or did once. */
  answers?: boolean;
  /** People who answer requests can get an email about each one. */
  emailsStaff?: boolean;
  /** The person who sent a request gets emails about it. */
  emailsSender?: boolean;
  /** Requests take photos and PDFs. */
  files?: boolean;
  signIn?: boolean;
  /** The Ask page answers questions. */
  ask?: boolean;
  /** Staff can ask an AI about a request. */
  aiOnRequests?: boolean;
  /** The AI is one of Cloudflare's own, so what Cloudflare says about them is true of it. */
  cloudflareAi?: boolean;
  /** Forms ask Cloudflare whether the visitor is a person. */
  check?: boolean;
  /** The board's shared addresses keep what comes to them. */
  mail?: boolean;
}

/** What each cookie is for. The page names the ones this site uses. */
export const COOKIES: Record<string, string> = {
  '__Host-session': 'that you’re signed in',
  '__Host-signin': 'that you’re signed in',
  '__Host-look': 'if you like light or dark',
  '__Host-tour': 'your place in a tour',
  '__Host-toured': 'your place in a tour',
};

/** A line of the pack's own page that stands for what the site writes about itself. */
export const THIS_SITE = /^\{\{this-site\}\}[ \t]*$/m;

/** Words from the pack that aren't Markdown, such as a name. */
const plain = (text: string) => text.trim().replace(/[\\*`[\]]/g, '\\$&');
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const joined = (items: string[]) => [...items.slice(0, -2), items.slice(-2).join(', and ')].join(', ');
const lines = (...items: Array<string | false | undefined>) => items.filter(Boolean).join('\n');
const said = (...items: Array<string | false | undefined>) => items.filter(Boolean).join(' ');
const paragraphs = (...items: string[]) => items.filter(Boolean).join('\n\n');

function reach(m: Contact): string {
  const ways = [m.email && `[${plain(m.email)}](mailto:${m.email.trim()})`, m.phone && `[${plain(m.phone)}](tel:${m.phone.replace(/[^0-9+]/g, '')})`].filter(Boolean);
  return ways.join(' or ');
}

/** Who reads requests, in the middle of a sentence. */
function readers(pack: Pack): string {
  const m = pack.community.contacts.manager;
  const name = m?.name || m?.org;
  return plain(pack.community.privacy?.readers || (m ? `the board and ${name ? `${name}, our manager` : 'our manager'}` : 'the board'));
}

/** What the site writes about itself, as Markdown. */
export function aboutThisSite(pack: Pack, facts: PrivacyFacts): string {
  const c = pack.community;
  const mine = c.privacy ?? {};
  const m = c.contacts.manager;
  const portal = c.contacts.portal;
  const helper = facts.ask && c.assistant?.name;
  const neighbors = c.neighbors && facts.signIn;
  // Counted in the same database that requests are in.
  const counted = c.visits && facts.requests;
  const cookies = Object.keys(COOKIES).filter((k) => (k === '__Host-look' ? pack.theme.dark : /session|signin/.test(k) ? facts.signIn : true));
  const ask = mine.ask || (m && reach(m) ? `Ask ${plain([m.name, m.org].filter(Boolean).join(' at ') || 'our manager')}: ${reach(m)}.` : facts.requests ? '[Send us a question](/request).' : '');
  const sections: Array<[on: unknown, title: string, text: string]> = [
    [facts.requests, 'When you send a request', lines(
      said(`- **Who sees it.** ${upper(readers(pack))}.`, facts.boardOnly && 'If it’s about the manager, you can pick **Only the board**.', facts.emailsStaff && 'The people who see it may also get an email with its title and place.'),
      `- **Who else could.** ${mine.caretaker ? `${upper(plain(mine.caretaker))} looks after the site, and` : 'Whoever looks after the site'} can open its records to fix a problem.`,
      said('- **Your name, email and phone.** The people your request goes to see them.', facts.emailsSender && 'We use your email to send you your link and any news about your request.'),
      said('- **Your private link.** You get a link to follow your request. Anyone who has it can open the request, so keep it to yourself.', facts.emailsSender && 'For the first ten minutes, it can also show your email.'),
      facts.answers && '- **Your answer to a poll or an RSVP.** The board sees it, and so does anyone it picks to look after forms. Neighbors don’t see who sent it.',
      facts.files && '- **Your photos.** Phones add hidden details, such as the camera and the place. We take them out before we save a photo. If a photo says where you took it, the people who see your request can see the spot.',
      facts.files && '- **Your PDFs.** We save a PDF the way you send it. Look it over first for things you don’t want to share.',
    )],
    [facts.mail && c.mail, 'When you email the board', lines(
      `- **Which addresses.** ${joined(c.mail?.offices.map((o) => `${plain(o.id)}@${plain(c.mail!.domain)}`) ?? [])}.`,
      '- **Who reads it.** The person who has that address now gets a copy in their own mailbox. The board can read it too, and so can the next person who gets the address.',
      '- **What we keep.** All of your email and its files, as part of the board’s records. The site doesn’t delete it by itself, and no AI reads it.',
    )],
    [facts.signIn, 'When you sign in', said(
      facts.requests && 'You don’t have to sign in to send a request.',
      'If you sign in, we keep your email, and your name and phone if you add them. We can link you to your home. Only you and the people who run the site see this.',
      `You can change your name and phone on [Your home](/me). You stay signed in for ${SESSION_DAYS} days, or until you sign out.`,
    )],
    [neighbors, 'If you make a neighbor card', lines(
      '- **Your card.** Nobody has one until they write it. Neighbors who are signed in see only what you choose to show.',
      '- **Your messages.** You and the person you write to can read them. The site shows them to the people who check reports only if one of you reports them.',
      '- **How long.** You can delete your card at any time. The site deletes a conversation that has had no new message for a year. It does that the next time any neighbor saves or sends something on these pages.',
    )],
    [helper || facts.aiOnRequests, 'What AI gets to read', paragraphs(lines(
      helper && `- **${plain(helper)}.** It gets the questions you ask it. If you search for a word or two, no AI reads that. We don’t save either one, but your browser may keep it in its history. Please leave out names and addresses.`,
      facts.aiOnRequests && `- **Your requests.** The people who read a request can ask an AI to sort it and draft a reply.${pack.reviews ? ' For a change to your home, it can also say what’s missing.' : ''} The site first takes out the names and contact details it finds. It can miss one.`,
      facts.aiOnRequests && (facts.files || facts.boardOnly) && `- **Never.** The AI doesn’t get ${[facts.files && 'your photos or files', facts.boardOnly && 'a request that only the board can see'].filter(Boolean).join(', or ')}.`,
    ), said(
      facts.aiOnRequests && 'A person decides what to send you.',
      facts.cloudflareAi && 'The AI runs at Cloudflare, which says it [doesn’t train AI](https://developers.cloudflare.com/workers-ai/platform/data-usage/) on what it reads.',
    ))],
    [facts.requests, 'Where it’s kept, and how long', said(
      'What you send is in private storage at Cloudflare, the company that hosts this site.',
      mine.kept || 'The board hasn’t set how long to keep it.',
    )],
    [counted, 'How we count visits', lines(
      '- **What we count.** How many people come, and how long they stay. We also count which pages they open, and things they do, such as sending a request.',
      '- **What we leave out.** Your name, the words you search for, and which private link is yours. Only the people who run the site are counted by name.',
      '- **How it works.** Each day, the site makes a code from your internet address and your browser’s name. It deletes the codes when the next day’s visits start, and keeps only the totals. There is no cookie for this.',
    )],
    [true, 'In your browser', paragraphs(said(
      `The site saves small notes there, called cookies. They remember ${joined([...new Set(cookies.map((k) => COOKIES[k]))])}. They don’t follow you to other sites.`,
      facts.check && 'Our forms use a check from Cloudflare that you’re a person.',
    ), said(
      'As the host, Cloudflare can see your internet address when you visit.',
      !pack.fonts && pack.theme.fonts.googleFontsCss && 'So can Google, because your browser gets our fonts from there.',
      portal?.url && `The [${plain(portal.name || 'owner portal')}](${portal.url}) is a different site, and this page isn’t about it.`,
    ))],
    [ask, 'Questions, or something to fix?', said(
      ask,
      facts.files && 'We can take down a photo or a file if you ask.',
    )],
  ];
  const short = facts.requests ? `Your request goes to ${readers(pack)}. There are no ads, and we don’t sell what you send.` : 'You can read this site without telling us who you are. There are no ads.';
  return paragraphs(`**The short version:** ${short}`, ...sections.filter(([on]) => on).map(([, title, text]) => `## ${title}\n\n${text}`));
}

/** The whole page, as Markdown: the association's own words where it has some, with what the site writes where they ask for it. */
export function privacyText(pack: Pack, facts: PrivacyFacts): string {
  return pack.privacy === undefined ? aboutThisSite(pack, facts) : pack.privacy.replace(THIS_SITE, () => aboutThisSite(pack, facts));
}

/** The page, or null when the pack doesn't turn it on. */
export function privacyPage(pack: Pack, facts: PrivacyFacts): string | null {
  const mine = pack.community.privacy;
  if (!mine) return null;
  const adopted = mine.adopted ? `The board adopted this page on ${e(letterDate(mine.adopted))}.` : 'This page says what the site does today. The board hasn’t adopted it as a policy yet.';
  const body = `<main id="content"><div class="wrap"><article class="prose page"><p class="callout">${adopted}</p>${renderMarkdown(privacyText(pack, facts)).html}</article></div></main>`;
  return layout(pack, 'Your privacy', PRIVACY_PATH, body, { title: 'Your privacy', intro: 'What this site does with what you send, and who can see it.' });
}
