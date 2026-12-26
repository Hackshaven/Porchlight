// The staff page about people's own AI agents: what they can read, how to connect one, and what
// they have read (docs/agents.md).

import type { AgentRead } from './agents.ts';
import type { Pack } from './types.ts';
import { AGENT_PARTS, partsOf, type AgentPart, type OpenPart } from './agent-parts.ts';
import { AGENT_TOOLS } from './agent-tools.ts';
import { READS_KEPT_DAYS, READS_SHOWN } from './agents.ts';
import { showDate } from './clocks.ts';
import { escapeHtml as e } from './markdown.ts';
import { AGENTS, shell, type BoardContext } from './pages-board.ts';
import { stampText } from './pages-requests.ts';

const STYLE = '.agents-cols li+li{margin-top:6px}.agents-ask li+li{margin-top:6px}.agents-how li+li{margin-top:12px}.agents-address{display:block;max-width:560px;font-family:ui-monospace,monospace}.agents-parts{list-style:none;margin:0 0 16px;padding:0}.agents-parts li{border-top:1px solid var(--line);padding:14px 0;display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}.agents-parts h3{margin:0}.agents-parts p{margin:4px 0 0}.agents-parts li>div{flex:1 1 300px;max-width:640px}.agents-code{display:block;padding:10px 12px;background:var(--tint);border-radius:6px;overflow-wrap:anywhere}';

const toolTitle = (name: string) => AGENT_TOOLS.find((t) => t.name === name)?.title || name;

function readsTable(reads: AgentRead[]): string {
  if (!reads.length) return '<p>No agent has read anything yet.</p>';
  const rows = reads.slice(0, READS_SHOWN)
    .map((r) => `<tr><td>${e(showDate(r.day).replace(/^\w+, /, ''))}</td><td>${e(r.who)}</td><td>${e(r.client || 'Not given')}</td><td>${e(toolTitle(r.tool))}${r.about ? `: ${e(r.about)}` : ''}</td><td>${r.times}</td></tr>`)
    .join('');
  return `<div class="table-wrap"><table><caption class="sr">What agents have asked for, latest first</caption><thead><tr><th scope="col">Day</th><th scope="col">Whose agent</th><th scope="col">App</th><th scope="col">What it asked for</th><th scope="col">Times</th></tr></thead><tbody>${rows}</tbody></table></div>${reads.length > READS_SHOWN ? `<p class="meta">Only the latest ${READS_SHOWN} lines are shown.</p>` : ''}`;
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

export function agentsPage(pack: Pack, ctx: BoardContext, address: string, reads: AgentRead[], v: PartsView): string {
  const later = (['reports', 'money', 'contracts'] as const).filter((p) => partsOf(pack).includes(p));
  const list = (yours: boolean) => later.filter((p) => v.yours.has(p) === yours).map((p) => `<li>${PART_READS[p]}</li>`).join('\n');
  const inner = `<h1>AI agents</h1>
<p>Your own AI agent, such as Claude, can read the board room by signing in as you. It can't add, change or delete anything.${v.yours.has('forms') ? ' It can fill in a form for you to read and save.' : ''}</p>
<div class="boardcols agents-cols">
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
${pack.boardGuide ? `<section aria-labelledby="h-ask"><h2 id="h-ask">What to ask it</h2><ul class="agents-ask">
<li>"Get me ready for the next board meeting."</li>
<li>"What did people say they'd do at the last meeting, and what isn't on the project list yet?"</li>
<li>"What did the board decide about the fence, and are those minutes approved?"</li>
<li>"Can the board do this without a vote of the owners? Show me the pages."</li>
<li>"Draft a motion for this project."</li>${v.yours.has('money') ? '\n<li>"Can we pay for this from this year\'s budget?"</li>' : ''}${v.yours.has('contracts') ? '\n<li>"Which contracts need a decision before the next meeting?"</li>' : ''}${v.yours.has('forms') ? '\n<li>"Fill in the form for what we decided about the fence."</li>' : ''}</ul>
<p>Along with the records, your agent gets a guide to board work: how sure each record is, what stays with the board, and the steps for each of these. It drafts, and you decide, change and send. Claude can load the guide by itself as a skill called <strong>${e(pack.boardGuide.name)}</strong>, which can take a day to show up after you connect. Any other agent can ask for it.</p></section>
` : ''}<section aria-labelledby="h-connect"><h2 id="h-connect">Connect yours</h2>
<div><label for="agent-address">The address for agents</label><input id="agent-address" class="agents-address" type="text" readonly value="${e(address)}"></div>
<ul class="agents-how">
<li><strong>Claude:</strong> in Settings, open Connectors, choose "Add custom connector" and paste the address. Then press Connect and sign in with the email you use here.</li>
<li><strong>Claude Code:</strong> run this, then type <code>/mcp</code> and sign in. <code class="agents-code">claude mcp add --transport http board-room ${e(address)}</code></li>
<li><strong>Another agent:</strong> it needs to support remote MCP servers that ask for a sign-in.</li></ul>
<p>What your agent reads goes to the company that runs it, under your account there. To stop, disconnect it in that app.</p></section>
<section aria-labelledby="h-reads" style="margin-top:32px"><h2 id="h-reads">What agents have read</h2>
<p class="meta">Everyone who opens the board room can see this list. It keeps ${READS_KEPT_DAYS} days. The words an agent searched for aren't kept. The app's name is what the app says it is.</p>
${readsTable(reads)}</section>`;
  return shell(pack, ctx, AGENTS, 'AI agents', inner, STYLE);
}
