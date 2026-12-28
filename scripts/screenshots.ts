// Takes pictures of the demo's main pages at desktop and phone width and, when given an
// older checkout, shows what changed. The Screenshots workflow runs it on pull requests.
//
//   node scripts/screenshots.ts [--before <older checkout>] [--out <folder>] [--browser <path>]
//
// Both checkouts need `npm ci` first. Open report.html in the output folder. A changed
// picture is something to look at, not a failure: the script fails only when a page
// doesn't load, gets wider than the screen when it wasn't before, or has a barrier for
// people with disabilities that axe can find (WCAG 2.2, levels A and AA). Every page's
// contrast is checked in the dark too, and a few pages are photographed that way.

import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import type axeCore from 'axe-core';
import { chromium, type Browser, type Page } from 'playwright-core';

/**
 * The pages to photograph. `signedIn` pages use the demo's made-up owner. `as` pages use the
 * desk as someone with less access: the manager, the review committee, or someone who only looks.
 * `touring` goes there from the stop of the tour before it.
 * `status` is the answer to expect, if not 200. `dark` takes a second picture in the dark.
 */
const PAGES: Array<{ name: string; title: string; path: string; dark?: boolean; touring?: boolean; signedIn?: boolean; as?: 'requests' | 'manager' | 'review' | 'look'; status?: number }> = [
  // A set hour and a set sky, so two runs at different times of day are the same. The first page is as
  // someone new sees it. After a step of a tour, its welcome is gone, here and on the pages below.
  { name: 'welcome', title: 'Home on a first visit', path: '/?weather=partly', dark: true },
  { name: 'tour-start', title: 'The first step of the tour', path: '/?tour=site.find&weather=partly', dark: true },
  { name: 'tour-away', title: 'Looking something up on the tour', path: '/faq?q=fence', touring: true, dark: true },
  { name: 'tour-fixes', title: 'A step of the tour on a picture', path: '/explorer?tour=site.fixes' },
  { name: 'tour-picked', title: 'After a tap on that picture', path: '/explorer?view=rowhome-front&part=gutters#answer', touring: true },
  { name: 'tour-change', title: 'A step of the tour on a card', path: '/forms?tour=site.change' },
  { name: 'tour-map', title: 'A step of the tour on the map', path: '/map?tour=site.map' },
  { name: 'tour-end', title: 'The last step of the tour', path: '/?tour=site.end&weather=partly' },
  { name: 'help', title: 'Help', path: '/help', dark: true },
  { name: 'home', title: 'Home', path: '/?weather=partly', dark: true },
  { name: 'home-snow', title: 'Home on a snowy night in December', path: '/?weather=snow&time=night&day=12-24' },
  { name: 'home-storm', title: 'Home in a thunderstorm', path: '/?weather=storm' },
  { name: 'explorer', title: 'Who fixes this?', path: '/explorer' },
  { name: 'explorer-part', title: 'Who fixes this? (gutters)', path: '/explorer?part=gutters', dark: true },
  { name: 'explorer-house', title: 'Who fixes this? (a detached house)', path: '/explorer?type=house', dark: true },
  { name: 'faq', title: 'Questions', path: '/faq' },
  { name: 'menu', title: 'The menu, open', path: '/faq', dark: true },
  { name: 'faq-search', title: 'Questions (search)', path: '/faq?q=fense' },
  { name: 'faq-tag', title: 'Questions with a tag', path: '/faq?tag=approval' },
  { name: 'faq-answer', title: 'One answer', path: '/faq/can-i-put-up-a-fence-and-how-tall-can-it-be', dark: true },
  { name: 'faq-suggest', title: 'Suggest a question', path: '/faq/suggest?answer=solar-panels' },
  { name: 'privacy', title: 'Your privacy', path: '/privacy', dark: true },
  { name: 'paint', title: 'Paint colors', path: '/paint' },
  { name: 'our-story', title: 'Our story', path: '/p/our-story', dark: true },
  { name: 'map', title: 'Map', path: '/map' },
  { name: 'map-flood', title: 'Map with the flood zones on', path: '/map?layer=flood' },
  { name: 'map-place', title: 'A place with an event on the map', path: '/map?at=the-green', dark: true },
  { name: 'map-home', title: 'A home on the map', path: '/map' },
  { name: 'map-walk', title: 'Walking on the map', path: '/map' },
  { name: 'map-measure', title: 'Measuring on the map', path: '/map' },
  { name: 'map-list', title: 'Map as a list', path: '/map/list' },
  { name: 'library', title: 'Documents', path: '/library' },
  { name: 'library-search', title: 'Documents (search)', path: '/library?q=fence' },
  { name: 'library-page', title: 'A document page', path: '/library/declaration/2' },
  { name: 'calendar', title: "The residents' calendar", path: '/calendar' },
  { name: 'emergency', title: 'Emergencies', path: '/emergency', dark: true },
  { name: 'ask', title: 'Ask', path: '/ask' },
  { name: 'ask-search', title: 'A search on the Ask page', path: '/ask?q=gutters' },
  { name: 'ask-question', title: 'A question for the helper, before it is asked', path: '/ask?q=How%20tall%20can%20a%20fence%20be%3F' },
  { name: 'request', title: 'Send a request', path: '/request', dark: true },
  { name: 'forms', title: 'Forms', path: '/forms' },
  { name: 'form-request', title: 'A request form', path: '/forms/exterior-change' },
  { name: 'form-repair', title: 'A repair request', path: '/forms/repair?part=gutters' },
  { name: 'form-spot', title: 'Marking the spot on a repair request', path: '/forms/repair' },
  { name: 'form-rsvp', title: 'An RSVP', path: '/forms/rsvp/potluck-on-the-green' },
  { name: 'form-tracking', title: 'A request that came in on a form', path: '/r/sample-link-for-request-A-0002' },
  { name: 'form-tracking-spot', title: 'A request with its spot marked', path: '/r/sample-link-for-request-M-0002' },
  { name: 'tracking-spot', title: 'A request from the general form with its spot marked', path: '/r/sample-link-for-request-C-0001' },
  { name: 'tracking', title: "A request, the resident's side", path: '/r/sample-link-for-request-A-0001' },
  { name: 'tracking-board', title: 'A request only the board sees, the resident\'s side', path: '/r/sample-link-for-request-C-0002' },
  { name: 'signin', title: 'Sign in', path: '/signin' },
  { name: 'desk-welcome', title: "The staff desk's front page on a first visit", path: '/desk' },
  { name: 'desk-tour', title: 'The first step of the staff tour', path: '/desk?tour=desk.home', dark: true },
  { name: 'desk-tour-menu', title: 'A step of the staff tour on the menu', path: '/desk?tour=desk.menu' },
  { name: 'desk-tour-requests', title: 'A step of the staff tour on a table', path: '/desk/requests?tour=desk.requests' },
  { name: 'desk-help', title: 'Help on the staff desk', path: '/desk/help', dark: true },
  { name: 'desk', title: "The staff desk's front page, for the board", path: '/desk', dark: true },
  { name: 'desk-requests', title: 'Requests on the desk', path: '/desk/requests' },
  { name: 'desk-requests-spam', title: 'Requests marked as spam', path: '/desk/requests?show=spam' },
  { name: 'desk-requests-marked', title: 'Right after marking one as spam', path: '/desk/requests?marked=X-0001' },
  { name: 'desk-menu', title: 'The staff menu, open', path: '/desk/board/projects' },
  { name: 'desk-request', title: 'A request on the desk', path: '/desk/r/A-0001', dark: true },
  { name: 'desk-request-board', title: 'A request only the board sees', path: '/desk/r/C-0002' },
  { name: 'desk-request-spam', title: 'A request marked as spam', path: '/desk/r/X-0001' },
  { name: 'desk-request-suggested', title: 'What the AI suggests for a request', path: '/desk/r/Q-0002' },
  { name: 'desk-request-drafted', title: "The AI's draft in the reply box", path: '/desk/r/Q-0002?draft=1' },
  { name: 'desk-request-placed', title: 'A request that is on the map', path: '/desk/r/M-0002' },
  { name: 'desk-forms', title: 'Forms on the desk', path: '/desk/forms' },
  { name: 'desk-form', title: "A form's answers", path: '/desk/forms/rsvp/potluck-on-the-green' },
  { name: 'desk-form-start', title: 'Starting a form', path: '/desk/forms/new?from=poll' },
  { name: 'desk-form-add', title: 'Recording a vote result', path: '/desk/forms/owner-votes?view=add' },
  { name: 'desk-answers', title: 'Questions and answers on the desk', path: '/desk/answers' },
  { name: 'desk-answer', title: 'Editing an answer', path: '/desk/answers/when-can-trash-and-recycling-bins-go-out' },
  { name: 'desk-answer-new', title: 'Writing a new answer', path: '/desk/answers/new?note=2' },
  { name: 'desk-answers-suggested', title: 'The suggested questions on the home page', path: '/desk/answers/suggested' },
  { name: 'desk-answers-import', title: 'Bringing in a file of answers', path: '/desk/answers/import' },
  { name: 'desk-news', title: 'News and dates on the desk', path: '/desk/news' },
  { name: 'desk-announcement', title: 'An announcement', path: '/desk/news/1' },
  { name: 'desk-announcement-new', title: 'Writing an announcement', path: '/desk/news/new' },
  { name: 'desk-announcement-map', title: 'Putting a notice on the map', path: '/desk/news/new?title=Guest+parking+is+plowed&spot=guest-parking&pin=snow' },
  { name: 'desk-public-date', title: "A date on the residents' calendar", path: '/desk/news/dates/1' },
  { name: 'desk-visits', title: 'Who uses the site', path: '/desk/visits', dark: true },
  { name: 'desk-visits-board', title: 'Which days the board came in', path: '/desk/visits?who=board' },
  { name: 'desk-visits-year', title: 'Visits over a year', path: '/desk/visits?span=year' },
  { name: 'desk-people', title: 'People on the desk', path: '/desk/people' },
  { name: 'desk-neighbors', title: 'Neighbor cards to check', path: '/desk/neighbors', dark: true },
  { name: 'desk-map', title: 'The board\'s map', path: '/desk/map' },
  { name: 'desk-map-home', title: 'A home on the board\'s map', path: '/desk/map?at=home-2-orchard-lane' },
  { name: 'desk-map-pin', title: 'A pin on the board\'s map', path: '/desk/map?pin=1' },
  { name: 'desk-map-list', title: 'The board\'s map as a list', path: '/desk/map/list' },
  { name: 'board-projects', title: 'Board projects', path: '/desk/board/projects' },
  { name: 'board-project', title: 'A board project', path: '/desk/board/projects/G-1' },
  { name: 'board-calendar', title: 'Board calendar', path: '/desk/board/calendar', dark: true },
  { name: 'board-calendar-list', title: 'Board calendar as a list', path: '/desk/board/calendar?view=list' },
  { name: 'board-calendar-snow', title: 'Board calendar with snow days', path: '/desk/board/calendar?month=2026-03' },
  { name: 'board-snow-day', title: 'A snow day', path: '/desk/board/calendar/weather/2026-03-12' },
  { name: 'board-climate', title: 'Climate', path: '/desk/board/climate', dark: true },
  { name: 'board-contracts', title: 'Contracts', path: '/desk/board/contracts', dark: true },
  { name: 'board-prices', title: 'Price history', path: '/desk/board/contracts/prices' },
  { name: 'board-contract', title: 'A contract', path: '/desk/board/contracts/4' },
  { name: 'board-contract-new', title: 'Add the contract that comes next', path: '/desk/board/contracts/new?after=1' },
  { name: 'board-date', title: 'A calendar date', path: '/desk/board/calendar/D-3' },
  { name: 'board-date-new', title: 'Add a date', path: '/desk/board/calendar/new' },
  { name: 'board-meeting-new', title: 'Add a meeting', path: '/desk/board/calendar/new?kind=meeting' },
  { name: 'board-project-new', title: 'Add a project', path: '/desk/board/projects/new' },
  { name: 'board-meeting', title: 'Getting ready for a meeting', path: '/desk/board/meeting/next' },
  { name: 'board-decisions', title: 'Board decisions', path: '/desk/board/decisions' },
  { name: 'board-minutes', title: 'Minutes', path: '/desk/board/minutes' },
  { name: 'board-minutes-draft', title: 'An AI draft of the minutes', path: '/desk/board/minutes/1' },
  { name: 'board-minutes-new', title: 'Draft the minutes', path: '/desk/board/minutes/new?meeting=D-1' },
  { name: 'board-minutes-hand', title: 'Write the minutes by hand', path: '/desk/board/minutes/new?meeting=D-1&by=hand' },
  { name: 'board-inbox', title: 'Your board room inbox', path: '/desk/board/inbox' },
  { name: 'board-inbox-item', title: 'Filing an email', path: '/desk/board/inbox/2' },
  { name: 'board-agents', title: "People's own AI agents", path: '/desk/board/agents' },
  { name: 'board-agents-reads', title: 'What AI agents have read', path: '/desk/board/agents/reads' },
  { name: 'board-project-filled', title: 'A project form an AI agent filled in', path: '/desk/board/projects/G-1?fill-next=Ask+the+third+company+for+its+bid+by+Friday.#change' },
  { name: 'board-filed', title: 'A filed recording', path: '/desk/board/filed/1' },
  { name: 'board-packet-checked', title: 'A packet summary someone checked', path: '/desk/board/packets/1' },
  { name: 'board-packet', title: 'An AI draft of a packet summary', path: '/desk/board/packets/2' },
  { name: 'board-packet-new', title: 'Summarize a packet', path: '/desk/board/packets/new?meeting=D-2' },
  { name: 'board-reports', title: "The manager's reports", path: '/desk/board/reports' },
  { name: 'board-reports-money', title: 'Money by month', path: '/desk/board/reports/money', dark: true },
  { name: 'board-reports-questions', title: 'Questions for the manager', path: '/desk/board/reports/questions' },
  { name: 'board-reports-financial', title: 'A financial report', path: '/desk/board/reports/5' },
  { name: 'board-reports-management', title: 'A management report', path: '/desk/board/reports/8' },
  { name: 'board-reports-add', title: 'Add a report', path: '/desk/board/reports/add' },
  { name: 'board-money', title: 'The budget', path: '/desk/board/money' },
  { name: 'board-dues', title: "Next year's dues", path: '/desk/board/money/dues', dark: true },
  { name: 'board-dues-costs', title: "Changing a year's costs", path: '/desk/board/money/dues/1/costs' },
  { name: 'board-dues-sheet', title: 'Working on the dues in a spreadsheet', path: '/desk/board/money/dues/1/spreadsheet' },
  { name: 'board-dues-cost', title: 'One cost in the dues', path: '/desk/board/money/dues/1/costs/4' },
  { name: 'board-dues-rules', title: 'Who pays what', path: '/desk/board/money/dues/rules' },
  { name: 'board-dues-group', title: 'How one group of costs is split', path: '/desk/board/money/dues/rules/groups/2' },
  { name: 'board-dues-group-new', title: 'Adding a group of costs', path: '/desk/board/money/dues/rules/groups/new' },
  { name: 'board-dues-owners', title: 'The budget and dues page for owners', path: '/desk/board/money/dues/1/owners' },
  { name: 'board-dues-start', title: 'Starting a dues plan', path: '/desk/board/money/dues/new' },
  { name: 'board-money-reserves', title: 'Reserves', path: '/desk/board/money/reserves', dark: true },
  { name: 'board-money-fund', title: 'A reserve fund', path: '/desk/board/money/reserves/1' },
  { name: 'board-money-insurance', title: 'Insurance', path: '/desk/board/money/insurance' },
  { name: 'board-money-accounts', title: 'Accounts', path: '/desk/board/money/accounts' },
  { name: 'board-money-sales', title: 'Recorded sales', path: '/desk/board/money/sales', dark: true },
  { name: 'board-money-sale', title: 'One recorded sale', path: '/desk/board/money/sales/3' },
  { name: 'board-disclosures', title: 'What owners get each year', path: '/desk/board/records' },
  { name: 'board-disclosure', title: 'One thing owners get each year', path: '/desk/board/records/2027/minutes' },
  { name: 'board-records', title: 'Records requests', path: '/desk/board/records/requests' },
  { name: 'board-records-request', title: 'A records request', path: '/desk/board/records/requests/2' },
  { name: 'board-records-new', title: 'Writing down the answer to a records request', path: '/desk/board/records/requests/new?from=D-0001' },
  { name: 'board-feedback', title: 'Board room feedback', path: '/desk/board/feedback' },
  { name: 'board-import', title: 'Bring in a spreadsheet', path: '/desk/board/import?kind=project' },
  { name: 'mail', title: "The board's mail", path: '/desk/mail', dark: true },
  { name: 'mail-all', title: "All of the board's mail", path: '/desk/mail?show=all' },
  { name: 'mail-thread', title: 'An email with an answer to write', path: '/desk/mail/5', dark: true },
  { name: 'mail-filed', title: 'A conversation filed with a project', path: '/desk/mail/3' },
  { name: 'mail-not-sent', title: "An email that didn't go out", path: '/desk/mail/1' },
  { name: 'mail-new', title: 'Writing an email from a shared address', path: '/desk/mail/new' },
  { name: 'accounts', title: 'Accounts and roles', path: '/desk/accounts' },
  { name: 'account-mail', title: 'Who has a shared address', path: '/desk/accounts/mail/treasurer' },
  { name: 'account', title: "One person's access", path: '/desk/accounts/3' },
  { name: 'account-ended', title: 'Someone whose access was taken away', path: '/desk/accounts/1' },
  { name: 'account-new', title: 'Add someone to the desk', path: '/desk/accounts/new' },
  { name: 'account-role', title: 'One role', path: '/desk/accounts/roles/board' },
  { name: 'account-preview', title: 'The desk as another role', path: '/desk/accounts/roles/manager', dark: true },
  { name: 'requests-only', title: 'The desk with requests only', path: '/desk/requests', as: 'requests' },
  { name: 'requests-only-request', title: 'A request, with requests only', path: '/desk/r/M-0002', as: 'requests' },
  { name: 'requests-only-closed', title: 'A staff page closed to requests only', path: '/desk/board/projects', as: 'requests', status: 403 },
  { name: 'manager-home', title: "The staff desk's front page, for the management company", path: '/desk', as: 'manager' },
  { name: 'manager-tour', title: 'A step of the staff tour, for the management company', path: '/desk/board/reports/asked?tour=desk.asked', as: 'manager' },
  { name: 'manager-help', title: 'Help, for the management company', path: '/desk/help', as: 'manager' },
  { name: 'manager-meetings', title: 'Meetings, for the management company', path: '/desk/board/meetings', as: 'manager' },
  { name: 'manager-meeting', title: 'A meeting, for the management company', path: '/desk/board/meeting/next', as: 'manager' },
  { name: 'manager-reports', title: 'Reports, for the management company', path: '/desk/board/reports', as: 'manager' },
  { name: 'manager-asked', title: 'Questions from the board, for the management company', path: '/desk/board/reports/asked', as: 'manager' },
  { name: 'manager-money', title: 'The budget, for the management company', path: '/desk/board/money', as: 'manager' },
  { name: 'review-only', title: 'The desk for the review committee', path: '/desk/reviews', as: 'review' },
  { name: 'look-only', title: "The staff desk's front page, for someone who can only look", path: '/desk', as: 'look' },
  { name: 'not-found', title: 'Page not found', path: '/no-such-page', status: 404 },
  { name: 'about', title: 'About the demo', path: '/demo' },
  { name: 'demo-visits', title: "The demo's own visits, with none yet", path: '/demo/visits' },
  { name: 'me-welcome', title: 'Your home on a first visit', path: '/me', signedIn: true },
  { name: 'me-tour', title: "A step of a resident's tour", path: '/me?tour=home.details', signedIn: true },
  { name: 'me', title: 'Your home', path: '/me', signedIn: true },
  { name: 'form-poll', title: 'A straw poll, signed in', path: '/forms/poll/new-mailbox-kiosks', signedIn: true },
  { name: 'neighbors', title: 'Neighbor cards', path: '/neighbors', dark: true, signedIn: true },
  { name: 'neighbors-search', title: 'Neighbor cards (search)', path: '/neighbors?q=dog', signedIn: true },
  { name: 'neighbor', title: "One neighbor's card", path: '/neighbors/c/2', dark: true, signedIn: true },
  { name: 'neighbor-report', title: 'Reporting something on a card', path: '/neighbors/c/2/report', signedIn: true },
  { name: 'neighbor-card', title: 'Your own neighbor card', path: '/neighbors/card', dark: true, signedIn: true },
  { name: 'hands', title: 'Lend a hand', path: '/neighbors/hands', signedIn: true },
  { name: 'hands-new', title: 'Asking for a hand', path: '/neighbors/hands/new', signedIn: true },
  { name: 'hands-post', title: 'Answering someone in Lend a hand', path: '/neighbors/hands/2', signedIn: true },
  { name: 'neighbor-messages', title: 'Messages between neighbors', path: '/neighbors/messages', signedIn: true },
  { name: 'neighbor-talk', title: 'A conversation with a neighbor', path: '/neighbors/messages/1', signedIn: true },
  { name: 'inbox', title: "The demo's emails", path: '/demo/inbox', signedIn: true },
  { name: 'reviews', title: 'Architectural reviews', path: '/desk/reviews' },
  { name: 'review', title: 'A review that is ready to decide', path: '/desk/reviews/A-0001' },
  { name: 'review-missing', title: 'A review with pieces missing', path: '/desk/reviews/A-0002' },
  { name: 'review-sent', title: 'A review whose letter went out', path: '/desk/reviews/A-0003' },
  { name: 'review-letter', title: 'A decision letter to print', path: '/desk/reviews/A-0003/letter' },
  { name: 'review-decisions', title: 'Past architectural decisions', path: '/desk/reviews/decisions' },
  { name: 'review-earlier', title: 'Add an earlier decision', path: '/desk/reviews/decisions/new' },
];

/** `widths` are where to look for a page wider than its window. At 1000 the staff menu leaves a page the least room. */
const SIZES = [
  { name: 'desktop', title: 'Desktop', width: 1280, height: 900, widths: [1280, 1000] },
  { name: 'phone', title: 'Phone', width: 390, height: 844, widths: [390] },
];

interface Shot {
  status: number;
  png: Buffer;
  /** The widths at which the page is wider than the window. */
  tooWide: number[];
  /** What axe found that breaks WCAG 2.2 at level A or AA. */
  barriers: string[];
}

interface Result {
  key: string;
  title: string;
  state: 'same' | 'changed' | 'new' | 'gone';
  /** Share of the picture that changed, 0 to 1. */
  share: number;
  problems: string[];
}

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const root = resolve(import.meta.dirname, '..');
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const before = option('--before') && resolve(option('--before')!);
const out = resolve(option('--out') || join(root, 'dist', 'screenshots'));

/** The demo with a stand-in AI, because the real one needs a Cloudflare account. */
const STAND_IN = `import worker, { Sandbox as Demo } from './demo/worker.ts';
const AI = { run: () => Promise.reject(new Error('no AI in screenshots')) };
export class Sandbox extends Demo {
  constructor(state, env) {
    super(state, { ...env, AI });
  }
}
export default worker;
`;

/** Starts a checkout's demo on this computer. */
async function serve(dir: string, port: number): Promise<{ url: string; stop: () => void }> {
  const settings = JSON.parse(readFileSync(join(dir, 'wrangler.demo.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  delete settings.ai;
  // Beside the originals, because their paths are relative to the file.
  const main = join(dir, `.screenshots-${port}.js`);
  const config = join(dir, `.screenshots-${port}.json`);
  writeFileSync(main, STAND_IN);
  writeFileSync(config, JSON.stringify({ ...settings, main }));
  const child: ChildProcess = spawn(join(dir, 'node_modules', '.bin', 'wrangler'), ['dev', '--config', config, '--port', String(port), '--inspector-port', String(port + 100), '--persist-to', join(out, `.state-${port}`), '--show-interactive-dev-session=false'], {
    cwd: dir,
    detached: true,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout!.on('data', (d) => (log += d));
  child.stderr!.on('data', (d) => (log += d));
  const stop = () => {
    // The whole group, because wrangler runs the Worker in a process of its own.
    if (child.exitCode === null) process.kill(-child.pid!, 'SIGTERM');
    for (const file of [main, config]) rmSync(file, { force: true });
  };
  const url = `http://localhost:${port}`;
  for (let i = 0; i < 120 && child.exitCode === null; i++) {
    const up = await fetch(`${url}/healthz`).then((r) => r.ok, () => false);
    if (up) return { url, stop };
    await new Promise((done) => setTimeout(done, 500));
  }
  stop();
  throw new Error(`The demo in ${dir} didn't start.\n${log}`);
}

/** Runs axe on the open page, for the parts of WCAG 2.2 A and AA that a program can check, then for contrast alone in the dark. */
async function barriers(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  const found = (runOnly: string[]) =>
    page.evaluate(async (only) => {
      const { violations } = await (window as unknown as { axe: typeof axeCore }).axe.run(document, { runOnly: only });
      return violations.map((v) => `${v.help} (${v.id}), ${v.nodes.length} place(s), such as ${v.nodes[0].html.slice(0, 160)}`);
    }, runOnly);
  const light = await found(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  await page.emulateMedia({ colorScheme: 'dark' });
  const dark = await found(['color-contrast']);
  await page.emulateMedia({ colorScheme: 'light' });
  return [...light, ...dark.map((b) => `In the dark: ${b}`)];
}

/** Every page at every size, keyed like "home-desktop". */
async function photograph(browser: Browser, url: string, check = false): Promise<Map<string, Shot>> {
  const shots = new Map<string, Shot>();
  // Both sizes at once. Each has cookies of its own, and so a copy of the demo of its own.
  await Promise.all(SIZES.map(async (size) => {
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: size.name === 'phone', reducedMotion: 'reduce' });
    const page = await context.newPage();
    let signedIn = false;
    let as: string | undefined;
    for (const p of PAGES) {
      if (p.as !== as) {
        const switched = await page.goto(`${url}/demo/desk${p.as ? `?as=${p.as}` : ''}`);
        // The version before may not have this kind of sign-in, so it has no page to compare.
        if (!switched?.ok()) continue;
        as = p.as;
      }
      if (p.signedIn && !signedIn) {
        await page.goto(`${url}/signin`);
        await page.click('form[action="/demo/signin"] button');
        await page.waitForURL(`${url}/me`);
        signedIn = true;
      }
      if (!p.touring) await context.clearCookies({ name: '__Host-tour' });
      const response = await page.goto(url + p.path, { waitUntil: 'load' });
      // Pictures further down load only when they are near the screen.
      await page.evaluate(() => Promise.all([...document.images].map((img) => ((img.loading = 'eager'), img.decode().catch(() => undefined)))));
      // Which commit it is differs in every picture before and after, and isn't a change to the page.
      await page.evaluate(() => document.querySelectorAll('.version :is(a, span)').forEach((x) => (x.textContent = 'the same')));
      // A form's photo opens with a press. Its picture loads then. The version before may not have one.
      if (p.name === 'form-spot' && (await page.$('.spot summary'))) {
        await page.click('.spot summary');
        await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode().catch(() => undefined))));
        await page.click('.spot-window');
      }
      // Only a narrow window has the menu behind a button.
      if (p.name.endsWith('menu') && (await page.isVisible('nav.main summary'))) await page.click('nav.main summary');
      // The way in to another role's desk is a button, and so is the way back.
      const looks = p.name === 'account-preview' && Boolean(await page.$('form[action="/desk/accounts/preview"] button'));
      if (looks) await Promise.all([page.waitForURL(`${url}/desk`), page.click('form[action="/desk/accounts/preview"] button')]);
      // The 3D map draws after the page loads. Its message goes away when it is ready.
      if (await page.$('canvas#view')) await page.waitForSelector('#load', { state: 'hidden', timeout: 60_000 });
      if (p.name === 'map-home' && (await page.$('#find'))) {
        await page.selectOption('#find', { label: '2 Orchard Lane' });
        await page.waitForSelector('#card', { state: 'visible' });
      }
      if ((p.name === 'map-place' || p.name === 'desk-map-home') && (await page.$('#find optgroup'))) await page.waitForSelector('#card', { state: 'visible' });
      if (p.name === 'map-walk' && (await page.$('[data-do=walk]'))) {
        await page.click('[data-do=walk]');
        await page.click('#stand-here');
        await page.waitForSelector('.map.walking');
      }
      if (p.name === 'map-measure' && (await page.$('#measure'))) {
        await page.click('#measure');
        await page.click('[data-measure=area]');
        await page.focus('#view');
        for (const [key, times] of [['ArrowRight', 3], ['ArrowUp', 3], ['ArrowLeft', 3], ['ArrowDown', 1]] as const) {
          await page.keyboard.press('Enter');
          for (let i = 0; i < times; i++) await page.keyboard.press(key);
        }
      }
      // Taking the picture can leave the page further down, where the map covers part of the list under it.
      const top = await page.evaluate(() => window.scrollY);
      const png = await page.screenshot({ fullPage: true, animations: 'disabled' });
      await page.evaluate((y) => window.scrollTo(0, y), top);
      const shot: Shot = {
        status: response?.status() ?? 0,
        png,
        tooWide: [],
        barriers: check ? await barriers(page) : [],
      };
      for (const width of size.widths) {
        await page.setViewportSize({ width, height: size.height });
        if (await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) shot.tooWide.push(width);
      }
      await page.setViewportSize({ width: size.width, height: size.height });
      shots.set(`${p.name}-${size.name}`, shot);
      if (p.dark) {
        await page.emulateMedia({ colorScheme: 'dark' });
        shots.set(`${p.name}-dark-${size.name}`, { ...shot, png: await page.screenshot({ fullPage: true, animations: 'disabled' }), tooWide: [], barriers: [] });
        await page.emulateMedia({ colorScheme: 'light' });
      }
      if (looks) await context.clearCookies({ name: '__Host-as' });
    }
    await context.close();
  }));
  return shots;
}

/** Compares two pictures in the browser. Changed spots come back in red on a faded copy. */
async function compare(page: Page, a: Buffer, b: Buffer): Promise<{ share: number; diff: Buffer }> {
  const answer = await page.evaluate(
    async ([one, two]) => {
      const load = async (data: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${data}`;
        await img.decode();
        return img;
      };
      const [x, y] = [await load(one), await load(two)];
      const width = Math.max(x.width, y.width);
      const height = Math.max(x.height, y.height);
      const pixels = (img: HTMLImageElement) => {
        const c = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')!;
        c.drawImage(img, 0, 0);
        return c.getImageData(0, 0, width, height);
      };
      const [p, q] = [pixels(x).data, pixels(y).data];
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const picture = new ImageData(width, height);
      let changed = 0;
      for (let i = 0; i < p.length; i += 4) {
        const far = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2]), Math.abs(p[i + 3] - q[i + 3]));
        const differs = far > 8;
        if (differs) changed++;
        const grey = 255 - (255 - (q[i] + q[i + 1] + q[i + 2]) / 3) * 0.25;
        picture.data.set(differs ? [214, 0, 40, 255] : [grey, grey, grey, 255], i);
      }
      canvas.getContext('2d')!.putImageData(picture, 0, 0);
      return { share: changed / (width * height), diff: canvas.toDataURL('image/png').split(',')[1] };
    },
    [a.toString('base64'), b.toString('base64')],
  );
  return { share: answer.share, diff: Buffer.from(answer.diff, 'base64') };
}

const percent = (share: number) => (share < 0.001 ? 'under 0.1%' : `${(share * 100).toFixed(1)}%`);
const describe = (r: Result) => ({ same: 'No change', changed: `Changed (${percent(r.share)} of the picture)`, new: before ? 'New page' : 'Photographed', gone: 'Page is gone' })[r.state];

function report(results: Result[]): string {
  const looked = results.filter((r) => r.state !== 'same' || r.problems.length);
  const rest = results.filter((r) => !looked.includes(r));
  const picture = (file: string, caption: string) => (existsSync(join(out, file)) ? `<figure><figcaption>${caption}</figcaption><a href="${file}"><img src="${file}" alt="${caption}" loading="lazy"></a></figure>` : '');
  const section = (r: Result) => `<section id="${r.key}"><h2>${r.title}</h2><p>${[describe(r), ...r.problems].join('. ')}.</p><div class="row">${picture(`${r.key}.before.png`, 'Before')}${picture(`${r.key}.after.png`, before ? 'After' : 'Now')}${picture(`${r.key}.diff.png`, 'What changed, in red')}</div></section>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Screenshots</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:24px;color:#222;background:#fff}section{border-top:1px solid #ccc;padding:16px 0}h2{margin:0}.row{display:flex;gap:16px;align-items:flex-start}figure{margin:0;flex:0 1 420px;min-width:0}img{max-width:100%;border:1px solid #ccc}</style>
<h1>Screenshots</h1><p>${headline(results)}</p>
${looked.map(section).join('\n')}
${rest.length ? `<details><summary>${rest.length} pictures with no change</summary>${rest.map(section).join('\n')}</details>` : ''}
</html>`;
}

function headline(results: Result[]): string {
  if (!before) return `${results.length} pictures taken, with nothing older to compare them with.`;
  const count = results.filter((r) => r.state !== 'same').length;
  return count ? `${count} of ${results.length} pictures changed.` : `None of the ${results.length} pictures changed.`;
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const servers: Array<{ url: string; stop: () => void }> = [];
const browserPath = option('--browser') || process.env.BROWSER_PATH;
const browser = await chromium.launch(browserPath ? { executablePath: browserPath } : { channel: 'chrome' });
const results: Result[] = [];
try {
  const visit = async (dir: string, port: number) => {
    const server = await serve(dir, port);
    servers.push(server);
    return photograph(browser, server.url, dir === root);
  };
  const [after, older] = await Promise.all([visit(root, 8801), before ? visit(before, 8802) : new Map<string, Shot>()]);

  const table = await (await browser.newContext()).newPage();
  for (const size of SIZES) {
    for (const p of PAGES.flatMap((page) => (page.dark ? [page, { ...page, name: `${page.name}-dark`, title: `${page.title}, in the dark` }] : [page]))) {
      const key = `${p.name}-${size.name}`;
      const expected = p.status ?? 200;
      const [b, a] = [older.get(key), after.get(key)!];
      const [was, is] = [b?.status === expected, a.status === expected];
      const result: Result = { key, title: `${p.title}, ${size.title.toLowerCase()}`, state: was ? (is ? 'same' : 'gone') : 'new', share: 0, problems: [] };
      if (!is) result.problems.push(`The page answered ${a.status} instead of ${expected}`);
      for (const width of a.tooWide) if (!(was && b!.tooWide.includes(width))) result.problems.push(`The page is wider than a window of ${width} pixels`);
      result.problems.push(...a.barriers);
      writeFileSync(join(out, `${key}.after.png`), a.png);
      if (was) {
        const { share, diff } = await compare(table, b!.png, a.png);
        if (is && share > 0) result.state = 'changed';
        if (share > 0) {
          result.share = share;
          writeFileSync(join(out, `${key}.before.png`), b!.png);
          writeFileSync(join(out, `${key}.diff.png`), diff);
        }
      }
      results.push(result);
    }
  }
} finally {
  await browser.close();
  for (const s of servers) s.stop();
  for (const port of [8801, 8802]) rmSync(join(out, `.state-${port}`), { recursive: true, force: true });
}

writeFileSync(join(out, 'report.html'), report(results));
const notable = results.filter((r) => (before && r.state !== 'same') || r.problems.length);
const lines = [
  `### Screenshots`,
  '',
  headline(results),
  ...(notable.length ? ['', '| Page | Result |', '| --- | --- |', ...notable.map((r) => `| ${r.title} | ${[describe(r), ...r.problems].join('. ')} |`)] : []),
  '',
];
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\nDownload **screenshots** under Artifacts and open \`report.html\` to see them side by side.\n`);
if (results.some((r) => r.problems.length)) process.exitCode = 1;
