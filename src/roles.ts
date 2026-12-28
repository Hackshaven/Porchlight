// What a role opens on the staff desk (docs/accounts.md). The desk is split into areas, and a role
// gives each one a level: closed, look, or change. Every address on the desk belongs to an area here,
// and one that doesn't is open to administrators only, so a page added later starts closed.

export const LEVELS = ['none', 'look', 'change'] as const;
export type Level = (typeof LEVELS)[number];

/** The areas, in the order a role's page lists them. */
export const AREAS = {
  requests: { name: 'Requests', about: 'Read what owners send in. Change: reply, add notes, sort and close.' },
  private: { name: 'Requests sent to only the board', about: "The form promises these stay with the board, so the manager's role leaves this closed." },
  reviews: { name: 'Architectural reviews', about: 'Read applications and past decisions. Change: check them, record decisions and send letters.' },
  people: { name: 'People and homes', about: 'Who has signed in and which home is theirs. Change: link people to homes.' },
  answers: { name: 'Questions and answers', about: 'What the site tells residents. Change: write, publish and take down answers.' },
  news: { name: 'News and dates', about: "Announcements and the residents' calendar. Change: publish both." },
  forms: { name: 'Forms', about: 'Forms residents fill in, with every answer. Change: start and close forms, add answers from paper.' },
  neighbors: { name: 'Neighbor cards', about: "What neighbors report about each other's cards, posts and messages. Change: take things down or put them back. A volunteer can have this and nothing else." },
  map: { name: "The board's map", about: 'Pins, fence conditions and where requests are. Change: add and move them.' },
  mail: { name: 'Board mail', about: "Every email to and from the board's shared addresses, whoever holds them. Change: mark it done, file it, or mark it as spam. Only someone who holds an address writes from it, and they see that address's mail whatever this says." },
  board: { name: 'Board room', about: "The board's own work: projects, calendar, decisions, minutes, records and filed email. Change: edit them. Each person has an inbox of their own there." },
  meetings: { name: 'Meetings and packets', about: "When the board meets, and each meeting's packet on one page. Change: add a packet and check its summary." },
  reports: { name: "The manager's reports", about: 'The monthly financial and management reports, and the questions the board has sent the manager. Change: add reports, and answer the questions.' },
  money: { name: 'Money', about: 'Budget, dues, reserves, insurance and bank accounts. Change: keep them up to date, and plan the dues.' },
  contracts: { name: 'Contracts and questions for the manager', about: "What vendors charge, the manager included, what stands out in the reports, and what the board hasn't asked yet. The manager's role leaves this closed." },
  accounts: { name: 'Accounts and roles', about: 'Who gets in and what they can do.' },
} as const;

export type Area = keyof typeof AREAS;
export type Access = Record<Area, Level>;

export const AREA_IDS = Object.keys(AREAS) as Area[];
/** What a role can be given. Accounts come with Administrator alone, since whoever gives out roles could take any. */
export const ROLE_AREAS = AREA_IDS.filter((a) => a !== 'accounts');
/** Areas that are open or closed, with nothing between: seeing one of these requests is the whole of it. */
export const YES_NO: Area[] = ['private'];

export const ADMIN = 'admin';

const all = (level: Level): Access => Object.fromEntries(AREA_IDS.map((a) => [a, level])) as Access;
export const EVERYTHING: Access = Object.freeze(all('change'));
/** For a service that checks the site. What neighbors write to each other isn't part of that, and neither is the board's mail. */
export const LOOK_ONLY: Access = Object.freeze({ ...all('look'), private: 'change', neighbors: 'none', mail: 'none' });
export const REQUESTS_ONLY: Access = Object.freeze({ ...all('none'), requests: 'change' });

const atLeast = (level: Level, wanted: Level) => LEVELS.indexOf(level) >= LEVELS.indexOf(wanted);

/** Someone at the desk: who they are, and what they open. */
export interface DeskUser {
  who: string;
  /** Whether they may change things: anywhere at all, or on the page at hand once `atPath` has set it. */
  canAct: boolean;
  /** Opens the requests desk and nothing else on the staff desk. From REQUEST_STAFF_EMAILS. */
  requestsOnly?: boolean;
  /** What their role opens. Without it, they open everything, or requests only. */
  access?: Access;
  /** The board's shared addresses they hold now, by the part before the @ (src/mail.ts). */
  offices?: string[];
  /** The role an administrator is looking as (src/preview.ts). `access` is that role's, and nothing they send is saved. */
  preview?: { id: string; name: string | null };
}

export function accessOf(user: DeskUser): Access {
  return user.access || (user.requestsOnly ? REQUESTS_ONLY : user.canAct ? EVERYTHING : LOOK_ONLY);
}

export const opens = (user: DeskUser, area: Area, wanted: Level = 'look'): boolean => atLeast(accessOf(user)[area], wanted);

/** Whether someone opens any of an area: by their role, or because they hold one of the board's addresses and so have its mail. */
export const opensSome = (user: DeskUser, area: Area): boolean => opens(user, area) || (area === 'mail' && Boolean(user.offices?.length));

/** The parts of the board room, in the order its menu has them. A role can open some without the rest. */
export const BOARD_AREAS: Area[] = ['board', 'meetings', 'reports', 'money', 'contracts'];

/** The board room's pages, by the first part of their address. Each is named, so a new one starts closed. */
const BOARD_PAGES: Record<string, Area> = {
  '': 'board', projects: 'board', 'projects.csv': 'board', calendar: 'board', 'calendar.csv': 'board', 'calendar.ics': 'board', decisions: 'board', minutes: 'board', recordings: 'board',
  records: 'board', climate: 'board', inbox: 'board', filed: 'board', agents: 'board', feedback: 'board', import: 'board',
  meetings: 'meetings', meeting: 'meetings', packets: 'meetings', reports: 'reports', money: 'money', contracts: 'contracts', 'contracts.csv': 'contracts',
};
const DESK_PAGES: Record<string, Area> = { reviews: 'reviews', people: 'people', answers: 'answers', news: 'news', forms: 'forms', map: 'map', neighbors: 'neighbors', mail: 'mail', accounts: 'accounts', visits: 'board' };
const REQUEST = /^\/desk\/r\/[A-Z]-\d{4,}$/;
export const REQUEST_FILE = /^\/desk\/r\/[A-Z]-\d{4,}\/f\/[^/]+$/;

/** The area an address on the desk belongs to, or null when it isn't in one. */
export function areaOf(path: string): Area | null {
  if (path === '/desk/requests' || REQUEST.test(path) || REQUEST_FILE.test(path)) return 'requests';
  const [, desk, page, sub = '', below] = path.split('/');
  if (desk !== 'desk') return null;
  // Kept with the reports, and closed to the manager who writes them.
  if (page === 'board' && sub === 'reports' && below === 'questions') return 'contracts';
  if (page === 'board') return Object.hasOwn(BOARD_PAGES, sub) ? BOARD_PAGES[sub] : null;
  return page && Object.hasOwn(DESK_PAGES, page) ? DESK_PAGES[page] : null;
}

/** The part of the desk an address is in, for the log: "board" for /desk/board/minutes/3. Only ever a name from this file, since a visitor can type anything after /desk/. */
export function deskPart(path: string): string {
  const page = path.split('/')[2] || '';
  if (page === 'r' || page === 'requests') return 'requests';
  return page === 'board' || Object.hasOwn(DESK_PAGES, page) ? page : 'desk';
}

/** Which page of the desk an address is, such as "desk/board/projects" for one project, or null off the desk. Only ever names from this file, as above. */
export function deskPlace(path: string): string | null {
  const [, desk, page = '', sub = ''] = path.split('/');
  if (desk !== 'desk') return null;
  if (page === 'r') return 'desk/requests';
  if (page === 'board') return sub && Object.hasOwn(BOARD_PAGES, sub) ? `desk/board/${sub === 'meeting' ? 'meetings' : sub}` : 'desk/board';
  return page === 'requests' || page === 'help' || Object.hasOwn(DESK_PAGES, page) ? `desk/${page}` : 'desk';
}

/** Whether every part of the desk is open to this person, at least to look at. What neighbors report and what the board's mail says have nothing to do with the rest. */
export const seesAll = (user: DeskUser): boolean => AREA_IDS.every((a) => a === 'neighbors' || a === 'mail' || opens(user, a));

/** Whether this person may open an address on the staff desk. */
export function mayOpenDesk(user: DeskUser, path: string): boolean {
  // The desk's front page and its help show each person what their own role opens.
  if (path === '/desk' || path === '/desk/help') return true;
  const area = areaOf(path);
  if (!area) return seesAll(user);
  // An application's drawings are part of its review. The page checks that the request is one.
  return opensSome(user, area) || (REQUEST_FILE.test(path) && opens(user, 'reviews'));
}

/** The same person with `canAct` saying what they may do at this address. */
export function atPath(user: DeskUser, path: string): DeskUser {
  const area = areaOf(path);
  // Someone who holds an address can work on its mail. The pages check which conversation it is.
  const holds = area === 'mail' && Boolean(user.offices?.length);
  return { ...user, canAct: user.canAct && (area ? holds || opens(user, area, 'change') : seesAll(user)) };
}

/** Whether requests sent to only the board stay hidden from this person. */
export const sharedOnly = (user: DeskUser): boolean => !opens(user, 'private');

/** What is written down for a role, as levels. Anything unknown or missing is closed. */
export function readAccess(id: string, json: string): Access {
  if (id === ADMIN) return { ...EVERYTHING };
  let saved: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(json);
    if (parsed && typeof parsed === 'object') saved = parsed as Record<string, unknown>;
  } catch {
    // Closed, rather than a guess.
  }
  const access = all('none');
  for (const a of ROLE_AREAS) if (Object.hasOwn(saved, a) && LEVELS.includes(saved[a] as Level)) access[a] = saved[a] as Level;
  return settled(access);
}

/** Closes what makes no sense alone: requests sent to only the board are requests. */
export function settled(access: Access): Access {
  const out = { ...access };
  if (out.requests === 'none' && out.reviews === 'none') out.private = 'none';
  if (out.private === 'look') out.private = 'change';
  return out;
}

/** What a role opens, in a sentence: "Requests. Can look at Forms." `on` leaves out what the site doesn't use. */
export function accessWords(access: Access, on: Area[] = AREA_IDS): string {
  const list = (areas: Area[]) => areas.map((a) => AREAS[a].name).join(', ');
  const open = on.filter((a) => access[a] !== 'none');
  const shut = on.filter((a) => access[a] === 'none');
  if (!open.length) return 'Nothing.';
  const change = open.filter((a) => access[a] === 'change' && !YES_NO.includes(a));
  const look = open.filter((a) => access[a] === 'look');
  const most = open.length > shut.length;
  if (most && !look.length) return `Everything${shut.length ? ` except ${list(shut)}` : ''}.`;
  if (most && !change.length) return `Can look at everything${shut.length ? ` except ${list(shut)}` : ''}, and change nothing.`;
  const extra = open.filter((a) => YES_NO.includes(a));
  return [change.length || extra.length ? `${list([...change, ...extra])}.` : '', look.length ? `Can look at ${list(look)}.` : ''].filter(Boolean).join(' ');
}

/**
 * Whether someone answers the board's questions as the manager: they can change the reports, and open
 * neither the board room nor the board's own list of questions. Anyone else who opens the manager's
 * page only reads it.
 */
export const answersBoard = (user: DeskUser): boolean => opens(user, 'reports', 'change') && !opens(user, 'board') && !opens(user, 'contracts');

/**
 * Takes the links to pages this person can't open off a page, so nobody is sent to a closed door. A
 * button goes; a link in a sentence stays as its words. What a page says is each page's own business:
 * this never hides anything but the way there.
 */
export function openLinks(html: string, user: DeskUser): string {
  return html.replace(/<a\s([^>]*?)href="(\/desk[^"]*)"([^>]*)>([\s\S]*?)<\/a>/g, (link, before: string, href: string, after: string, words: string) => {
    const path = href.replace(/[?#].*$/, '').replace(/\/+$/, '');
    if (path === '/desk/sign-out' || mayOpenDesk(user, path)) return link;
    return /class="[^"]*\bbtn\b/.test(`${before} ${after}`) ? '' : words;
  });
}
