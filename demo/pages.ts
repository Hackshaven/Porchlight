// The demo's own pages and the bar at the top of every page. Everything else a visitor
// sees is the real app.

import type { Pack } from '../src/types.ts';
import { escapeHtml as e } from '../src/markdown.ts';
import { layout, SOURCE_URL } from '../src/render.ts';
import { stampText } from '../src/pages-requests.ts';
import { VISITS_STYLE, visitsBody, type VisitsView } from '../src/pages-visits.ts';

/** The demo's own visits, counted for real. */
export const VISITS_PATH = '/demo/visits';

/** What the About page says first (docs/demo.md). */
export const AS_IS = 'The demo comes as it is, with no warranty. Its AI helper can be wrong, and nothing here is advice about a real association. Please don\'t type anything real about yourself or anyone else.';

const main = (inner: string) => `<main id="content"><div class="wrap">${inner}</div></main>`;

const STYLE = `<style>
.demobar{background:#22221f;color:#f7f5ef;font-size:15px}
.demobar .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:0 20px;padding-top:6px;padding-bottom:6px}
.demobar p{margin:6px 0;flex:1 1 420px}
.demobar nav{display:flex;flex-wrap:wrap;gap:0 18px}
.demobar a{color:#fff;display:inline-flex;align-items:center;min-height:44px}
.demobar .side{background:#f6e7c9;color:#22221f}
.demobar .side a{color:#22221f;font-weight:700}
.demobar .side .btn{min-height:44px}
.demobar form{margin:4px 0}
.pkg td:first-child,.pkg th[scope=row]{white-space:nowrap}
.pkg td a,.pkg th a{display:flex;align-items:center;min-height:44px}
@media (max-width:820px){.demobar{font-size:14px}.demobar p{margin:4px 0;line-height:1.4}.demobar .wrap{padding-top:4px;padding-bottom:0}.demobar .side .wrap{padding-bottom:4px}}
@media (max-width:820px){.pkg td:first-child,.pkg th[scope=row]{white-space:normal}.pkg table{min-width:680px}}
</style>`;

/** Puts the demo bar at the top of a page. `side` is safe HTML about this page, if there is something to say. */
export function withDemoBar(html: string, pack: Pack, side = ''): string {
  const bar = `<aside class="demobar" aria-label="About this demo"><div class="wrap"><p><strong>Demo.</strong> ${e(pack.community.shortName)} is made up. Try anything: only you see your changes, and they're erased after a day.</p>
<nav aria-label="Demo"><a href="/desk">Staff desk</a><a href="/me">Owner's page</a><a href="/demo/inbox">Emails</a><a href="/demo">About</a></nav></div>${side ? `<div class="side"><div class="wrap">${side}</div></div>` : ''}</aside>`;
  return html.replace('</head>', `${STYLE}</head>`).replace('<header class="site">', `${bar}<header class="site">`);
}

export const SIDES = {
  request: '<p>Please use made-up details. No email is really sent.</p>',
  forms: '<p>Please use made-up details. No email is really sent.</p><a href="/desk/forms">See what staff see</a>',
  deskForms: '<p>This is what staff see. Start a form from a template, then answer it yourself.</p><a href="/forms">See what residents see</a>',
  faq: '<p>This is what residents see. Staff write and edit these answers.</p><a href="/desk/answers">Edit them as staff</a>',
  deskAnswers: '<p>This is what staff see. Change an answer and publish it, then look at the site.</p><a href="/faq">See what residents see</a>',
  calendar: '<p>This is what residents see. Staff choose which dates go here.</p><a href="/desk/news">Change them as staff</a>',
  privacy: '<p>What Maple Commons decided here is made up. The site wrote the rest from what it has turned on. What you type in this demo is erased after a day.</p>',
  emergency: '<p>The county, its post and the phone numbers are made up. A real community puts its own in one file, and a county post goes up by itself.</p><a href="/desk/news">See what staff can do with it</a>',
  deskNews: '<p>This is what staff see. Publish an announcement or add a date, then look at the home page.</p><a href="/">See what residents see</a>',
  visits: '<p>These visits are made up, apart from today\'s. The demo counts its own visitors the same way.</p><a href="/demo/visits">See the real ones</a>',
  neighbors: '<p>Only residents who have signed in see this. The neighbors are made up, and nobody gets your messages.</p><a href="/desk/neighbors">See what the person checking reports sees</a>',
  deskNeighbors: '<p>This is what the person checking reports sees. Take something down or put it back, then look at the cards.</p><a href="/neighbors">See what residents see</a>',
  desk: '<p>This is what staff see. On a real site, only people the board lets in can open it.</p>',
  deskHome: '<p>This is what staff see. On a real site, only people the board lets in can open it.</p><a href="/demo/desk?as=manager">See it as the management company</a><a href="/demo/desk?as=requests">See it with requests only</a>',
  accounts: '<p>This is what an administrator sees. Change a role, then see the desk as that role. Or open it as someone who has one.</p><a href="/demo/desk?as=manager">As the management company</a><a href="/demo/desk?as=review">As the review committee</a><a href="/demo/desk?as=look">As someone who can only look</a>',
  seat: {
    requests: '<p>This is the desk for someone the board lets into requests and nothing else, such as a manager.</p><a href="/desk/help">See their help and tour</a><a href="/demo/desk">Open the whole desk</a>',
    manager: '<p>This is the desk for Jamie Cole at the management company, who has the Community manager role.</p><a href="/desk/help">See their help and tour</a><a href="/demo/desk">Open the whole desk</a>',
    review: '<p>This is the desk for Ellis Grant, who has the Review committee role.</p><a href="/desk/help">See their help and tour</a><a href="/demo/desk">Open the whole desk</a>',
    look: '<p>This is the desk for Lee Novak, who has the Look only role.</p><a href="/desk/help">See their help and tour</a><a href="/demo/desk">Open the whole desk</a>',
  },
  deskRequest: (link: string, boardOnly: boolean) => `<p>${boardOnly ? "This is what the board sees. The manager's sign-in can't open it." : 'This is what the board and the manager see.'} Post a reply or change the status, then look at the other side.</p><a href="${e(link)}">See what the resident sees</a>`,
  tracking: (id: string) => `<p>This is the private page a resident gets for a request.</p><a href="/desk/r/${e(id)}">Open it on the staff desk</a>`,
  me: '<p>This is what an owner sees after signing in.</p>',
  agents: '<p>The address and the lists here are made up, so no AI can connect to the demo, and "Add to Claude" leads nowhere.</p>',
  agentReads: '<p>These lines are made up. On a real site, each is something that a board member\'s own AI asked for.</p>',
  signin: '<p>On a real site this emails a code. Here you can sign in as a made-up owner, or type any address and read the code on the Emails page.</p><form method="post" action="/demo/signin"><button class="btn" type="submit">Sign in as Jordan Lee</button></form>',
  code: (code: string) => `<p>No email is really sent. The code in this one is <strong>${e(code)}</strong>.</p><a href="/demo/inbox">Read the email</a>`,
} as const;

export interface OutboxRow {
  at: string;
  to_email: string;
  subject: string;
  body: string;
}

export function inboxPage(pack: Pack, rows: OutboxRow[]): string {
  const list = rows.length
    ? `<ol class="events">${rows
        .map((r) => `<li><p class="meta">${e(stampText(pack, r.at))} · To ${e(r.to_email)}</p><h2 style="font-size:20px">${e(r.subject)}</h2><div class="pre">${e(r.body)}</div></li>`)
        .join('')}</ol>`
    : '<p>Nothing yet. <a href="/request">Send a request</a>, or post a reply from the <a href="/desk">staff desk</a>, and the emails show up here.</p>';
  return layout(pack, 'Emails', '/demo/inbox', main(list), {
    title: 'Emails',
    intro: 'The emails a real site would have sent, newest first. The demo keeps them here and sends nothing.',
  });
}

/** How many people really use the demo. Everyone is a visitor here, whichever side they look at. */
export function visitorsPage(pack: Pack, view: VisitsView): string {
  return layout(pack, 'Visits to this demo', VISITS_PATH, main(`<div class="visits">${visitsBody(pack, view)}</div>`), {
    title: 'Visits to this demo',
    intro: 'How many people try the demo, what they open and how long they stay. These numbers are real, and nobody is named.',
  }, VISITS_STYLE);
}

interface PackageFile {
  /** Matches the start of a path in the pack folder. */
  match: RegExp;
  name: string;
  required?: boolean;
  /** What it does on the site. */
  does: string;
  /** What a real community gathers to write it. */
  gather: string;
  /** Where to see it, as [label, path]. */
  see: Array<[string, string]>;
}

/** What each file in a community pack does. docs/pack-format.md has every field. */
export const PACKAGE: PackageFile[] = [
  { match: /^community\.json$/, name: 'community.json', required: true, does: 'The name, home types, contacts, emergency line, deadlines, disclaimer and home page links. It also turns on the residents\' calendar, the neighbor cards, the page about privacy and the count of visits.', gather: 'Legal name, the manager\'s contact details, the after-hours number and the days the board has to decide an application.', see: [['Home', '/'], ['Calendar', '/calendar'], ['Your privacy', '/privacy'], ['Deadlines on the desk', '/desk/requests'], ['Visits', '/desk/visits']] },
  { match: /^theme\.json$/, name: 'theme.json', required: true, does: 'Colors, fonts and where the artwork goes.', gather: 'A brand sheet, or a handful of colors that read well together.', see: [['Any page', '/']] },
  { match: /^logo\.svg$/, name: 'logo.svg', does: 'The mark beside the name at the top of every page.', gather: 'A simple logo that still reads at the size of a fingertip.', see: [['Home', '/']] },
  { match: /^maintenance\.json$/, name: 'maintenance.json', does: 'Who looks after each part of a home, whether a change needs approval, and where that rule is written.', gather: 'The maintenance chart in the governing documents, with a section number for every rule and a column for each kind of home.', see: [['Who fixes this?', '/explorer'], ['An owner\'s page', '/me']] },
  { match: /^art\//, name: 'art/', does: 'Pictures: the full logo, the banners, layers that let the home banner show the weather, the AI helper, buildings with numbered spots and the pictures in the story.', gather: 'Photos or drawings of each kind of building, old photos and artwork that the association may publish.', see: [['Home', '/'], ['Who fixes this?', '/explorer'], ['Our story', '/p/our-story']] },
  { match: /^fonts\//, name: 'fonts/', does: 'The lettering. The site sends it from its own address, so nobody else hears who visits.', gather: 'One or two open fonts, with their licenses. A script brings them over from Google Fonts.', see: [['Any page', '/']] },
  { match: /^paint\.json$/, name: 'paint.json', does: 'The approved colors, and which buildings use which scheme.', gather: 'The paint code sheet, with the addresses each scheme covers.', see: [['Paint colors', '/paint'], ['An owner\'s page', '/me']] },
  { match: /^faq\.md$/, name: 'faq.md', does: 'The first questions and answers, with their topics, tags, search words and sources. After staff bring them in, they edit them on the desk.', gather: 'The questions the manager answers every week, checked against the documents.', see: [['Questions', '/faq'], ['Editing them', '/desk/answers']] },
  { match: /^library(\.json$|\/)/, name: 'library.json, library/', does: 'The searchable documents. The AI helper answers only from these and the published answers.', gather: 'The text of the public documents: declaration, bylaws, rules, design guidelines and policies. Never owner records.', see: [['Documents', '/library'], ['Ask', '/ask']] },
  { match: /^skill\//, name: 'skill/', does: 'Notes only this community needs, for the AI helper people add to Claude, ChatGPT or Gemini. The rest of what the helper knows comes from the other files here and the published answers.', gather: 'What a new neighbor wouldn\'t guess: a second association, a fee at closing, or a form that has to go in on paper.', see: [['Add the helper to your AI app', '/ask#add']] },
  { match: /^map\//, name: 'map/', does: 'The 3D map: homes, ground, trees, fences and walks, plus layers that only residents or only the board can see.', gather: 'Public laser scans and aerial photos, the county\'s building outlines, and the association\'s own records of fences, trees and snow routes. Most of the work is here, so leave it for last.', see: [['Map', '/map'], ['The board\'s map', '/desk/map']] },
  { match: /^board\.json$/, name: 'board.json', does: 'Turns on the board room on the staff desk: the columns of the board\'s project tracker and compliance calendar, which statuses mean paused or finished, when the manager\'s monthly reports are due, what owners have to get each year beyond the state\'s list, and a prototype note asking for feedback.', gather: 'The headings of the spreadsheets the board already keeps. The projects, dates, decisions and reports themselves go in the records database, not in the package.', see: [['What needs the board', '/desk'], ['Next meeting', '/desk/board/meeting/next'], ['Reports', '/desk/board/reports'], ['Money', '/desk/board/money'], ['Records', '/desk/board/records']] },
  { match: /^weather\.json$/, name: 'weather.json', does: 'Where the community is, and the depths in its snow agreements. Public weather records do the rest: snow and hail days on the board calendar, a climate page for planning, and weather alerts and the weather now on the home page.', gather: 'The latitude and longitude of the middle of the community, the nearest airport with a weather station, and the shovel and plow depths from the snow agreement.', see: [['Climate', '/desk/board/climate'], ['Board calendar', '/desk/board/calendar']] },
  { match: /^safety\.json$/, name: 'safety.json', does: 'The county\'s emergency posts on the home page, the community\'s own line under a weather alert, and a page that says who to call and how to get alerts.', gather: 'The address of the county emergency office\'s news feed, the numbers for police, gas and power, and the pages where people sign up for alerts.', see: [['Emergencies', '/emergency'], ['Home', '/'], ['News and dates on the desk', '/desk/news']] },
  { match: /^property\.json$/, name: 'property.json', does: 'Each home\'s account number with the county. It puts links to the county\'s record on the board\'s map, and once a month the board room looks up which homes were sold.', gather: 'The county\'s account number for each home, the address of its page about one home, and the fee an owner pays at a sale, if there is one.', see: [['Recorded sales', '/desk/board/money/sales'], ['The board\'s map, as a list', '/desk/map/list']] },
  { match: /^forms\.json$/, name: 'forms.json', does: 'Forms people fill in online: requests that get a number and a private link, and templates staff start again for each event or question.', gather: 'The paper forms the association uses now, with outdated names and deadlines fixed, and a list of what staff keep asking people for.', see: [['Forms', '/forms'], ['An exterior change request', '/forms/exterior-change'], ['A repair request', '/forms/repair'], ['Forms on the desk', '/desk/forms']] },
  { match: /^reviews\.json$/, name: 'reviews.json', does: 'Turns on the review screen for architectural requests: what makes an application complete, the rules to check for each kind of change, and what every decision letter says.', gather: 'The design guidelines, as one short line for each rule with its section, and who decides and how.', see: [['The review screen', '/desk/reviews'], ['One review', '/desk/reviews/A-0001']] },
  { match: /^timeline\.json$/, name: 'timeline.json', does: 'Dates in the neighborhood\'s history.', gather: 'A few dates, with a source where there is one.', see: [['Home', '/'], ['Our story', '/p/our-story']] },
  { match: /^pages\//, name: 'pages/', does: 'Any extra pages, written in Markdown, with pictures if you have them.', gather: 'Whatever the neighborhood wants to say about itself.', see: [['Our story', '/p/our-story']] },
];

const files = (path: string) => `${SOURCE_URL}/tree/main/packs/demo/${path}`;

export function aboutPage(pack: Pack, packFiles: string[]): string {
  const name = e(pack.community.shortName);
  const helper = pack.community.assistant?.name;
  const rows = PACKAGE.filter((p) => packFiles.some((f) => p.match.test(f)))
    .map((p) => {
      const own = packFiles.filter((f) => p.match.test(f));
      const links = own.map((f) => `<a href="${e(files(f))}">${e(f)}</a>`).join('');
      return `<tr><th scope="row">${links}${p.required ? '<span class="badge">Required</span>' : ''}</th><td>${e(p.does)}</td><td>${e(p.gather)}</td><td>${p.see.map(([label, href]) => `<a href="${e(href)}">${e(label)}</a>`).join('')}</td></tr>`;
    })
    .join('');
  const others = packFiles.filter((f) => !PACKAGE.some((p) => p.match.test(f)));
  const more = others.length ? `<p>Also in the package: ${others.map((f) => `<a href="${e(files(f))}">${e(f)}</a>`).join(', ')}.</p>` : '';
  const body = main(`<p style="max-width:780px">${AS_IS}</p>
<section aria-labelledby="h-try"><h2 id="h-try">Things to try</h2>
<ul>
<li>Take the tour each person gets: <a href="/">a visitor's</a> on the home page, <a href="/me">an owner's</a> once you sign in as Jordan Lee, and <a href="/desk">the board's</a> on the staff desk. <a href="/demo/desk?as=manager">The management company's</a> is shorter, because it shows only what their role opens. To see one again, open <a href="/help">Help</a>.</li>
<li><a href="/request?kind=maintenance&amp;part=gutters&amp;title=Loose%20gutter&amp;where=8%20Orchard%20Lane&amp;body=The%20gutter%20over%20the%20garage%20is%20hanging%20loose.">Send a request</a>, then answer it from the <a href="/desk/requests">staff desk</a>. The bar at the top takes you from one side to the other.</li>
${pack.map?.manifest.flat ? '<li>Open <a href="/forms/repair">the repair form</a> or <a href="/request?kind=concern">the request form</a> and mark the spot on the photo. After you send it, the pin is on <a href="/desk/map">the board\'s map</a>.</li>' : ''}
<li>Open <a href="${pack.reviews ? '/desk/reviews/A-0002' : '/desk/r/A-0002'}">a solar panel application</a> and mark it complete. That starts the board's ${pack.community.clocks.architecturalDecisionDays ?? 45}-day clock.</li>
${pack.reviews ? '<li>Work through <a href="/desk/reviews/A-0001">a fence request</a>: read the rules and what was decided before, record the decision, then send the letter and see <a href="/r/sample-link-for-request-A-0001">what the owner sees</a>.</li>' : ''}
${pack.community.calendar ? '<li>Write <a href="/desk/news/new">an announcement</a>, publish it, and see it on <a href="/">the home page</a>. Then put the next board meetings on <a href="/calendar">the residents\' calendar</a> from <a href="/desk/news">News and dates</a>.</li>' : ''}
${pack.community.neighbors ? '<li>Sign in as Jordan Lee and <a href="/neighbors/card">make a neighbor card</a>, answer someone in <a href="/neighbors/hands">Lend a hand</a>, or report a card. Then <a href="/desk/neighbors">decide about it</a> as the person who checks reports.</li>' : ''}
${pack.forms ? '<li>Fill in <a href="/forms/exterior-change">an exterior change request</a>: pick a fence or solar panels and the form asks about them. Then <a href="/desk/forms">start an RSVP or a straw poll</a> from a template and watch the totals.</li>' : ''}
<li>Someone sent <a href="/desk/r/Q-0002">a repair as a question</a>. See how the AI would sort it and the reply it drafted, then fix the draft and post it yourself.</li>
<li>See <a href="/me">an owner's page</a> as Jordan Lee, with their paint colors and requests.</li>
<li>Open <a href="/demo/desk?as=requests">the desk with requests only</a>, for a manager who shouldn't read the board's own work.</li>
<li>Send <a href="/request?kind=concern&amp;to=board">a concern only the board sees</a>. It shows on the whole desk, and not on <a href="/demo/desk?as=requests">the manager's</a>.</li>
<li>Open <a href="/demo/desk?as=manager">the desk as the management company</a>, who answer the board's questions and add the monthly reports and the meeting packets. The board's draft questions and contracts stay closed to them.</li>
${pack.community.visits ? '<li>See <a href="/desk/visits">how many people use the site</a>, what they open, and which days the board and the manager came in. The visits there are made up. <a href="/demo/visits">The demo\'s own</a> are real.</li>' : ''}
<li>Choose <a href="/desk/accounts">who gets in and what they can do</a>. Change the Review committee role, then <a href="/demo/desk?as=review">open the desk as one of them</a>.</li>
<li><a href="/desk/people">Link a new owner to their home</a>, the way a manager would after checking the owner list.</li>
${pack.faq ? '<li>Search <a href="/faq?q=fense">the questions and answers</a>, misspelled on purpose. Then <a href="/desk/answers">edit one as staff</a>, publish it and see it change. The <a href="/desk/answers/suggested">suggested questions</a> on the home page are theirs to choose too.</li>' : ''}
${pack.theme.art?.homeBanner?.weather ? '<li>Watch the home page follow the weather, the hour and the day of the year: <a href="/?weather=snow">snow</a>, <a href="/?weather=rain">rain</a>, <a href="/?weather=storm">a thunderstorm</a>, <a href="/?weather=clear&amp;time=dusk">a clear dusk</a>, <a href="/?time=night&amp;day=12-24">a December night</a> or <a href="/?time=night&amp;day=07-04">the Fourth of July</a>.</li>' : ''}
${helper ? `<li>Ask ${e(helper)} <a href="/">on the home page</a> how tall a fence can be, in any language. The closest rules show up right away, and the answer comes in above them. A word or two, such as “gutters”, is a search with no AI.</li>` : ''}
${pack.pages['our-story'] ? '<li>Read <a href="/p/our-story">how the neighborhood got its name</a>, then find its one red tree on <a href="/map">the 3D map</a>.</li>' : ''}
<li>Turn <a href="/map">the 3D map</a> around, then open <a href="/desk/map">the board's version</a>, which adds a tree bid and the condition of each fence.</li>
${pack.board ? '<li>See <a href="/desk">what needs the board today</a>, then try the board room: get ready for <a href="/desk/board/meeting/next">the next meeting</a>, record a decision, and leave feedback.</li>' : ''}
${pack.board ? '<li>See <a href="/desk/board/contracts">which vendor contracts end when</a>, how much notice each one takes, and what nobody has found yet.</li>' : ''}
${pack.board?.reports ? '<li>See what <a href="/desk/board/reports">the manager\'s monthly reports</a> say together: a month that never came, <a href="/desk/board/reports/money">the money month by month</a> and questions to ask. Then check <a href="/desk/board/packets/2">the AI\'s one-page draft</a> of the next meeting\'s packet. One line in it is wrong on purpose.</li>' : ''}
${pack.board?.reports ? '<li>Follow <a href="/desk/board/money">the money</a>: each budget line against what was spent, <a href="/desk/board/money/reserves/1">when the roofs would empty the reserves</a> and what more a year would do, and <a href="/desk/board/money/insurance">what the insurance leaves out</a>.</li>' : ''}
${pack.property?.sales ? '<li>Look at <a href="/desk/board/money/sales">the homes that were sold</a>, by the made-up county\'s record, and find the fee that never reached its account.</li>' : ''}
${pack.board?.records ? '<li>See <a href="/desk/board/records">what every owner has to get this year</a> and what is still missing. Then write down an answer in <a href="/desk/board/records/requests">the log of records requests</a>.</li>' : ''}
${pack.board ? '<li>Open <a href="/desk/board/inbox">your inbox</a>, where forwarded email and recordings wait until you file them, and watch an owner\'s name come out. Then check <a href="/desk/board/minutes/1">the AI\'s draft minutes</a> against <a href="/desk/board/filed/1">the recording</a>. One amount is wrong on purpose.</li>' : ''}
${pack.weather ? '<li>See how many <a href="/desk/board/climate">snow days a usual winter brings</a>, and what a different shovel depth would change. Then open a snow day on <a href="/desk/board/calendar?month=2026-03">the board calendar</a> and write down what was billed for it. The weather is made up too.</li>' : ''}
<li>Read <a href="/demo/inbox">the emails</a> all of that would have sent.</li>
</ul></section>
<section aria-labelledby="h-pkg" style="margin-top:40px"><h2 id="h-pkg">What's in the package</h2>
<p style="max-width:780px">The app is the same for every neighborhood. Everything about ${name} comes from a folder of small files, called a community pack. A real association keeps its pack in a private place and changes the site by changing these files. Only two are required, so a site can start small.</p>
<div class="table-wrap pkg"><table><thead><tr><th scope="col">File</th><th scope="col">What it does</th><th scope="col">What to gather for a real one</th><th scope="col">See it</th></tr></thead><tbody>${rows}</tbody></table></div>
${more}
<p>Every field is explained in <a href="${SOURCE_URL}/blob/main/docs/pack-format.md">the pack format guide</a>. State deadlines, such as Colorado's 10 business days for a records request, come from <a href="${SOURCE_URL}/tree/main/packs/law">shared law packs</a>.</p></section>
<section aria-labelledby="h-not" style="margin-top:40px"><h2 id="h-not">What never goes in the package</h2>
<p style="max-width:780px">Owner names, balances, requests, votes and anything else about a person. Those live in the site's own private database. The people and requests in this demo are invented.</p></section>`);
  return layout(pack, 'About the demo', '/demo', body, {
    title: 'About the demo',
    intro: `${name} is a made-up neighborhood for trying Porchlight, open-source software for neighborhood associations.`,
  });
}
