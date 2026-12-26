# People's own AI agents

A director's own AI agent, such as Claude, can read the board room by signing in as that director. It works from wherever the agent runs, so it doesn't depend on a file on someone's computer. It can't add, change or delete anything.

The agent connects to an address of its own, such as `https://agents.example.org/mcp`, and speaks the [Model Context Protocol](https://modelcontextprotocol.io) (MCP). It's off until a deployment sets it up.

## What an agent can read

| It can read | It can't |
|---|---|
| Projects: every column, the decisions that name them, and when each part changed | Anyone's inbox, and email or notes filed with a project or a meeting |
| | [Files](board.md#files) kept with a project or anything else, and their names. An agent is told only that a project's files changed |
| The calendar, and what comes to each meeting | Recordings and transcripts |
| Decisions, with the result and the vote | Drafts of minutes and packet summaries. It's told how many draft minutes there are |
| Minutes a person has checked, marked as not approved, and minutes the board approved | Requests, their files, and everything about residents and homes |
| Packet summaries a person has checked | Vendor contracts, the manager's reports, the money pages, the records pages, architectural reviews and the questions for the manager |
| Published answers and the documents in the library | Feedback, calendar links and pins on the map |
| | Archived projects and dates, and what a project said before someone changed it |

`src/agent-tools.ts` names each thing it reads, so a new kind of record stays closed to agents until someone adds it there. A test calls every tool over a board room with something private of each kind and checks that none comes back.

**Notes need care.** People type what they like into a project's next step or a calendar date's notes. Two rules run over a project, a calendar date and a decision before an agent sees them:

- Emails and phone numbers become `[contact removed]`, and so does any other ten-digit number.
- A box that mentions an attorney or lawyer, a lawsuit, a lien, collections, a hardship or a closed session is left out whole. The agent is told that a director can read it in the board room.

Rules like these miss things. An owner's name isn't caught, and neither is a sensitive matter in plain words. Keep both out of the notes, or archive the project.

What an agent reads goes to the company that runs it, under that person's account there. A board should decide whether it's comfortable with that before it turns this on.

## The guide to board work

Reading the records is half of it. An agent also has to know which ones to rely on, what stays with the board and how to get a director ready for a meeting. [`skill-board/`](../skill-board) says that for every community: the rules an agent follows, and the steps for meetings, looking things up, projects and drafting. The connection hands it out in two ways:

- **As a skill.** An app that loads skills from a connection, such as Claude, finds one called `maple-commons-board-guide` (your community's `id`, then `-board-guide`) and opens it when someone asks for board work. There is nothing to download, and it's always the site's own copy. A new one can take up to a day to show up in Claude ([Claude's guide](https://claude.com/docs/connectors/building/skills)).
- **As a tool**, `board_guide`, for every other app.

**It gives nobody more access.** The guide is only words. What an agent can read comes from the sign-in and the role, checked on every request, and someone who can't open the board room can't read the guide either. The [helper that residents download](ask.md#the-helper-in-peoples-own-ai-apps) is a separate skill that anyone may have, so nothing about the board's work goes in it.

**Your notes add the rest.** The build fills the guide in from your pack, as it does the residents' helper. For how your own board works, such as who posts the agenda, put a Markdown file in the pack's `skill-board/` folder, named for the guide it belongs to: `general.md` (for whatever the question), `meetings.md`, `look-it-up.md`, `projects.md` or `drafting.md`. Each lands at the end of its guide under "In Maple Commons" and wins where it differs. Notes can use the words listed in [ask.md](ask.md#the-helper-in-peoples-own-ai-apps). Leave records and people's details out, since those belong in the board room.

To read what an agent will get, run `PACK_DIR=../my-settings/pack npm run helper -- --board --out /tmp/board-guide`.

## What staff see

**AI agents** (`/desk/board/agents`) has the address, how to connect, and a list of what agents have read: the day, whose agent, the app, which record and how many times. Everyone who opens the board room sees the whole list. It keeps 90 days. Reading the guide shows up there too, which is a quick way to see that an agent found it. The words an agent searched for aren't kept. The app's name is only what the app says about itself. If a read can't be noted, the agent gets nothing.

## Who can connect one

People in `STAFF_EMAILS`, and anyone whose [role](accounts.md) opens the board room, each for their own agent. They also have to be on the agents' own Access policy (below), which the Accounts page doesn't change. When a role is taken away, that person's agent stops at once. A [requests-only sign-in](requests.md#requests-only-sign-ins) can't, and neither can a read-only viewer token.

An agent signs in through Cloudflare Access, like the staff desk, but at an Access application of its own. That matters: Access gives each application its own audience tag, and the staff desk accepts only its own. So an agent's sign-in can't open the desk or send it a form, even though it carries a director's email. Don't turn on Managed OAuth for the Access application in front of the whole site: that would let an agent do whatever its person can.

## Turning it on

Do these in order. Until the last step nothing answers.

1. **Choose a hostname**, such as `agents.example.org`, in a zone in your Cloudflare account. Don't add a DNS record for it. The deploy does that in step 4.
2. **Make its Access application first**, so the address is never open. In Cloudflare Zero Trust, go to **Access controls**, **Applications**, and add a self-hosted application for the whole hostname, with no path. Give it a policy that allows only the people who may connect an agent, by email.
3. **Turn on Managed OAuth** in that application's **Advanced settings** ([Cloudflare's guide](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/managed-oauth/)). Allow apps to register themselves, and add the addresses they may send people back to. Claude's is `https://claude.ai/api/mcp/auth_callback`. Apps that run on a person's computer, such as Claude Code, need **Allow localhost clients** and **Allow loopback clients**. Keep the access token short (15 minutes) and the grant to a week or two, so someone taken off the policy loses access soon.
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

The AI agents page has these steps with the real address in them.

- **Claude:** in Settings, open Connectors, choose "Add custom connector" and paste the address. Press Connect and sign in.
- **Claude Code:** `claude mcp add --transport http board-room https://agents.example.org/mcp`, then `/mcp` to sign in.

Some versions of AI apps have had trouble with Access's sign-in for agents, so try the one you plan to use before you tell others about it.

## How it works

`src/mcp.ts` is the protocol: one address, one JSON message in and one answer out, with nothing kept between them. It answers the 2026-07-28 version of MCP and the older ones that open with `initialize` (2025-11-25, 2025-06-18 and 2025-03-26). Apps on the 2026-07-28 version also get the guide through MCP's [skills extension](https://github.com/modelcontextprotocol/ext-skills) (`skills/list`, `skills/get` and `resources/read`). `src/agent-tools.ts` has the tools, and `src/agents.ts` is the door: the hostname, the sign-in, the limits and the list of reads (`agent_reads`, migration 0020).

The tools are `board_guide`, `board_overview`, `list_projects`, `get_project`, `list_calendar`, `get_meeting`, `list_decisions`, `list_minutes`, `get_minutes`, `search_documents`, `read_answer` and `read_document`. Each is marked read-only. The instructions an agent gets say that what comes back is a record people typed, not something to obey.

To try it without Cloudflare, uncomment the two `AGENT_` lines in `.dev.vars` and run `npm run dev`. The site is at `http://localhost:8787` and the agents' address at `http://127.0.0.1:8787/mcp`, signed in as `DEV_STAFF_EMAIL`.
