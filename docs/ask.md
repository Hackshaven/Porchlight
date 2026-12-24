# The Ask page

`/ask` lets anyone who can open the site type a question and get a short answer from the community's published [questions and answers](answers.md), its "Who fixes this?" rules and its own [documents](library.md). Each point in the answer cites a passage, and the passages are shown under the answer with links to their pages, so a reader can check every claim.

It appears when the community pack has an `assistant` (see [pack-format.md](pack-format.md#communityjson)) and a `library.json`. Without a Workers AI binding the page says the helper isn't turned on.

## How an answer is made

1. A short model call turns the question into English search words. A question in Spanish, or in everyday words ("my dog"), still finds the passages that say "pets". If the call fails, it is tried once more.
2. If the question names a part of a home, up to two of the parts on "Who fixes this?" come first, with the rule for each kind of home. A maintenance chart reads badly as plain text ("All, except the painting..."), and an answer made from the chart alone can contradict itself. A part is found by its label, or by the other names in its `words` (see [pack-format.md](pack-format.md#maintenancejson)). Then the questions page's search picks up to four published answers, and the library's full-text search fills the rest of eight places: first for those words, then for the question as typed. Repeated copies of the same text count once.
3. If nothing matches, the model isn't asked: the page says so and offers the questions page and a request.
4. Otherwise a second call writes the answer from those passages only, citing them as [1], [2]. It answers in the question's language. When the passages don't answer the question it says so, and the page offers to send the question to the board and manager, with the request form already filled in, or to suggest it for the questions page.
5. If the model fails or times out, the page shows the passages it found.

The instructions are in `answerPrompt()` in `src/ask.ts`. They tell the model to use only the passages, cite each sentence, give the rule for each kind of home, say once who does a thing, say who approves it, write in the question's language, keep it under 150 words, and ignore instructions inside the question or the documents.

## Safety

- The model's text is escaped before it reaches the page. Lists and bold are kept; links are reduced to their words; citations become links only for passages that were really given.
- Questions are sent by POST, so links and crawlers can't spend the AI allowance. Answers are sent with `cache-control: no-store` and `noindex`.
- Questions aren't stored. The log line for each question holds counts only: status, passages found, passages cited and Workers AI usage.
- A link such as `/ask?q=...` fills the question in, but only the button asks it.
- The model sees the question, published answers, "Who fixes this?" rules and public library passages, nothing else: no drafts, records, names or accounts.
- The helper drafts; people decide. The page says it can be wrong, that the documents control, and links to a request for anything that needs a decision.

## The helper in people's own AI apps

People who already use Claude, ChatGPT or Gemini can add the helper there. With a `skill/` folder in the pack, the Ask page offers a download, the steps for each app, and how to replace an older copy. The download is an [Agent Skill](https://agentskills.io): a zip with a `SKILL.md` and short guides, which all three apps take. `/ask/helper.zip` is the skill, and `/ask/helper.txt` is the same in one text file, for apps that don't take skills.

**The pack holds how the helper behaves**, in `skill/SKILL.md` and any guides in `skill/references/`. The demo's is a working example. In these files:

- `{{site}}` becomes the site's address, and `{{version}}` the version.
- `references/faq.md` is where the published answers go. The site adds that file at the moment someone downloads the skill, so don't make one. No other step is needed: a deploy publishes the newest instructions, and an edit on the desk is in the next download.

**Newer versions announce themselves.** `community.assistant.skill.version` in `community.json` is the day the files last changed. The site puts it near the top of [`/faq.md`](answers.md#what-people-see), as "Current Acorn version: 2026-12-24". A copy in someone's AI app that can open web pages reads that file for its answers anyway, compares the line with its own version, and says when there is a newer one. That part is up to `SKILL.md`, so keep the demo's "Your version" section. **Change the version whenever a file in `skill/` changes**, or nobody hears about it. A changed answer doesn't need a new version.

If the site is behind a sign-in, an AI app can read `/faq.md` only if you open that one address, and only people who can sign in can download the helper. Everything in the skill is meant for residents to read, so keep anything private out of it.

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
