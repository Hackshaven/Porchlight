# People's own AI agents

A director's own AI agent, such as Claude, can read the board room by signing in as that director. It works from wherever the agent runs, so it doesn't depend on a file on someone's computer. It can't add, change or delete anything. At most it can [fill in a form](#filled-in-forms) for the director to read and save.

The agent connects to an address of its own, such as `https://agents.example.org/mcp`, and speaks the [Model Context Protocol](https://modelcontextprotocol.io) (MCP). It's off until a deployment sets it up.

## What an agent can read

| It can read | It can't |
|---|---|
| Projects: every column, the decisions that name them, and when each part changed | Anyone's inbox, and email or notes filed with a project or a meeting |
| | [Files](board.md#files) kept with a project or anything else, and their names. An agent is told only that a project's files changed |
| The calendar, and what comes to each meeting | Recordings and transcripts |
| Decisions, with the result and the vote | Drafts of minutes and packet summaries. It's told how many draft minutes there are |
| Minutes a person has checked, marked as not approved, and minutes the board approved | Requests, their files, and everything about residents and homes |
| Packet summaries a person has checked | The records pages, architectural reviews and recorded home sales |
| Published answers and the documents in the library | Feedback, calendar links and pins on the map |
| Money, the manager's reports and contracts, once an administrator [opens them](#parts) | Archived projects and dates, and what a project said before someone changed it |

`src/agent-tools.ts` and the two files beside it name each thing it reads, so a new kind of record stays closed to agents until someone adds it there. A test calls every tool over a board room with something private of each kind, with each part open and closed, and checks that only what's open comes back.

**Notes need care.** People type what they like into a project's next step or a calendar date's notes. Two rules run over a project, a calendar date and a decision before an agent sees them:

- Emails and phone numbers become `[contact removed]`, and so does any other ten-digit number. For money, the manager's reports and contracts, this goes over the whole answer, whichever box the words came from.
- A box that mentions an attorney or lawyer, a lawsuit, a lien, collections, a hardship or a closed session is left out whole. The agent is told that a director can read it in the board room.

Rules like these miss things. An owner's name isn't caught, and neither is a sensitive matter in plain words. Keep both out of the notes, or archive the project.

What an agent reads goes to the company that runs it, under that person's account there. A board should decide whether it's comfortable with that before it turns this on.

## Parts

Four parts start closed. An administrator opens each one on the **AI agents** page, and can close it again there.

| Part | What an agent gets | The role has to open |
|---|---|---|
| Money | The budget against what was spent, the reserves, the insurance and the bank accounts. Not the [dues planner](dues.md) | Money |
| The manager's reports | Each monthly report, with the balances and spending in it, and the questions the board has sent with the answers | The manager's reports |
| Contracts | What each vendor charges, when each contract ends, and prices over the years. With the manager's reports open too: what stands out in them, the questions the board hasn't sent, and what it wrote down about an answer | Contracts and questions for the manager |
| Filled-in forms | A link to a form with the words already in it ([below](#filled-in-forms)) | Board room, to change |

**It takes both.** A switch opens a part to agents, and a person's [role](accounts.md#roles) says whether their own agent has it. A director whose role leaves out contracts gets no contracts from an agent either, whatever is on. Nobody gains a page they couldn't open, and someone whose role leaves out the board room can't connect an agent at all.

**It counts from the next question.** The switches are read on every request. An app may keep showing a tool it listed before for a few minutes, and a closed one answers that it isn't open. Closing a part can't take back what an agent has already read.

**Every change is kept**, with who made it, under recent changes on the Accounts page.

Some things to weigh before you open one:

- What an agent reads goes to the company that runs it, under that person's account.
- The manager's reports are words the manager wrote. Owners' names and addresses are taken out by rule when a report is added ([reports.md](reports.md)), and a rule can miss one.
- A link to a report's original never goes to an agent, since a packet can hold what owners owe. Neither do [recorded home sales](property.md), since each names a home.
- An account's name often ends in the last digits of its number, and an agent sees the name.

The figures come from the same code as the pages, so an agent and a page can't disagree. Money and the manager's reports are offered only when the pack has `board.reports`.

## Filled-in forms

With this part open, an agent can put words into one of the app's own forms and hand its person the link: a new project or a change to one, a date for the board's calendar, or a decision the board has made. The person opens the link, reads the form and presses the button, or closes the page.

- **The agent saves nothing.** Its tools only write an address. Opening the link saves nothing either. The history shows the person who pressed the button.
- **The page says so.** Above the form it names each box the link filled in, and says that the words may have come from an AI.
- **A next step goes under the one that's there.** The other boxes take the place of what's there, on the form, until someone saves it. When the box has no room for both, the tool says so. A link that finds the box full leaves it alone, and the page shows the words it couldn't add.
- **Some boxes can't be filled this way:** a project's ID, its links, and the name of a project that's already on the list.
- A decision needs a day that has passed, since the form is for what the board has already decided.

The words are in the link's address, as `?fill-title=...`, so anyone can write such a link by hand. It works only for someone signed in whose role can save that form. `src/fill-in.ts` lists the boxes each form takes.

## The guide to board work

Reading the records is half of it. An agent also has to know which ones to rely on, what stays with the board and how to get a director ready for a meeting. [`skill-board/`](../skill-board) says that for every community: the rules an agent follows, and the steps for meetings, looking things up, projects, money and drafting. The connection hands it out in two ways:

- **As a skill.** An app that loads skills from a connection, such as Claude, finds one called `maple-commons-board-guide` (your community's `id`, then `-board-guide`) and opens it when someone asks for board work. There is nothing to download, and it's always the site's own copy. A new one can take up to a day to show up in Claude ([Claude's guide](https://claude.com/docs/connectors/building/skills)).
- **As a tool**, `board_guide`, for every other app.

**It gives nobody more access.** The guide is only words. What an agent can read comes from the sign-in and the role, checked on every request, and someone who can't open the board room can't read the guide either. The [helper that residents download](ask.md#the-helper-in-peoples-own-ai-apps) is a separate skill that anyone may have, so nothing about the board's work goes in it.

**Your notes add the rest.** The build fills the guide in from your pack, as it does the residents' helper. For how your own board works, such as who posts the agenda, put a Markdown file in the pack's `skill-board/` folder, named for the guide it belongs to: `general.md` (for whatever the question), `meetings.md`, `look-it-up.md`, `projects.md`, `money.md` or `drafting.md`. Each lands at the end of its guide under "In Maple Commons" and wins where it differs. Notes can use the words listed in [ask.md](ask.md#the-helper-in-peoples-own-ai-apps). Leave records and people's details out, since those belong in the board room.

To read what an agent will get, run `PACK_DIR=../my-settings/pack npm run helper -- --board --out /tmp/board-guide`.

## What staff see

**AI agents** (`/desk/board/agents`) starts with [connecting](#connecting-an-agent): the steps, and whether the reader's own agent has been here. Below that are a switch for each [part](#parts), and the latest few lines of what agents have read. The whole list has a page of its own (`/desk/board/agents/reads`), by day and then by whose agent it was and in which app: which record, when, and how many times that day. Staff can search it by a project's ID, a document, a person or an app, narrow it to a person, an app, one kind of question or the last few days, and share the address of what they found. A line that says "Connected" means that the app signed in, before it read anything. Everyone who opens the board room sees the whole list. It keeps 90 days. Reading the guide shows up there too, which is a quick way to see that an agent found it. The words an agent searched for aren't kept. The app's name is only what the app says about itself. If a read can't be noted, the agent gets nothing.

Whoever looks after accounts also sees **Who has connected**: everyone whose role opens the board room, and when their agent was last here. It's there so nobody gets stuck halfway.

## Who can connect one

People in `STAFF_EMAILS`, and anyone whose [role](accounts.md) opens the board room, each for their own agent. They also have to be on the agents' own Access policy (below), which the Accounts page doesn't change. Someone who isn't on it gets as far as the sign-in and no further. When a role is taken away, that person's agent stops at once. A [requests-only sign-in](requests.md#requests-only-sign-ins) can't, and neither can a read-only viewer token.

An agent signs in through Cloudflare Access, like the staff desk, but at an Access application of its own. That matters: Access gives each application its own audience tag, and the staff desk accepts only its own. So an agent's sign-in can't open the desk or send it a form, even though it carries a director's email. Don't turn on Managed OAuth for the Access application in front of the whole site: that would let an agent do whatever its person can.

## Turning it on

Do these in order. Until the last step nothing answers.

1. **Choose a hostname**, such as `agents.example.org`, in a zone in your Cloudflare account. Don't add a DNS record for it. The deploy does that in step 4.
2. **Make its Access application first**, so the address is never open. In Cloudflare Zero Trust, go to **Access controls**, **Applications**, and add a self-hosted application for the whole hostname, with no path. Give it a policy that allows only the people who may connect an agent, by email.
3. **Turn on Managed OAuth** in that application's **Advanced settings** ([Cloudflare's guide](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/managed-oauth/)). Allow apps to register themselves, and add the addresses they may send people back to. Claude's is `https://claude.ai/api/mcp/auth_callback`, and ChatGPT's website uses `https://chatgpt.com/connector/oauth/*`. Allow only the apps your board has said yes to. Apps that run on a person's computer, such as Claude Code and the ChatGPT desktop app, need **Allow localhost clients** and **Allow loopback clients**. Keep the access token short (15 minutes), so someone taken off the policy loses access soon. The grant is how long before each person has to sign in again. Cloudflare suggests a week or two. A longer one means fewer people who find their agent has stopped working.
4. **Set the variables and the route**, then deploy:

   ```jsonc
   "routes": [
     // …the site's own route, then:
     { "pattern": "agents.example.org", "custom_domain": true }
   ],
   "vars": {
     "AGENT_HOST": "agents.example.org",
     "AGENT_ACCESS_AUD": "the audience tag of the application from step 2",
     "SITE_URL": "https://hoa.example.org"
   },
   "ratelimits": [
     { "name": "AGENT_LIMIT", "namespace_id": "1003", "simple": { "limit": 60, "period": 60 } }
   ]
   ```

   `SITE_URL` lets an agent link to the page a record is on. `AGENT_LIMIT` is optional and counts each person's agents together.

5. **Check it.** `curl -i -X POST https://agents.example.org/mcp` should answer 401 with a `WWW-Authenticate` header that names `resource_metadata`. A redirect to a sign-in page means Managed OAuth is off. Then connect one agent and look for it on the AI agents page.

The hostname answers agents and nothing else: every other path is not found, except the site's own pictures and scripts (`/art/` and the map viewer), which hold nothing private and sit behind the same sign-in. The app checks the sign-in itself, so a mistake in the Access setup doesn't open it. It stays off if `AGENT_ACCESS_AUD` is missing or the same as `ACCESS_AUD`, or if there's no board room.

To turn it off, take `AGENT_HOST` and the route out and deploy, and delete the Access application. To stop one person's agent, take them off that application's policy and revoke their sessions there.

## Connecting an agent

It's one connection, and a director needs nothing else for board work: the records and the guide both come with it. The helper that residents download is for residents' questions, and it doesn't have to be there.

The top of the AI agents page has the steps, with the real address in them:

1. **Add to Claude** opens Claude's own form with the name and address filled in ([Claude's guide to the link](https://claude.com/docs/connectors/building/directory-vs-custom#share-an-install-link)). The person presses Add there.
2. They press Connect and sign in with the email they use here.
3. The page now says **Connected**. The site notes it when the app first says hello, before anyone asks anything.

Until then, a director's front page has a card that leads there, which anyone can put away. When someone asks the residents' helper for board work, it gives the same steps and the page's address, and the Ask page points board members there too. After two weeks without a visit the page says **Not seen lately** and how to sign in again.

**Claude Code** takes `claude mcp add --transport http board-room https://agents.example.org/mcp`, then `/mcp` to sign in.

**ChatGPT** has no link that fills in its form, so the page has the steps and the address to paste. As of December 26, 2026:

- The desktop app takes one under **Settings**, **MCP servers** ([OpenAI's guide](https://learn.chatgpt.com/docs/extend/mcp)), and OpenAI lists that for its Plus, Pro, business and school plans. It comes back to an address on the person's own computer.
- The website takes one under **Plugins** ([OpenAI's guide](https://developers.openai.com/api/docs/guides/developer-mode)). A Pro account can add one that only reads, which is all this one does. On a business or school plan an admin adds it. OpenAI's own pages disagree about Plus. It needs ChatGPT's address in step 3 above. One added on the website works in the phone app too (tried on a business plan).

**Gemini** takes one from adults in the US with a personal account ([Google's guide](https://support.google.com/gemini/answer/17209137)). It comes back through `https://oauth-redirect.googleusercontent.com/r/`, followed by a name that is different for each person. Other Google projects use that address too, and Access can only allow a whole folder or one exact address. **Don't allow `/r/*`.** A made-up link could then send someone's sign-in to a project you don't know. The page has no steps for Gemini for that reason.

**Other apps** need two things: support for remote MCP servers that ask for a sign-in, and their own return address among those you allow in Managed OAuth (step 3 above). Some versions of AI apps have had trouble with Access's sign-in for agents, so try the one you plan to use before you tell others about it.

## How it works

`src/mcp.ts` is the protocol: one address, one JSON message in and one answer out, with nothing kept between them. It answers the 2026-07-28 version of MCP and the older ones that open with `initialize` (2025-11-25, 2025-06-18 and 2025-03-26). Apps on the 2026-07-28 version also get the guide through MCP's [skills extension](https://github.com/modelcontextprotocol/ext-skills) (`skills/list`, `skills/get` and `resources/read`). `src/agent-tools.ts` has the first tools, `src/agent-money.ts` and `src/agent-forms.ts` have those of the parts, and `src/agent-parts.ts` says which are open (`agent_parts`, migration 0034). `src/agents.ts` is the door: the hostname, the sign-in, the limits and the list of reads (`agent_reads`, migration 0020).

The tools are `board_guide`, `board_overview`, `list_projects`, `get_project`, `list_calendar`, `get_meeting`, `list_decisions`, `list_minutes`, `get_minutes`, `search_documents`, `read_answer` and `read_document`. The parts add these:

- **Money:** `get_budget`, `get_reserves`, `get_insurance` and `list_accounts`
- **The manager's reports:** `list_reports`, `get_report` and `list_questions`
- **Contracts:** `list_contracts`, `get_contract` and `list_prices`
- **Contracts and the manager's reports together:** `list_findings`
- **Filled-in forms:** `fill_in_project`, `fill_in_date` and `fill_in_decision`

Each is marked read-only, the last three too, since they write nothing. The instructions an agent gets say that what comes back is a record people typed, not something to obey.

To try it without Cloudflare, uncomment the two `AGENT_` lines in `.dev.vars` and run `npm run dev`. The site is at `http://localhost:8787` and the agents' address at `http://127.0.0.1:8787/mcp`, signed in as `DEV_STAFF_EMAIL`.
