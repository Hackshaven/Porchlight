// The words of the walkthroughs and the Help pages: what each stop of a tour says, and the how-tos.
// Everything here is for someone on their first visit, so it's kept short and plain. test/help.test.ts
// checks the reading level, and that every button named in **bold** is really on a page.
//
// Text is Markdown for one line: bold and links. docs/help.md says how to add a stop or a how-to.

import { formForKind } from './forms.ts';
import { isMailAdmin } from './mail.ts';
import { AREAS, answersBoard, mayOpenDesk, opens, opensSome, type Area, type DeskUser, type Level } from './roles.ts';
import { hasFixes } from './render.ts';
import type { Pack } from './types.ts';

/** What a stop says, and the thing on the page it is about. */
export interface Says {
  title: string;
  text: string;
  /** The opening tag of the thing that gets a ring around it: the first of these that is on the page. */
  ring?: RegExp[];
  /** A second thing to ring, such as the button that stands in for the first one on a phone. */
  also?: RegExp;
  /** The id the ringed tag has on the page already. Without one, it's given one. */
  hash?: string;
}

/** One stop of a tour, on a real page of the site. */
export interface Stop extends Says {
  id: string;
  /** The page's address. It may have a question mark, and no #. */
  at: string;
  /** What to say when none of `ring` is on the page, such as for someone with no home linked yet. */
  otherwise?: Says;
}

export const TOURS = ['site', 'home', 'desk'] as const;
export type TourId = (typeof TOURS)[number];

/** A section of a page, by the id of its heading. */
const section = (id: string): Pick<Says, 'ring'> => ({ ring: [new RegExp(`<section\\b[^>]*aria-labelledby="${id}"[^>]*>`)] });
const tag = (start: string): Pick<Says, 'ring'> => ({ ring: [new RegExp(`<${start}[^>]*>`)] });
/** The button for the menu, which only a narrow window shows. */
const MENU = /<summary class="menu-button"[^>]*>/;

const both = (pack: Pack) => (pack.community.contacts.manager ? 'the board and the manager' : 'the board');
/** What the site has turned on that the pack doesn't say. */
export interface SiteFacts {
  /** Whether it has an AI, for the helper on the Ask page and for first drafts on the staff desk. */
  ai?: boolean;
}
const helper = (pack: Pack, facts: SiteFacts) => (pack.library && facts.ai ? pack.community.assistant?.name : undefined);
const portalOf = (pack: Pack) => (pack.community.contacts.portal?.url ? pack.community.contacts.portal.name || 'owner portal' : '');
const list = <T>(...items: Array<T | false | undefined | '' | null>): T[] => items.filter(Boolean) as T[];
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** For anyone, with no sign-in: where to look, how to ask, and what to do before changing a home. */
export function siteTour(pack: Pack, facts: SiteFacts = {}): Stop[] {
  const c = pack.community;
  const change = formForKind(pack, 'architectural');
  const days = c.clocks?.architecturalDecisionDays;
  const name = helper(pack, facts);
  const pictures = Boolean(pack.maintenance?.views?.length);
  return list<Stop>(
    name
      ? {
        id: 'find', at: '/', title: `Ask ${name}, or search`, ...tag('form class="one"'),
        text: `Type a question in your own words, in any language. ${name} is an AI helper, and each answer shows the page it came from. To search, type a word or two, such as “fence”.`,
      }
      : {
        id: 'find', at: '/', title: 'Start with a question', ...tag('form class="ask"'),
        text: 'Type a word or two here, such as “fence” or “trash”. The answers are short, and most name the rule they come from.',
      },
    hasFixes(pack) && {
      id: 'fixes', at: '/explorer', title: 'See who fixes what', ring: [/<figure class="model"[^>]*>/, /<svg class="house"[^>]*>/],
      text: `${pictures ? 'Tap a number on the picture' : 'Pick a part of the home'}. You’ll see who looks after that part, and if you need a yes before you change it.`,
    },
    change && {
      id: 'change', at: '/forms', title: 'Ask before you change your home', ring: [new RegExp(`<li class="card">(?=<h3><a href="/forms/${change.id}")`)],
      text: `Paint, fences and new windows usually need a yes from the board. Fill in this form before any work starts.${days ? ` Once it’s complete, the board has ${days} days to decide.` : ''}`,
    },
    {
      id: 'request', at: '/request', title: 'Tell us what you need', ...tag('form class="stack" method="post" action="/request"'),
      text: `Use this page for a repair, a question or a problem. It goes to ${both(pack)}. You get a private link to see what happens next. You don’t need an account.`,
    },
    pack.map?.manifest.audience === 'everyone' && {
      id: 'map', at: '/map', title: 'Look around in 3D', ring: [/<div id="finder"[^>]*>/], hash: 'finder',
      text: 'This map is the whole neighborhood. Drag to move, and pinch or scroll to zoom. Pick a home from the list, or tap anything to see what it is.',
    },
    c.calendar && {
      id: 'dates', at: '/calendar', title: 'Know what’s coming up', ...section('h-follow'),
      text: 'Board meetings and other dates are on this page. You can add them all to the calendar on your phone, and they stay up to date.',
    },
    {
      id: 'end', at: '/', title: 'You know your way around', ring: [/<a class="pill" href="\/me"[^>]*>/, /<a class="pill" href="\/help"[^>]*>/], also: MENU,
      text: `${c.signIn ? '**Your home** is at the top of each page, or in the menu on a phone. Sign in there to see all your requests in one place. ' : ''}To take this tour again, open [Help](/help).`,
    },
  );
}

/** For someone who has just signed in, all on their own page. */
export function homeTour(pack: Pack): Stop[] {
  const portal = portalOf(pack);
  const fixes = hasFixes(pack);
  const shows = [pack.paint && 'its paint colors', fixes && 'who looks after each part'].filter(Boolean).join(' and ');
  return list<Stop>(
    {
      id: 'home', at: '/me', title: 'This is your home', ...section('h-home-0'),
      text: `This card is about your own home${shows ? `: ${shows}` : ''}. If something here is wrong, send a request and we’ll fix it.`,
      otherwise: {
        title: 'Link your home first', ...section('h-nohome'),
        text: 'We don’t know yet which home is yours. Press **Ask to link my home** and give your address. Someone checks the owner list, then links it.',
      },
    },
    {
      id: 'requests', at: '/me', title: 'Follow your requests', ...section('h-reqs'),
      text: 'What you send while signed in shows up here. Open a request to read the reply, or to add more to it.',
    },
    pack.community.neighbors && {
      id: 'neighbors', at: '/me', title: 'Say hello', ...section('h-neighbors'),
      text: 'You can make a small card about yourself and write to neighbors. It’s all up to you. Only neighbors who are signed in can see it.',
      otherwise: { title: 'Say hello', text: 'Once your home is linked, you can make a small card about yourself and write to neighbors. It’s all up to you.' },
    },
    {
      id: 'details', at: '/me', title: 'Save some typing', ...section('h-details'),
      text: `Add your name and phone here, then press **Save details**. The site fills them in for you next time. Only ${both(pack)} see them.`,
    },
    portal && {
      id: 'dues', at: '/me', title: 'Pay your dues', ...section('h-portal'),
      text: `Dues and statements are on a different site, the ${portal}. This link takes you there. It has a sign-in of its own.`,
    },
    {
      id: 'end', at: '/me', title: 'Sign out safely', ...section('h-devices'),
      text: 'On a shared computer, press **Sign out** when you’re done. If you lose your phone, press **Sign out everywhere**. To take this tour again, open [Help](/help).',
    },
  );
}

export interface DeskFacts extends SiteFacts {
  /** Whether people's own AI agents can read the board room. */
  agents?: boolean;
}

/**
 * For someone on the staff desk, by what their role opens. Someone whose role opens a lot sees the main
 * parts. Someone with a few sees every one. `landing` is the page they start on.
 */
export function deskTour(pack: Pack, user: DeskUser, landing: string, facts: DeskFacts = {}): Stop[] {
  const change = (area: Area) => opens(user, area, 'change');
  const front = landing === '/desk';
  const board = Boolean(pack.board) && opens(user, 'board');
  const reports = pack.board?.reports;
  const days = pack.community.clocks?.architecturalDecisionDays;
  /** A stop, whether the site has it, and whether it's one of the main ones. */
  const parts: Array<[on: unknown, main: boolean, stop: Stop]> = [
    [front, true, {
      id: 'home', at: '/desk', title: 'Start here each time', ring: [/<section class="card asks"[^>]*>/, /<ul class="needs"[^>]*>/, /<h1>/],
      text: user.canAct ? 'This page shows what’s waiting for you, with the most urgent things first. Open one to deal with it. It goes away once it’s done.' : 'This page shows what’s waiting for the board. Your role can open each thing and read it, but not change it.',
    }],
    [front, true, {
      id: 'menu', at: '/desk', title: 'Find the rest in the menu', ring: [/<nav class="side"[^>]*>/], also: MENU,
      text: 'Every page you can open is in this menu. On a phone, press **Menu** at the top. If a page you need is missing, ask the person who gave you access.',
    }],
    [reports && answersBoard(user), true, {
      id: 'asked', at: '/desk/board/reports/asked', title: 'Answer the board', ring: [/<h1>/],
      text: `When the board has a question for you, it shows here${front ? ' and at the top of Home' : ''}. Write your answer and press **Send the answer**. You can add to it later.`,
    }],
    [true, true, {
      id: 'requests', at: '/desk/requests', title: change('requests') ? 'Read and answer requests' : 'Read requests', ring: [/<div class="table-wrap"[^>]*>/, /<h1>/],
      text: change('requests') ? 'Everything residents send comes here. The nearest deadline is first. Open one to reply, leave a note for staff or say where it stands.' : 'Everything residents send comes here. The nearest deadline is first. Open one to read it and see what was said.',
    }],
    [pack.reviews, true, {
      id: 'reviews', at: '/desk/reviews', title: change('reviews') ? 'Review changes to homes' : 'See changes to homes', ring: [/<div class="table-wrap"[^>]*>/, /<h1>/],
      text: `Fences, paint and other changes to a home wait here. ${change('reviews') ? 'Each one takes you through six steps, from the rules to the letter.' : 'Open one to see the rules for it and what people think.'}${days ? ` The ${days} days to decide start when the form is complete.` : ''}`,
    }],
    [pack.reviews, false, {
      id: 'past', at: '/desk/reviews/decisions', title: 'See what was decided before', ring: [/<h2>(?=Past decisions<\/h2>)/, /<h1>/],
      text: 'Look here to see how requests of the same kind went. Two homes that ask for the same thing should get the same answer.',
    }],
    [pack.board, true, {
      id: 'projects', at: '/desk/board/projects', title: 'Keep track of projects', ring: [/<h1>/],
      text: change('board') ? 'Each project has a next step, a person and a date. Keep those three up to date. When the date is near, the project shows up on Home.' : 'Each project has a next step, a person and a date. Open one to see what changed.',
    }],
    [pack.board, true, {
      id: 'meetings', at: '/desk/board/meetings', title: 'Get ready for a meeting', ring: [/<ul class="dates"[^>]*>/, /<h1>/],
      text: `Open a meeting to see its packet on one page${board ? ' and the projects to talk about' : ''}.${facts.ai ? ' An AI writes the first draft, and a person checks it before others see it.' : ' A person checks each page before others see it.'}`,
    }],
    [reports, change('reports') && !board, {
      id: 'reports', at: '/desk/board/reports', title: change('reports') ? 'Add the monthly reports' : 'Read the monthly reports', ring: [/<a class="btn" href="\/desk\/board\/reports\/add"[^>]*>/, /<h1>/],
      text: change('reports') ? 'Press **Add a report** and pick the file. The site reads the numbers, and you check them before you save. It also shows which months are missing.' : 'The manager’s reports are here, month by month. The page also shows which months are missing.',
    }],
    [reports, board, {
      id: 'money', at: '/desk/board/money', title: 'See where the money goes', ring: [/<ul class="figures"[^>]*>/, /<h1>/],
      text: 'This page shows what we planned to spend next to what we spent. The tabs at the top lead to the reserves, the insurance and the bank accounts.',
    }],
    [pack.board, false, {
      id: 'contracts', at: '/desk/board/contracts', title: 'Watch the contracts', ring: [/<h1>/],
      text: 'See which contracts end soon, and the last day to give notice.',
    }],
    [true, false, {
      id: 'news', at: '/desk/news', title: change('news') ? 'Share news' : 'See the news', ring: [/<h1>/],
      text: change('news') ? 'Press **Write an announcement** to put news on the home page. You pick the days it shows. Dates for the residents’ calendar are here too.' : 'Announcements and dates that residents can see are here.',
    }],
    [true, false, {
      id: 'answers', at: '/desk/answers', title: change('answers') ? 'Keep the answers right' : 'Read the answers', ring: [/<h1>/],
      text: change('answers') ? 'These are the questions and answers that residents read. Open one to change it, then press **Publish**.' : 'These are the questions and answers that residents read, with the ones someone should check.',
    }],
    [pack.forms, false, {
      id: 'forms', at: '/desk/forms', title: 'See what people filled in', ring: [/<h1>/],
      text: 'Each form is here with its answers. Some of them name people, so keep them to yourself.',
    }],
    [pack.community.signIn, false, {
      id: 'people', at: '/desk/people', title: change('people') ? 'Link people to homes' : 'See who has signed in', ring: [/<h1>/],
      text: change('people') ? 'When someone new signs in, check the owner list, then link them to their home here.' : 'This page shows who has signed in, and which home is theirs.',
    }],
    [pack.community.mail, false, {
      id: 'mail', at: '/desk/mail', title: user.offices?.length ? 'Answer the board’s mail' : 'Read the board’s mail', ring: [/<h1>/],
      text: user.offices?.length ? 'Email to the address you hold is kept here. You get a copy in your own mailbox, and you can press Reply there. You can answer here too.' : 'Email to and from the board’s shared addresses is kept here, whoever has them now. Open one to read all of it.',
    }],
    [pack.map, false, {
      id: 'map', at: '/desk/map', title: 'Look at the map', ring: [/<h1>/],
      text: 'This map has things residents don’t see, such as the board’s pins and where requests are.',
    }],
    [pack.community.neighbors, false, {
      id: 'neighbors', at: '/desk/neighbors', title: 'Look at what was reported', ring: [/<h1>/],
      text: `When a neighbor reports a card or a post, it’s hidden until someone looks. ${change('neighbors') ? 'Take it down or put it back. Look in often, so nobody waits long.' : 'You can read what was reported, and someone else decides.'}`,
    }],
    [pack.board && facts.agents, board, {
      id: 'connect', at: '/desk/board/agents', title: 'Connect your own AI', ring: [/<section\b[^>]*id="connect"[^>]*>/, /<section\b[^>]*aria-labelledby="h-connect"[^>]*>/], hash: 'connect',
      text: 'If you use an AI app such as Claude, it can read the board room for you. It can’t change anything. Follow the steps here until it says Connected.',
    }],
    [true, true, {
      id: 'accounts', at: '/desk/accounts', title: 'Choose who gets in', ring: [/<section\b[^>]*aria-labelledby="h-people"[^>]*>/, /<h1>/],
      text: 'Add a person here and pick a role. The role says what they can open and what they can change. You can take it away at any time.',
    }],
  ];
  const open = parts.filter(([on, , stop]) => on && mayOpenDesk(user, stop.at) && (stop.id !== 'accounts' || change('accounts')));
  // Past seven or so stops, a tour is a chore. Help has a how-to for each part that's left out.
  const stops = open.length <= 6 ? open : open.filter(([, main]) => main);
  return [
    ...stops.map(([, , stop]) => stop),
    {
      id: 'end', at: '/desk/help', title: 'Help is always here', ring: [/<a class="pill page-help"[^>]*>/, /<h1>/], also: MENU,
      text: 'This page has short steps for each part you can open. On any other page, look for **Help with this page** at the top or in the menu.',
    },
  ];
}

export interface HowTo {
  /** What someone wants to do, starting with a verb. */
  title: string;
  steps: string[];
  /** What to know after the steps. */
  note?: string;
}

export interface HowToGroup {
  id: string;
  name: string;
  about?: string;
  items: HowTo[];
}

const nonEmpty = (groups: HowToGroup[]): HowToGroup[] => groups.filter((g) => g.items.length);

/** The how-tos on /help, for anyone. */
export function siteHowTos(pack: Pack, facts: SiteFacts = {}): HowToGroup[] {
  const c = pack.community;
  const name = helper(pack, facts);
  const portal = portalOf(pack);
  const repair = formForKind(pack, 'maintenance');
  const change = formForKind(pack, 'architectural');
  const to = both(pack);
  const residentsMap = pack.map && pack.map.manifest.audience !== 'board';
  return nonEmpty([
    {
      id: 'answers', name: 'Find an answer', items: list<HowTo>(
        name && {
          title: `Ask ${name}`,
          steps: ['Go to the [home page](/).', 'Type your question in the box at the top. You can use any language.', 'Press **Ask**. The closest rules show up right away, and the answer comes in above them.', 'Open a page it names to check the answer.'],
          note: `${name} is an AI helper, so it can be wrong. It can’t say yes to a change. Only the board can.`,
        },
        {
          title: 'Look up a rule',
          steps: ['Open [Questions and answers](/faq).', 'Type a word or two, such as “parking” or “dogs”. A small typo is fine.', 'Open the answer. It names the rule or document it comes from.'],
          note: 'Is an answer wrong or hard to follow? Press **Tell us if this is wrong or unclear** below it.',
        },
        hasFixes(pack) && {
          title: 'Find out who fixes something',
          steps: ['Open [Who fixes this?](/explorer).', 'Pick the part, such as the roof or a gutter.', 'Read who looks after it: you, the association or both.', 'To report it, press **Report a problem with this**.'],
        },
        pack.library && {
          title: 'Read the full documents',
          steps: ['Open [Documents](/library).', 'Search for a word, or pick a document.', 'Each result names the page, so you can read the lines around it.'],
        },
        pack.paint && {
          title: 'Find the paint colors for your home',
          steps: ['Open [Paint colors](/paint).', 'Find your address or your building.', 'Give the paint store the code. A screen can’t show the exact color.'],
        },
      ),
    },
    {
      id: 'requests', name: 'Ask for something', items: list<HowTo>(
        {
          title: 'Report something broken',
          steps: [repair ? `Open the [${repair.title}](/forms/${repair.id}) form.` : 'Open [Send a request](/request).', 'Say what is wrong, and where.', 'Press **Send the request**.', 'Save the page you get next. It’s your private link.'],
          note: `Is it a fire, a gas smell or an injury? Call 911 first.${pack.safety ? ' More numbers are under [Emergencies](/emergency).' : ''}`,
        },
        change && {
          title: 'Change the outside of your home',
          steps: ['Don’t start the work yet.', `Fill in the [${change.title}](/forms/${change.id}).`, 'Say what will change, how big it is and what it’s made of.', 'Press **Send the request**, then wait for the board’s answer in writing.'],
          note: 'A yes from the board isn’t a city permit. Some work needs both.',
        },
        {
          title: 'Follow a request you sent',
          steps: list<string>('Open your private link. If you gave us your email, we sent it there too.', 'Read the reply and see where your request stands.', 'To add something, write it there and press **Add to my request**.'),
          note: c.signIn ? 'If you send it while signed in, you can also find it under [Your home](/me).' : undefined,
        },
        c.privacy && {
          title: 'See what we do with what you send',
          steps: ['Go to the bottom of any page.', 'Open **Your privacy**. It says who can read what you send, and what we keep.'],
        },
      ),
    },
    {
      id: 'account', name: 'Sign in', items: c.signIn ? list<HowTo>(
        {
          title: 'Sign in for the first time',
          steps: ['Open [Your home](/me).', 'Type your email and press **Email me a code**.', 'Look for our email. Type the code from it, or open its link.'],
          note: 'There’s no password to remember. No email? Look in your spam folder.',
        },
        {
          title: 'Link your home',
          steps: ['Sign in, then press **Ask to link my home**.', 'Add your address, and say if you own or rent.', 'Press **Send the request**.', 'Someone checks the owner list or the lease, then links your home.'],
        },
        {
          title: 'Sign out of a lost phone',
          steps: ['Sign in on another phone or computer.', 'Open [Your home](/me).', 'Press **Sign out everywhere**.'],
        },
      ) : [],
    },
    {
      id: 'around', name: 'Around the neighborhood', items: list<HowTo>(
        c.calendar && {
          title: 'Put our dates on your phone',
          steps: ['Open the [Calendar](/calendar) on your phone.', 'Find “Keep it in your own calendar”.', 'Pick your kind of calendar and follow the steps.'],
          note: 'When a date changes here, it changes on your phone too.',
        },
        residentsMap && {
          title: 'Find a home or a place',
          steps: ['Open the [Map](/map).', 'Pick it under **Find a home or place**.', 'Drag to move around. Pinch or scroll to zoom.'],
          note: 'The [plain list](/map/list) has the same facts in words.',
        },
        c.neighbors && {
          title: 'Meet a neighbor',
          steps: ['Sign in, then open [Neighbors](/neighbors).', 'Make a card. You choose each line on it, and you can delete it at any time.', 'Open someone’s card to write to them.'],
          note: 'Your email and phone are never shown. If something isn’t right, press **Report this card**.',
        },
        portal && {
          title: 'Pay your dues',
          steps: [`Open the [${portal}](${c.contacts.portal!.url}). It’s a different site.`, 'Sign in there. That sign-in is separate from this one.'],
        },
      ),
    },
    {
      id: 'reading', name: 'Make it easier to read', items: list<HowTo>(
        pack.theme.dark && {
          title: 'Switch to dark or light',
          steps: ['Press **Dark mode** at the top of a page. On a phone, press **Menu** first.', 'Press **Light mode** to go back.'],
        },
        {
          title: 'Make the words bigger',
          steps: ['On a computer, hold Ctrl and press the plus key. On a Mac, hold Command.', 'On a phone, spread two fingers on the page.'],
        },
      ),
    },
  ]);
}

/** A how-to for staff, and what it takes: the page, and whether the role has to be able to change things there. */
type DeskHowTo = HowTo & { level?: Level; on?: unknown };

/** The how-tos on /desk/help, a group for each part of the desk that this person's role opens. */
export function deskHowTos(pack: Pack, user: DeskUser, areas: Area[], facts: DeskFacts = {}): HowToGroup[] {
  const c = pack.community;
  const answers = answersBoard(user);
  const change = 'change' as const;
  const days = c.clocks?.architecturalDecisionDays;
  const holds = Boolean(user.offices?.length);
  const all: Partial<Record<Area, DeskHowTo[]>> = {
    requests: [
      {
        title: 'Reply to a request', level: change,
        steps: ['Open [Requests](/desk/requests) and pick one.', 'Write your reply under “Reply or note”.', 'Press **Post reply to requester**. They see it on their page, and get an email if they gave an address.'],
        note: 'To write something only staff can read, press **Save internal note**.',
      },
      {
        title: 'Say where a request stands', level: change,
        steps: ['Open the request.', 'Pick a status, such as “Work scheduled” or “Closed”.', 'Press **Set status**. The person who sent it can see it.'],
      },
      {
        title: 'Get a first draft from the AI', level: change, on: facts.ai,
        steps: ['Open the request and press **Suggest and draft**.', 'Read what it wrote, and fix it.', 'Post it yourself. The AI never sends anything.'],
        note: `The site takes out the names, addresses and contact details it finds before the AI reads it.${opens(user, 'private') ? ' The AI can’t read a request that only the board sees.' : ''}`,
      },
      {
        title: 'Clear out junk', level: change,
        steps: ['Open the request and press **Mark as spam**.', 'It leaves the lists. You can put it back from the Spam tab.'],
      },
      {
        title: 'Read what residents sent',
        steps: ['Open [Requests](/desk/requests).', 'Pick one to see the whole story, with the newest at the end.', 'The **Closed** tab has the ones that are done.'],
      },
    ],
    reviews: [
      {
        title: 'Decide on a change to a home', level: change,
        steps: ['Open [Reviews](/desk/reviews) and pick one.', 'Check that everything is there, then press **Save these checks**.', 'Read the rules and what was decided before.', 'Say what you think and press **Save my view**.', 'When the group agrees, press **Record the decision**.', 'Read the letter, then press **Send the decision to the owner**.'],
        note: days ? `The ${days} days start when the application is complete. The page shows the last day.` : undefined,
      },
      {
        title: 'See how a request like this one went',
        steps: ['Open [Past decisions](/desk/reviews/decisions).', 'Look for the same kind of change.', 'Open it to see what was decided, and why.'],
      },
    ],
    people: [
      {
        title: 'Link someone to their home', level: change,
        steps: ['Open [People](/desk/people) and pick the person.', 'Check the owner list or the lease first.', 'Type the address, and say if they own or live there.', 'Press **Link to this home**.'],
      },
      {
        title: 'See which home someone has',
        steps: ['Open [People](/desk/people).', 'Type part of a name or an email, then press **Find**.'],
      },
    ],
    board: [
      {
        title: 'Add a project', level: change,
        steps: ['Open [Projects](/desk/board/projects) and press **Add a project**.', 'Give it a name, a next step, a person and a date.', 'Press **Add the project**.'],
        note: 'When something changes, open it and press **Save changes**. The page keeps the older notes.',
      },
      {
        title: 'Add a meeting to the calendar', level: change,
        steps: ['Open the [Calendar](/desk/board/calendar) and press **Add a meeting**.', 'Give the day, the time and the place, then save it.'],
        note: `Residents don’t see this calendar.${opens(user, 'news') ? ' To show them a meeting, use [News](/desk/news).' : ''}`,
      },
      {
        title: 'Write down a decision', level: change,
        steps: ['Open [Decisions](/desk/board/decisions) and press **Record a decision**.', 'Say what was decided, the way the minutes would.', 'Press **Record the decision**.'],
      },
      {
        title: 'Draft the minutes', level: change,
        steps: [
          ...(facts.ai
            ? ['Add the meeting’s transcript to [your inbox](/desk/board/inbox), then file it with the meeting.', 'Open [Minutes](/desk/board/minutes) and press **Draft the minutes**.', 'Pick the transcript, then choose what the AI may read.', 'Settle each line the page asks about.']
            : ['Open [Minutes](/desk/board/minutes) and press **Draft the minutes**.', 'Press **Write the minutes yourself**.', 'Say what was decided and who does what, then press **Save the draft**.']),
          'Read the whole draft, then press **I’ve checked it**.',
          'Once the board says yes to them, press **Record the approval**.',
        ],
        note: 'They stay a draft until the board approves them.',
      },
      {
        title: 'File an email or a recording', level: change,
        steps: ['Open [your inbox](/desk/board/inbox). Only you can see it.', 'Paste the text, then press **Add to my inbox**.', 'Open it from the list.', 'Pick the project or meeting it’s about, then press **File it**.'],
        note: 'The site takes out owners’ names it knows. Read it through first, since it can miss some.',
      },
      {
        title: 'Read up on a project',
        steps: ['Open [Projects](/desk/board/projects) and pick one.', 'Its page has the next step, the date and what changed.'],
      },
      {
        title: 'See how many people use the site', on: c.visits,
        steps: ['Open [Visits](/desk/visits).', 'Pick **Residents**, **Board** or **Manager**, then how far back to look.', 'The page shows what they opened, what they did and how long they stayed.'],
        note: `Residents are only counted, never named.${opens(user, 'accounts') ? ' You can see which days each person on the staff side came in.' : ''}`,
      },
      {
        title: 'Connect your own AI', on: facts.agents,
        steps: ['Open [AI agents](/desk/board/agents#connect).', 'Press **Add to Claude** and sign in there. For ChatGPT, open **Use ChatGPT**.', 'Come back to that page. It says Connected when it worked.'],
        note: 'Your AI can read the board room. It can’t change anything.',
      },
      {
        title: 'See what people’s AI has read', on: facts.agents,
        steps: ['Open [What agents have read](/desk/board/agents/reads).', 'To find one project, type its ID from the project list, then press **Search**.', 'For one person, app or day, open **Filter by person, app or day**. Pick from the menus, then press **Show**.'],
      },
    ],
    meetings: [
      {
        title: 'Sum up a packet on one page', level: change,
        steps: [
          'Open [Meetings](/desk/board/meetings) and pick one.',
          ...(facts.ai
            ? ['Press **Summarize the packet** and pick the file.', 'Pick the pages for the AI to read.']
            : ['Press **Summarize the packet**.', 'Write the main points and the page each one is from. Then press **Save the draft**.']),
          'Check each line of the draft, and fix what’s off.',
          'Press **I’ve checked it**. Then it shows on the meeting’s page.',
        ],
      },
      {
        title: 'Get ready for a meeting',
        steps: ['Open [Meetings](/desk/board/meetings) and pick one.', 'Read the packet on one page. Each line names the page it’s from.'],
      },
    ],
    reports: [
      {
        title: 'Answer a question from the board', on: answers, level: change,
        steps: ['Open [Questions](/desk/board/reports/asked).', 'Write your answer and press **Send the answer**.', 'If more is coming, press **Send, with more to come**.'],
      },
      {
        title: 'Add a monthly report', level: change,
        steps: ['Open [Reports](/desk/board/reports) and press **Add a report**.', 'Pick the file and press **Read it**.', 'Check the numbers against the report.', 'Press **Save the report**.'],
      },
      {
        title: 'See how the money changed',
        steps: ['Open [Money by month](/desk/board/reports/money).', 'The charts come first. Below them, each row is one month, so read down to see what changed.'],
      },
    ],
    money: [
      {
        title: 'See if we’re over budget',
        steps: ['Open [Budget and reserves](/desk/board/money).', 'Look at **Furthest over** and **Furthest under** first.', 'Every line of the budget is further down.'],
      },
      {
        title: 'See how long the reserves last',
        steps: ['Open [Reserves](/desk/board/money/reserves) and pick a fund.', 'The page shows the year it would run short.', 'Try other numbers there. Nothing is saved.'],
        note: 'This is simple math. It doesn’t replace a reserve study.',
      },
      {
        title: 'See what each home would pay next year',
        steps: ['Open [Dues](/desk/board/money/dues).', 'The top shows what each kind of home would pay, next to what it pays now.', 'Under **Checks** you see what still needs a look.', 'To see who shares each cost, open [Who pays what](/desk/board/money/dues/rules).'],
      },
      {
        title: 'Plan next year’s dues', level: change,
        steps: ['Open [Dues](/desk/board/money/dues). The first time, it helps you write down your homes and who shares each cost.', 'Press **Change the costs** and write what each one will be.', 'Press **Save and work out the dues**.', 'Press **Page for owners** to see the page you’d print.', 'After the board votes, pick the day and press **The board adopted it**.'],
        note: 'Nothing goes to owners from here. The board still votes on the budget.',
      },
      {
        title: 'Work on the dues in Excel or Google Sheets', level: change,
        steps: ['Open [Dues](/desk/board/money/dues) and press **Download as a spreadsheet**.', 'Change the yellow cells on the Costs sheet. The dues change as you type.', 'Save it as an Excel file.', 'Go back to the plan and press **Bring one back**. Choose your file.', 'Look at what’s different and tick what to keep.', 'Press **Save what’s ticked**.'],
        note: 'Nothing changes on the site before the last step.',
      },
    ],
    contracts: [
      {
        title: 'Add a contract', level: change,
        steps: ['Open [Contracts](/desk/board/contracts) and press **Add a contract**.', 'Give the dates, the price and how much notice it takes.', 'Save it. The site tells you when the last day to give notice is near.'],
      },
      {
        title: 'Ask the manager something', level: change, on: pack.board?.reports,
        steps: ['Open [Questions for the manager](/desk/board/reports/questions).', 'Look over the ones the site suggests, then press **Save these choices**.', 'Copy the list into an email to the manager.', 'Tick the ones you sent and press **I sent these**. The manager can now answer on this site too.', 'When the answer is enough, press **That settles it**.'],
      },
      {
        title: 'See which contracts end soon',
        steps: ['Open [Contracts](/desk/board/contracts).', 'Start with **Needs a look**.'],
      },
    ],
    news: [
      {
        title: 'Put news on the home page', level: change,
        steps: ['Open [News](/desk/news) and press **Write an announcement**.', 'Keep it short. Say who it’s for and what to do.', 'Pick the days it shows, then press **Publish**.'],
        note: 'Everyone can read it, so leave out names and house numbers.',
      },
      {
        title: 'Show residents a date', level: change, on: c.calendar,
        steps: list<string>('Open [News](/desk/news).', pack.board && opens(user, 'board') && 'For a board meeting, tick it and press **Put them on the residents’ calendar**.', `${pack.board && opens(user, 'board') ? 'For anything else, press' : 'Press'} **Add a date**.`, 'Say what it is, the day and the place. Then press **Put it on the residents’ calendar**.'),
      },
      {
        title: 'See what residents see',
        steps: ['Open [News](/desk/news) to see what’s up now and what’s next.', 'The [home page](/) shows it the way residents get it.'],
      },
    ],
    answers: [
      {
        title: 'Fix or add an answer', level: change,
        steps: ['Open [Questions](/desk/answers).', 'Pick an answer, or press **Write a new answer**.', 'Write it the way you’d say it to a neighbor. Name the rule it comes from.', 'Press **Publish**. To finish later, press **Save as a draft**.'],
      },
      {
        title: 'Check that an answer is still right', level: change,
        steps: ['Open [Questions](/desk/answers) and pick one that’s due for a check.', 'Read it next to the rule.', 'Press **Still right**, or fix it.'],
      },
      {
        title: 'Choose the questions on the home page', level: change,
        steps: ['Open [Suggested questions](/desk/answers/suggested).', 'Under **Add one**, write what the button says and pick what it opens.', 'If it fits a season, such as snow, pick the months. It comes back every year.', 'Press **Add to the list**, then **Move up** to put it first.'],
        note: 'An answer’s own page can do this too. Look for **Show on the home page**.',
      },
      {
        title: 'See what readers told us',
        steps: ['Open [Questions](/desk/answers).', 'Notes from readers are at the end of the page.'],
      },
    ],
    forms: [
      {
        title: 'Ask everyone something', level: change, on: pack.forms?.some((f) => f.template),
        steps: ['Open [Forms](/desk/forms).', 'Find the kind you want and press **Start one**.', 'Write the question and pick the last day.', 'Press **Start the form**, then share its link.'],
      },
      {
        title: 'Read the answers',
        steps: ['Open [Forms](/desk/forms) and pick a form.', 'The totals come first, then each answer.'],
      },
    ],
    mail: [
      {
        title: 'Answer an email to the board', on: holds,
        steps: ['Open your own mailbox. A copy of each email comes there.', 'Press Reply, write your answer and send it.', 'It goes out from the shared address. Nobody outside sees yours.'],
        note: 'You can also answer on the site. Open [Mail](/desk/mail), pick the email and press **Send**.',
      },
      {
        title: 'Write a new email from the shared address', on: holds,
        steps: ['In your own mail app, start an email to the shared address.', 'On the first line, write To: and the address it’s for.', 'Leave a line empty, write your email and send it.'],
        note: 'On the site, press **Write an email** at the top of [Mail](/desk/mail).',
      },
      {
        title: 'Clear an email that needs no answer', on: holds || opens(user, 'mail', 'change'),
        steps: ['Open [Mail](/desk/mail) and pick the email.', 'Press **Mark it done**. It leaves the Waiting list and stays under **All**.'],
        note: 'You can delete the copy in your own mailbox. The one here stays.',
      },
      {
        title: 'Find an old email', on: true,
        steps: ['Open [all the mail](/desk/mail?show=all).', 'Type a name or a word from it, then press **Find**.'],
        note: 'It has everything, even from people who had the address before.',
      },
    ],
    map: [
      {
        title: 'Put a pin on the map', level: change,
        steps: ['Open the [Map](/desk/map) and press **Add a pin**.', 'Tap the spot, then say what’s there.', 'Save it. Residents don’t see it.'],
      },
      {
        title: 'Find something on the map',
        steps: ['Open the [Map](/desk/map).', 'Pick a home or place, or turn layers on and off.', 'Tap anything to see what it is.'],
      },
    ],
    neighbors: [
      {
        title: 'Look at what a neighbor reported', level: change,
        steps: ['Open [Cards to check](/desk/neighbors).', 'Read what was reported. It stays hidden until you choose.', 'Press **Put it back** if it’s fine. If it isn’t, take it down.'],
        note: 'Don’t use what you read here for rules, fines or dues. Neighbors were promised that.',
      },
      {
        title: 'See what neighbors reported',
        steps: ['Open [Cards to check](/desk/neighbors).', 'Read what was reported, and why.', 'Someone who can change things here decides if it goes back up.'],
      },
    ],
    accounts: [
      {
        title: 'Let someone in', level: change,
        steps: ['Open [Accounts](/desk/accounts) and press **Add someone**.', 'Type their email and pick a role.', 'Press **Give them access**. The next page has a note you can send them.'],
        note: 'Give each person the smallest role that lets them do the job. You can change it later.',
      },
      {
        title: 'See what a role opens', level: change,
        steps: ['Open [Accounts](/desk/accounts#h-roles) and find the role.', 'Press **See the desk as this role**. You get the pages its people get.', 'Look around. Nothing you press is saved.', 'Press **Back to your own view** when you’re done.'],
      },
      {
        title: 'Take someone’s access away', level: change,
        steps: ['Open [Accounts](/desk/accounts) and pick the person.', 'Press **Take their access away**. It works right away.'],
      },
      {
        title: 'Give someone a shared address', level: change, on: c.mail && isMailAdmin(user),
        steps: ['Open [Accounts](/desk/accounts#h-mail) and pick the address.', 'Pick the person, then press **Give it to them**.', 'If someone had it before, press **Take it back** by their name.'],
        note: 'The old email stays, so the next person can read what was said.',
      },
    ],
  };
  return nonEmpty(areas.filter((a) => opensSome(user, a) && (a !== 'mail' || c.mail)).map((a) => ({
    id: a,
    name: upper(AREAS[a].name),
    items: (all[a] || [])
      .filter((h) => (!('on' in h) || h.on) && (!h.level || opens(user, a, h.level)))
      .map(({ title, steps, note }) => ({ title, steps, note })),
  })));
}
