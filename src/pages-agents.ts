// The staff pages about people's own AI agents: what they can read, how to connect one, and what
// they have read (docs/agents.md).

import type { AgentRead, AgentVisit, ReadsFilter, ReadsFound } from './agents.ts';
import type { Pack } from './types.ts';
import { AGENT_PARTS, partsOf, type AgentPart, type OpenPart } from './agent-parts.ts';
import { READS_A_PAGE, READS_KEPT_DAYS, toolTitle } from './agents.ts';
import { dayOf, daysBetween, showDate } from './clocks.ts';
import { escapeHtml as e } from './markdown.ts';
import { AGENTS, shell, type BoardContext } from './pages-board.ts';
import { copyable } from './render.ts';
import { stampText } from './pages-requests.ts';
import { SOURCE_URL } from './render.ts';
import { timeZoneOf } from './requests.ts';

const STYLE = '#connect{margin-bottom:32px}.agents-steps>li+li{margin-top:14px}.agents-steps p{margin:0 0 8px}.agents-steps .btn{margin-top:4px}.agents-help li+li{margin-top:10px}#connect details h3{margin:20px 0 8px}.agents-cols li+li{margin-top:6px}.agents-ask li+li{margin-top:6px}.agents-parts{list-style:none;margin:0 0 16px;padding:0}.agents-parts li{border-top:1px solid var(--line);padding:14px 0;display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}.agents-parts h3{margin:0}.agents-parts p{margin:4px 0 0}.agents-parts li>div{flex:1 1 300px;max-width:640px}.agents-copy{max-width:640px;margin:16px 0}.agents-copy label{display:block;font-weight:700;margin-bottom:6px}';
const READS_STYLE = '.reads{max-width:720px}.reads h3{margin:28px 0 4px}.reads .whose{margin:12px 0 4px;overflow-wrap:anywhere}.reads ul{list-style:none;margin:0 0 16px;padding:0}.reads li{display:grid;grid-template-columns:76px minmax(0,1fr);gap:12px;align-items:baseline;padding:8px 0;border-top:1px solid var(--line);overflow-wrap:anywhere}.reads .meta{margin:0}.reads li .meta{white-space:nowrap}.reads-find{max-width:720px;margin:16px 0}.reads-find label{display:block;font-weight:700;margin-bottom:6px}.reads-find .line{display:flex;gap:8px}.reads-find input{flex:1;min-width:0;min-height:48px;padding:10px 12px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:17px/1.4 var(--body)}.reads-find details{margin-top:8px}.reads-find .menus{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px 16px;margin:8px 0 16px}.reads-pages{display:flex;flex-wrap:wrap;gap:12px;margin:24px 0}';

/** Everything agents have read, on a page of its own. */
export const AGENT_READS = `${AGENTS}/reads`;

/** The part of the page about connecting. Other pages link to it, so the steps are in one place. */
export const CONNECT = `${AGENTS}#connect`;

// Claude's own help pages (checked Dec 26, 2026):
// claude.com/docs/connectors/building/directory-vs-custom#share-an-install-link and
// claude.com/docs/connectors/custom/remote-mcp.
const CLAUDE_CONNECTORS = 'https://claude.ai/customize/connectors';
// learn.chatgpt.com/docs/extend/mcp (the app) and developers.openai.com/api/docs/guides/developer-mode
// (the website), checked Dec 26, 2026. ChatGPT has no link that fills its form in.
const CHATGPT_PLUGINS = 'https://chatgpt.com/plugins';
/** Opens Claude's own form with the name and address filled in. Nothing is added until the person presses its button. */
const addToClaude = (name: string, address: string) => `${CLAUDE_CONNECTORS}?modal=add-custom-connector&connectorName=${encodeURIComponent(name)}&connectorUrl=${encodeURIComponent(address)}`;
const outside = (href: string, words: string, look = '') => `<a${look ? ` class="${look}"` : ''} href="${e(href)}" target="_blank" rel="noopener">${words}<span class="sr"> (opens in a new tab)</span></a>`;

/** After this many days without a visit, an agent's sign-in may have run out. */
const QUIET_DAYS = 14;

/** How many of the latest lines are on the page about agents. The rest have a page of their own. */
export const LATEST_READS = 5;

/** Lines of the list by day, and in each day by whose agent it was and in which app, so neither is said on every line. */
function readsByDay(pack: Pack, reads: AgentRead[]): string {
  const time = new Intl.DateTimeFormat('en-US', { timeZone: timeZoneOf(pack), hour: 'numeric', minute: '2-digit' });
  const days = new Map<string, Map<string, AgentRead[]>>();
  for (const r of reads) {
    const visits = days.get(r.day) || new Map<string, AgentRead[]>();
    const key = JSON.stringify([r.who, r.client]);
    days.set(r.day, visits.set(key, [...(visits.get(key) || []), r]));
  }
  const line = (r: AgentRead) => `<li><span class="meta">${e(time.format(new Date(r.last_at)))}</span><span>${e(toolTitle(r.tool))}${r.about ? `: ${e(r.about)}` : ''}${r.times > 1 ? ` <span class="meta">${r.times} times</span>` : ''}</span></li>`;
  // Each list is named for its day, whose agent and the app, for someone who hears the page.
  const group = (lines: AgentRead[], day: number, n: number) => `<p class="whose" id="reads-${day}-${n}"><strong>${e(lines[0].who)}</strong> <span class="meta">${lines[0].client ? `in ${e(lines[0].client)}` : "in an app that didn't say its name"}</span></p><ul role="list" aria-labelledby="reads-${day} reads-${day}-${n}">${lines.map(line).join('')}</ul>`;
  return `<div class="reads">${[...days].map(([on, visits], day) => `<h3 id="reads-${day}">${e(showDate(on))}</h3>${[...visits.values()].map((lines, n) => group(lines, day, n)).join('')}`).join('')}</div>`;
}

/** Stands in for an app that gave no name, here and in the menu. No app's name can have a bracket in it (`clientName` in mcp.ts). */
const NO_NAME = '(none)';
const appLabel = (app: string) => (app === NO_NAME ? '(not given)' : app);
/** Far past the last page there could be. */
const LAST_PAGE = 1_000_000;
/** The choices for how far back to look, by days. */
const BACK: Array<[days: number, label: string]> = [[1, 'Today'], [7, 'The last 7 days'], [30, 'The last 30 days']];

/** What the list's own address asks for. */
export function readsAsked(query: URLSearchParams): ReadsFilter {
  const text = (key: string) => (query.get(key) || '').trim().slice(0, 200);
  // Taken as it is: a name cut to fit can end in a space.
  const app = (query.get('app') || '').slice(0, 200);
  return {
    q: text('q').slice(0, 100),
    who: text('who'),
    app: app === NO_NAME ? '' : app || undefined,
    tool: text('tool'),
    days: BACK.find(([days]) => String(days) === query.get('days'))?.[0],
    page: Math.min(LAST_PAGE, Math.trunc(Number(query.get('page'))) || 1),
  };
}

/** The address of a page of the list, with the same things asked for. */
function readsHref(f: ReadsFilter, page: number): string {
  const query = new URLSearchParams();
  for (const [key, value] of [['q', f.q], ['who', f.who], ['app', f.app === '' ? NO_NAME : f.app], ['tool', f.tool], ['days', f.days], ['page', page > 1 ? page : '']] as const) if (value) query.set(key, String(value));
  const asked = String(query);
  return `${AGENT_READS}${asked && `?${asked}`}`;
}

export interface ReadsView {
  asked: ReadsFilter;
  found: ReadsFound;
  choices: { people: string[]; apps: string[]; tools: string[] };
}

/** Everything agents have read, to search and narrow down. */
export function agentReadsPage(pack: Pack, ctx: BoardContext, { asked: f, found, choices }: ReadsView): string {
  // Something asked for that has since dropped off the list stays in its menu, so the page says what it's showing.
  const menu = (id: string, label: string, any: string, options: Array<[value: string, label: string]>, chosen = '') => {
    const all = chosen && !options.some(([value]) => value === chosen) ? [...options, [chosen, appLabel(chosen)] as [string, string]] : options;
    return `<div><label for="${id}">${label}</label><select id="${id}" name="${id}"><option value="">${any}</option>${all.map(([value, text]) => `<option value="${e(value)}"${value === chosen ? ' selected' : ''}>${e(text)}</option>`).join('')}</select></div>`;
  };
  const narrowed = Boolean(f.who || f.app !== undefined || f.tool || f.days);
  const tools = choices.tools.map((name): [string, string] => [name, toolTitle(name)]).sort((a, b) => a[1].localeCompare(b[1]));
  const finder = `<form class="reads-find" method="get" action="${AGENT_READS}" role="search"><label for="q">Search</label><div class="line"><input id="q" name="q" type="search" maxlength="100" autocomplete="off" placeholder="A project's ID or an app" value="${e(f.q || '')}"><button class="btn" type="submit">Search</button></div>
<details${narrowed ? ' open' : ''}><summary>Filter by person, app or day</summary><div class="menus">
${menu('who', 'Whose agent', 'Everyone', choices.people.map((p): [string, string] => [p, p]), f.who)}
${menu('app', 'App', 'Every app', choices.apps.map((a): [string, string] => [a || NO_NAME, appLabel(a || NO_NAME)]), f.app === '' ? NO_NAME : f.app)}
${menu('tool', 'What it asked for', 'Everything', tools, f.tool)}
${menu('days', 'When', `All ${READS_KEPT_DAYS} days`, BACK.map(([days, label]) => [String(days), label]), f.days ? String(f.days) : '')}
</div><button class="btn outline" type="submit">Show</button></details></form>`;
  const { reads, total, page, pages } = found;
  const from = (page - 1) * READS_A_PAGE + 1;
  const asking = narrowed || Boolean(f.q);
  const everything = asking ? ` <a href="${AGENT_READS}">Show everything</a>` : '';
  const count = !total ? (asking ? `Nothing matches.${everything}` : 'No agent has read anything yet.')
    : `${pages > 1 ? `${from} to ${from + reads.length - 1} of ${total}` : total} ${total === 1 ? 'line' : 'lines'}, latest first.${everything}`;
  const turn = pages > 1 ? `<nav class="reads-pages" aria-label="Pages of the list">${page > 1 ? `<a class="btn outline" href="${e(readsHref(f, page - 1))}">Newer</a>` : ''}${page < pages ? `<a class="btn outline" href="${e(readsHref(f, page + 1))}">Older</a>` : ''}</nav>` : '';
  const inner = `<p class="label"><a href="${AGENTS}">AI agents</a></p><h1>What agents have read</h1>
<p>Everyone who opens the board room can see this list. It keeps ${READS_KEPT_DAYS} days. When an agent asks for the same thing again on the same day, the line counts it and shows the latest time.</p>
<p class="meta">The words an agent searched for aren't kept. The app's name is what the app says it is.</p>
${total || asking ? finder : ''}<h2 class="sr">The list</h2><p role="status">${count}</p>
${total ? readsByDay(pack, reads) : ''}${turn}`;
  return shell(pack, ctx, AGENTS, 'What agents have read', inner, READS_STYLE);
}

export interface PartsView {
  /** The parts an administrator has opened. */
  open: OpenPart[];
  /** Those the reader's own agent has: open, and in the reader's role. */
  yours: ReadonlySet<AgentPart>;
  /** Whether the reader may open and close them. */
  keeper: boolean;
  /** What the reader just did, or empty. */
  did: string;
}

/** What the reader's agent can read once it has a part, and what it can't until then. */
const PART_READS: Partial<Record<AgentPart, string>> = {
  reports: "The manager's reports, and the questions sent to the manager with their answers",
  money: 'The budget, reserves, insurance and bank accounts',
  contracts: 'Vendor contracts and what each one costs',
};

/** The parts agents don't have at first, each with its switch for an administrator. */
function partsSection(pack: Pack, v: PartsView): string {
  const rows = partsOf(pack).map((part) => {
    const { name, about } = AGENT_PARTS[part];
    const open = v.open.find((o) => o.part === part);
    const state = open ? `<span class="badge">On</span> <span class="meta">since ${e(stampText(pack, open.on_since))}, by ${e(open.on_by)}</span>${v.yours.has(part) ? '' : "<br><span class=\"meta\">Your own role doesn't open this, so your agent doesn't have it.</span>"}` : '<span class="badge">Off</span>';
    const button = v.keeper ? `<form method="post" action="${AGENTS}"><input type="hidden" name="part" value="${part}"><button class="btn${open ? ' outline' : ''}" type="submit" name="action" value="${open ? 'off' : 'on'}">${open ? 'Turn off' : 'Turn on'}<span class="sr">: ${e(name)}</span></button></form>` : '';
    return `<li><div><h3>${e(name)}</h3><p>${e(about)}</p><p>${state}</p></div>${button}</li>`;
  }).join('');
  return `<section aria-labelledby="h-parts"><h2 id="h-parts">More that agents can have</h2>${v.did ? `<p role="status" class="callout">${e(v.did)}</p>` : ''}
<p>Each of these starts off. ${v.keeper ? 'You can turn them on because you look after who gets in.' : 'An administrator turns them on.'} A part that's on reaches only the agents of people whose own role opens it, and it counts from an agent's next question.</p>
<p><strong>Think before you turn one on.</strong> What an agent reads goes to the company that runs it. ${pack.board?.reports ? "The app takes owners' names and addresses out of the manager's reports by rule, and a rule can miss one. " : ''}Turning a part off stops new reading. It can't take back what an agent has already read.</p>
<ul class="agents-parts">${rows}</ul></section>`;
}

/** Words to copy into another app, in a field so that the keyboard reaches them too. `what` is what the Copy button copies. */
const toCopy = (id: string, label: string, what: string, value: string) => `<div class="agents-copy"><label for="${id}">${label}</label>${copyable(`<input id="${id}" type="text" readonly value="${e(value)}">`, id, what)}</div>`;

/** Whether the reader's own agent has been here, and the steps to connect one. */
function connectSection(pack: Pack, ctx: BoardContext, address: string, visit: AgentVisit | undefined): string {
  // A service that checks the site signs in without an email, and has no agent of its own.
  const email = ctx.staff.includes('@') ? `<strong>${e(ctx.staff)}</strong>` : '';
  const zone = timeZoneOf(pack);
  const at = visit && new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(visit.last_at));
  const here = visit && `Your AI was last here ${e(at!)}${visit.client ? `, in an app that calls itself ${e(visit.client)}` : ''}.`;
  const quiet = visit && daysBetween(dayOf(zone, visit.last_at), ctx.today) >= QUIET_DAYS;
  const again = `In Claude, open ${outside(`${CLAUDE_CONNECTORS}/yours`, 'your connectors')}, choose this one and press <strong>Connect</strong>. In another app, find it in the settings and sign in there.`;
  const state = !email ? ''
    : !visit ? `<p><span class="badge waiting">Not connected yet</span> No AI has signed in here as ${email}.</p>`
    : quiet ? `<p><span class="badge waiting">Not seen lately</span> ${here} The sign-in runs out every so often, on purpose. If your AI can't open the board room, sign in again. ${again}</p>`
    : `<p><span class="badge">Connected</span> ${here} To stop, disconnect it in that app.</p>`;
  const steps = `<ol class="agents-steps">
<li><p><strong>Add it to Claude.</strong> Claude opens with the name and address filled in. Press <strong>Continue</strong> if you see it, then <strong>Add</strong>.</p>${outside(addToClaude(`${pack.community.shortName} board room`, address), 'Add to Claude', 'btn')}</li>
<li><strong>Sign in.</strong> In Claude, press <strong>Connect</strong> and sign in with ${email ? `${email}, the email you use here` : 'the email you use here'}.</li>
<li><strong>Check that it worked.</strong> Come back and <a href="${AGENTS}">load this page again</a>. It says "Connected" when your AI has signed in.</li>
<li><strong>Ask it something</strong> in a new chat, such as "What needs the board right now?"</li></ol>
<p>A computer is easiest for this. After that it works in Claude on your phone too.</p>
${toCopy('agents-address', "The board room's address, for an app that asks for it", 'the address', address)}
<details><summary>If something doesn't work</summary><ul class="agents-help">
<li><strong>Claude asked you to sign in to Claude first.</strong> Do that, then come back here and press the button again.</li>
<li><strong>Nothing was filled in.</strong> In Claude, open ${outside(CLAUDE_CONNECTORS, 'Connectors')}, choose Add, then "Add custom connector". Paste the address from the box above.</li>
<li><strong>Claude won't let you add one.</strong> The free plan takes one that you add yourself. An account from work may leave it to whoever runs that account, so use your own.</li>
<li><strong>You can't sign in, or it says you don't have access.</strong> The people who may connect an AI are on a list of their own. Ask whoever looks after accounts here to add your email.</li>
<li><strong>It worked before and stopped.</strong> The sign-in runs out every so often, on purpose. ${again}</li></ul></details>
<details><summary>Use ChatGPT</summary>
<p>This takes ChatGPT Plus or a bigger plan, and a computer to set it up. Both ways ask for the address in the box above.</p>
<h3>In the ChatGPT app on your computer</h3><ol class="agents-steps">
<li>Open <strong>Settings</strong>, then <strong>MCP servers</strong>, then <strong>Add server</strong>. In some versions it's under <strong>Plugins</strong>, on the <strong>MCPs</strong> tab.</li>
<li>Name it "Board room", choose <strong>Streamable HTTP</strong>, and paste the address. Then save, and restart the app if it asks.</li>
<li>Press <strong>Authenticate</strong> and sign in with the email you use here.</li></ol>
<h3>On ChatGPT's website</h3>
<p>Not every plan has this. If you don't see the choice in step 1, use the app on your computer.</p><ol class="agents-steps">
<li>Open ${outside(CHATGPT_PLUGINS, 'Plugins')}, press the plus button and choose <strong>Add custom MCP server</strong>.</li>
<li>Name it "Board room", paste the address and choose <strong>OAuth</strong>. Accept the warning, then press <strong>Create as a plugin</strong>.</li>
<li>Sign in with the email you use here. In a new chat, type @ and pick it. After that it works in ChatGPT on your phone too.</li></ol></details>
<details><summary>Use Claude Code or another app</summary><ul class="agents-help">
<li><strong>Claude Code:</strong> run the command below, then type <code>/mcp</code> and sign in. ${toCopy('agents-command', 'Command for Claude Code', 'the command', `claude mcp add --transport http board-room ${address}`)}</li>
<li><strong>Another app:</strong> it has to take remote MCP servers that ask for a sign-in, and this site has to allow it first. Ask whoever looks after the site, and give the app the address in the box above.</li></ul></details>`;
  return `<section class="card" id="connect" aria-labelledby="h-connect"><h2 id="h-connect">Connect your AI</h2>
${state}
${visit ? `<details><summary>Connect again, or connect another app</summary>${steps}</details>`
    : `<p>This one connection is all you need for board work. It brings the board's records${pack.boardGuide ? ' and a guide to using them' : ''}, so there is nothing to download.</p>
${steps}`}
<p class="meta">What your AI reads goes to the company that runs it, under your account there.</p></section>`;
}

/** Things to try, for a site whose agents get the guide to board work. */
function askSection(pack: Pack, v: PartsView): string {
  if (!pack.boardGuide) return '';
  return `<section aria-labelledby="h-ask"><h2 id="h-ask">What to ask it</h2><ul class="agents-ask">
<li>"Get me ready for the next board meeting."</li>
<li>"What did people say they'd do at the last meeting, and what isn't on the project list yet?"</li>
<li>"What did the board decide about the fence, and are those minutes approved?"</li>
<li>"Can the board do this without a vote of the owners? Show me the pages."</li>
<li>"Draft a motion for this project."</li>${v.yours.has('money') ? '\n<li>"Can we pay for this from this year\'s budget?"</li>' : ''}${v.yours.has('contracts') ? '\n<li>"Which contracts need a decision before the next meeting?"</li>' : ''}${v.yours.has('forms') ? '\n<li>"Fill in the form for what we decided about the fence."</li>' : ''}</ul>
<p>Along with the records, your agent gets a guide to board work: how sure each record is, what stays with the board, and the steps for each of these. It drafts, and you decide, change and send. Claude can load the guide by itself as a skill called <strong>${e(pack.boardGuide.name)}</strong>, which can take a day to show up after you connect. Any other agent can ask for it.</p></section>
`;
}

/** Someone who opens the board room, and when their agent was last here. */
export interface Reader {
  who: string;
  visit?: AgentVisit;
}

/** For whoever looks after accounts: who has finished connecting, and who hasn't. */
function readersSection(pack: Pack, readers: Reader[]): string {
  const done = readers.filter((r) => r.visit).length;
  const rows = readers.map((r) => `<tr><td>${e(r.who)}</td><td>${r.visit ? `Last here ${e(stampText(pack, r.visit.last_at).replace(/^\w+, /, ''))}` : '<span class="badge waiting">Not yet</span>'}</td></tr>`).join('');
  return `<section aria-labelledby="h-who" style="margin-top:32px"><h2 id="h-who">Who has connected</h2>
<p>${done} of the ${readers.length} ${readers.length === 1 ? 'person' : 'people'} who can open the board room ${done === 1 ? 'has' : 'have'} had an AI here in the last ${READS_KEPT_DAYS} days. Only people who look after accounts see this list.</p>
<div class="table-wrap"><table><caption class="sr">People who can open the board room, and whether their AI has been here</caption><thead><tr><th scope="col">Person</th><th scope="col">Their AI</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="meta">To connect, a person also has to be on Cloudflare's own list for agents. Giving someone an account here doesn't put them on it (<a href="${SOURCE_URL}/blob/main/docs/agents.md#who-can-connect-one">how it works</a>).</p></section>`;
}

export interface AgentsView {
  /** The address agents connect to. */
  address: string;
  /** The latest lines of what agents have read, and how many there are in all. */
  latest: ReadsFound;
  parts: PartsView;
  /** When the reader's own agent was last here. */
  visit?: AgentVisit;
  /** Everyone who opens the board room, or null for a reader who doesn't look after accounts. */
  readers: Reader[] | null;
}

export function agentsPage(pack: Pack, ctx: BoardContext, { address, latest, parts: v, visit, readers }: AgentsView): string {
  const later = (['reports', 'money', 'contracts'] as const).filter((p) => partsOf(pack).includes(p));
  const list = (yours: boolean) => later.filter((p) => v.yours.has(p) === yours).map((p) => `<li>${PART_READS[p]}</li>`).join('\n');
  const inner = `<h1>AI agents</h1>
<p>Your own AI agent, such as Claude, can read the board room by signing in as you. It can't add, change or delete anything.${v.yours.has('forms') ? ' It can fill in a form for you to read and save.' : ''}</p>
${connectSection(pack, ctx, address, visit)}
${askSection(pack, v)}<div class="boardcols agents-cols">
<section class="card" aria-labelledby="h-can"><h2 id="h-can">What it can read</h2><ul>
<li>Projects, with their next steps and links</li>
<li>The calendar, and what comes to each meeting</li>
<li>Decisions, with the votes</li>
<li>Minutes someone has checked or the board has approved</li>
<li>Packet summaries someone has checked</li>
<li>Published answers and the public documents</li>
${list(true)}</ul></section>
<section class="card" aria-labelledby="h-cannot"><h2 id="h-cannot">What it can't</h2><ul>
<li>Anyone's inbox, filed email, recordings and transcripts</li>
<li>Drafts of minutes and summaries</li>
<li>Requests, and anything on the People page</li>
${list(false)}
${pack.property?.sales ? '<li>Recorded home sales</li>' : ''}
${pack.board?.records ? '<li>What owners get each year, and their requests to see records</li>' : ''}
<li>Archived projects and dates</li>
<li>What a project said before someone changed it</li></ul></section>
</div>
${partsSection(pack, v)}
<p><strong>Watch what you type in notes.</strong> An agent doesn't see emails and phone numbers in a project or a calendar date, or a note that mentions an attorney, a lien or collections. It does see everything else, an owner's name included. Leave names out, or archive the project.</p>
${readers ? readersSection(pack, readers) : ''}
<section aria-labelledby="h-reads" style="margin-top:32px"><h2 id="h-reads">What agents have read</h2>
${latest.total ? `<p>${latest.total > latest.reads.length ? `The latest ${latest.reads.length} of ${latest.total} lines from` : 'From'} the last ${READS_KEPT_DAYS} days. Everyone who opens the board room can see the list.</p>
${readsByDay(pack, latest.reads)}<p><a class="btn outline" href="${AGENT_READS}">Search the whole list</a></p>` : `<p>No agent has read anything yet. When one does, it's listed here for everyone who opens the board room.</p>`}</section>`;
  return shell(pack, ctx, AGENTS, 'AI agents', inner, STYLE + READS_STYLE);
}
