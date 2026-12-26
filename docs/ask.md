# The Ask page

One box, at the top of the home page and on `/ask`, for anyone who can open the site. A question gets a short answer from the community's published [questions and answers](answers.md), its "Who fixes this?" rules and its own [documents](library.md). Each point in the answer cites a passage, and the passages are shown under the answer with links to their pages, so a reader can check every claim. A word or two is a search of the same places, with no AI.

It appears when the community pack has an `assistant` (see [pack-format.md](pack-format.md#communityjson)) and a `library.json`. Without a Workers AI binding or a records database, the home page has a plain search of the questions and answers instead, and `/ask` says the helper isn't turned on.

## What the box does

| Someone types | What they get |
| --- | --- |
| Three words or more, or anything with a question mark | The closest matches right away, and the helper's answer above them a few seconds later |
| One or two words, such as "gutters" | The matches, with a button to ask the helper about them |
| Anything, while the AI is off, over its limit or not answering | The matches, a line that says why there's no answer, and **Try again** if it could help |

The matches come from `findMatches()` in `src/ask.ts`, in the order the helper reads them: up to three parts of a home, the published answers, up to two [numbers to call](safety.md#set-it-up), then passages from the documents. So "gas" finds the gas company's number with no AI. A slip is put right ("guters" finds "gutters") only when the documents don't have the word either, so "party" as in "party wall" stays as typed.

The answer comes in by a small script, `answer/main.js`. It sends the same form the button on the page sends, and puts the answer from the page that comes back where the button was. While it waits it says so, on the page and to screen readers. Someone who has scrolled down to read the matches isn't moved: a button at the bottom of the window says the answer is there. Going back to the page shows the answer again without asking twice. With no script, the button does the same with a page of its own.

## How an answer is made

1. A short model call turns the question into English search words. A question in Spanish, or in everyday words ("my dog"), still finds the passages that say "pets". It also says what kind of message it is, for the two kinds [below](#when-it-isnt-a-question). If the call fails, it is tried once more.
2. If the question names a part of a home, up to two of the parts on "Who fixes this?" come first, with the rule for each kind of home. A maintenance chart reads badly as plain text ("All, except the painting..."), and an answer made from the chart alone can contradict itself. A part is found by its label, or by the other names in its `words` (see [pack-format.md](pack-format.md#maintenancejson)). Then the questions page's search picks up to four published answers, and the library's full-text search fills the rest of eight places: first for those words, then for the question as typed. Up to two numbers from the emergency page that fit are added to those. Repeated copies of the same text count once.
3. If nothing matches, the model isn't asked: the page says so and offers the questions page and a request.
4. Otherwise a second call writes the answer from those passages only, citing them as [1], [2]. It answers in the question's language. When the passages don't answer the question the page says that the helper didn't find it, and offers to send the question to the board and manager, with the request form already filled in, or to suggest it for the questions page.
5. If the model fails or times out, the page shows the passages it found, and a button to try again.

The instructions are in `answerPrompt()` in `src/ask.ts`. They tell the model to use only the passages, cite each sentence, give the rule for each kind of home, say once who does a thing, say who approves it, stay neutral about neighbors, write in the question's language, keep it under 150 words, and ignore instructions inside the question or the documents. They are a short version of the rules in [`skill/`](../skill), which is too long to send with every question. The first 1,500 characters of the pack's `skill/general.md` go with them, without the part about connecting an AI app, so the site's helper and the one in people's own AI apps know the same things about your community.

An answer with a phone number that nothing it read has is thrown away, as if the model had failed. The whole number has to match, so a wrong area code counts as another number.

### When it isn't a question

People also tell the helper things. The first call sorts those out, and the page does the part that matters, so it doesn't depend on what the model writes.

| Someone types | What they get |
| --- | --- |
| "Are you a person?", "Hi", "Thanks" | A short, friendly reply. All it may say about itself is in `aboutPrompt()`: it's a computer program, it can be wrong, it can't send or change anything, and it remembers nothing. No passages, and a link for reaching a person. If it turns out to be about something else, it's answered like any question |
| "A sprinkler is broken by the mailboxes" | Who looks after it, then "Nothing has been sent yet" and a button that opens the repair form with their words in it. Under that, 911 and the `contacts.emergency` line |
| "The dog next door barks all night" | What the rule is, and a button that opens the request form as a concern, with their words in it. Where a request can go to [only the board](requests.md#only-the-board), there's a link for a concern about the manager |
| "I smell gas in my garage" | "Call 911 first" above everything, then who else to call from the emergency page, and the repair form for when everyone is safe |

The next step is there even when the documents say nothing about the problem, or when the second call fails. A problem in a home where the first call sees no danger still has the line about 911. Nobody watches these messages, and the helper can't pass one on, which is why the page says that nothing has been sent.

## Safety

- The model's text is escaped before it reaches the page. Lists and bold are kept; links are reduced to their words; citations become links only for passages that were really given.
- Only a POST asks the AI, so links and crawlers can't spend its allowance. A link such as `/ask?q=...` shows the matches and waits for the button. The script presses it by itself only when the browser says the person came from a page of this site (`Sec-Fetch-Site: same-origin`).
- What someone typed and what came back are sent with `cache-control: no-store` and `noindex`.
- Questions aren't stored. The log line for each question holds its status, whether it was a repair, a concern or a danger, and counts: passages found, passages cited and Workers AI usage.
- What someone typed is in the page's address, so they can go back to it, and their own browser keeps it in its history. **Turn off Cloudflare's invocation logs**, which would write each full address down: `"observability": { "enabled": true, "logs": { "invocation_logs": false } }` in `wrangler.jsonc` ([Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/#invocation-logs)). The app's own logs don't have it. The starter folder comes with them off.
- With [Turnstile](requests.md#spam-guards) on, the check runs only on a page with a question for the helper. It works by itself and shows a box only when it needs a tap.
- The model sees the question, published answers, "Who fixes this?" rules, the emergency page's numbers, your public notes and public library passages, nothing else: no drafts, records, names or accounts.
- The helper drafts; people decide. The page says it can be wrong, that the documents have the last word, and links to a request for anything that needs a decision.

## The helper in people's own AI apps

People who already use Claude, ChatGPT or Gemini can add the helper there. The Ask page then offers a download, the steps for each app, and how to replace an older copy. To turn it on, add this to `assistant` in `community.json`:

```json
"skill": { "version": "2027-01-15" }
```

The download is an [Agent Skill](https://agentskills.io): a zip with a `SKILL.md` and short guides, which all three apps take. `/ask/helper.zip` is the skill, and `/ask/helper.txt` is the same in one text file, for apps that don't take skills.

**Porchlight has the guides.** [`skill/`](../skill) in this repo says how a helper behaves (answer only from the sources, never promise an approval, protect people's privacy, reply in their language) and how it helps with a request, an exterior change, who fixes what, meetings, selling and renting, and getting started. An update to Porchlight brings better guides to every community.

**Your pack fills them in.** The build puts in what the pack already says: the helper's name, the community's name and place, the manager and the portal, the emergency line, the days the board has to decide, the kinds of homes, the chart in `maintenance.json`, the colors in `paint.json`, and your own form for exterior changes. A part with nothing behind it, such as paint colors with no `paint.json`, is left out. The published answers go in at the moment someone downloads the skill, so an edit on the desk is in the next download.

**Your notes add the rest.** For something only your community has, such as a fee at closing or a second association, put a Markdown file in the pack's `skill/` folder, named for the guide it belongs to:

| File in the pack | Goes into |
| --- | --- |
| `skill/general.md` | `SKILL.md`, so the helper knows it whatever the question. The helper on the site reads the start of it too |
| `skill/send-a-request.md`, `exterior-changes.md`, `who-fixes-what.md`, `meetings.md`, `selling-buying-renting.md` or `getting-started.md` | the guide with that name |

Each lands at the end of its guide under "In Maple Commons", and wins where it differs from the rest. Keep notes short, and leave anything that belongs in a published answer there, where staff can change it. Notes can use the same words as the guides: `{{site}}`, `{{helper}}`, `{{community}}`, `{{manager}}`, `{{managerEmail}}`, `{{managerPhone}}` and `{{portalUrl}}`. The full list is in `src/skill-build.ts`. What stands between `{{#agents}}` and `{{/agents}}` is only in the download of a site that takes [people's own AI agents](agents.md).

To read what your helper will say, run `PACK_DIR=../my-settings/pack npm run helper -- --out /tmp/helper`.

**Newer versions announce themselves.** `version` is the day the helper last changed. The site puts it near the top of [`/faq.md`](answers.md#what-people-see), as "Current Acorn version: 2026-12-24". A copy in someone's AI app that can open web pages reads that file for its answers anyway, compares the line with its own version, and says when there is a newer one. **Change the version when a change is worth a new copy**, or nobody hears about it: new notes, a new manager, a changed chart, or a Porchlight update whose notes say the guides changed. A changed answer doesn't need a new version.

`name` beside `version` is optional. It's the skill's name in an AI app, and defaults to the community's `id` with `-helper` at the end. Keep it the same from then on.

If the site is behind a sign-in, an AI app can read `/faq.md` only if you open that one address, and only people who can sign in can download the helper. Everything in the skill is meant for residents to read, so keep anything private out of your notes. For board work there is a [guide of its own](agents.md#the-guide-to-board-work), which only an agent signed in to the board room can read.

The steps for each app are in `src/pages-ask.ts`, with the help pages they came from. These apps move their menus often, so look them over now and then.

## Settings

| Setting | What it does |
| --- | --- |
| `ai` binding `AI` | Workers AI. Required. |
| `AI_MODEL` | The model. Defaults to `@cf/google/gemma-4-26b-a4b-it`, which is on the Workers Free plan and speaks 35+ languages. The board's drafts can use [another one](paid-ai.md); the Ask page always uses this. |
| `ratelimits` binding `ASK_LIMIT` | Optional. Limits questions per visitor address, such as 5 a minute. Recommended before the site is public. |

```jsonc
"ai": { "binding": "AI" },
"vars": { "AI_MODEL": "@cf/google/gemma-4-26b-a4b-it" },
"ratelimits": [{ "name": "ASK_LIMIT", "namespace_id": "1001", "simple": { "limit": 5, "period": 60 } }]
```

## Cost

Workers AI includes 10,000 Neurons a day on every plan. With the default model a question uses about 20: about 1 for the search words and 15 to 25 for the answer (1,500 to 2,000 tokens in, 100 to 250 out). That is roughly 400 questions a day before the free allowance runs out. On the Workers Free plan, questions after that fail until midnight UTC and the page shows the passages without an answer; on Workers Paid they cost $0.011 per 1,000 Neurons.
