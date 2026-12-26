# Questions and answers

`/faq` is a knowledge base: one entry for each question, with a topic, tags, search words, the kinds of homes it's for, and its sources. Staff write and edit the answers on the desk, and the AI helper reads the same ones.

## What people see

- **`/faq`** groups the questions by topic, with a search box and tags. When some answers are only for one kind of home, people can pick theirs and the others drop out.
- **Search** looks at each question, its search words, tags, topic and text, in that order of weight. It forgives endings ("fencing" finds "fence"), a word still being typed, and one slip ("fense"), and says when it searched for a different word. Passages from the documents follow the answers.
- **`/faq/<address>`** is one answer with its sources, when it was last checked, related questions, and a way to say it's wrong or unclear.
- **`/faq?view=all`** is everything on one page, for reading through or printing.
- **`/faq.md`** is the published answers as one Markdown file, for other tools and for a copy to keep. Search engines are told not to list it. If the site is behind a sign-in, open this one address to let a tool outside the sign-in read the same answers. When the AI helper [can be downloaded](ask.md#the-helper-in-peoples-own-ai-apps), its current version is in this file too.

These pages run no script. An edit shows as soon as it's published.

## What staff do

**Staff desk > Questions and answers** (`/desk/answers`):

- **Bring in the answers.** A new site reads the pack's `faq.md`. One button copies those answers into the records database. Nothing changes for readers. From then on the desk is where the answers live, and the file is only a starting copy.
- **Edit.** The boxes have [an editor with buttons](editor.md) for bold, links, lists and tables, so nobody has to know Markdown. Change the words, topic, tags, search words, sources and kinds of homes. Preview it, save it as a draft or publish it. A draft waits beside the text on the site until someone publishes it.
- **Every text is kept.** The history lists who saved what and when, and any earlier text can come back as a draft. Taking an answer off the site doesn't erase it.
- **Two people at once.** If someone else changed the answer while you were typing, your save stops, your text stays in the form, and you can look at what they did first. That covers every step, such as taking the answer off the site, not only new words.
- **Check dates.** Each answer shows when a person last checked it: publishing counts, and so does the "Still right" button. Give one a "check again" date and the desk lists it that day, and its page says it's due. A date saved with a draft counts once the draft is published. The desk also lists answers nobody has checked and answers with no source.
- **Notes from readers.** Anyone can suggest a question or say an answer is wrong. The form keeps the words and nothing about who sent them. Staff can start an answer from a note.
- **Suggested questions.** Choose the buttons under the box on the home page (below).
- **A file at once.** Paste a file in the format below to add or change many answers. The page lists what is new and what would change before anything is saved. Answers the file doesn't mention stay as they are, and so do dates it leaves out. Either the whole file is saved or none of it.

Someone who can only look at the desk sees all of this without the buttons.

## Suggested questions on the home page

The home page has a few buttons under its box, such as "Who fixes the gutters?". Each one opens an answer or a page right away, with no AI. They start as the pack's `quickLinks` ([pack-format.md](pack-format.md#communityjson)). The first change on the desk copies those into the records database, and from then on the desk is where they live.

- **Add one** in either place: on the answer's own page, under **On the home page**, or at `/desk/answers/suggested`. That page also lets a button open a part of a home in "Who fixes this?", a form or another page of the site.
- **Months.** One that fits a season can have a first and a last month. November to March goes over the new year. It leaves and comes back by itself, every year.
- **Order.** The home page shows the first six that fit the month. The list holds twenty.
- **An answer that leaves the site** takes its button with it, and brings it back when it's published again. So does a page or a form that leaves the pack.

Changing them takes the same role as changing answers. Migration `0037_home_links.sql` adds the table, `home_links`.

## The AI helper

- [The Ask page](ask.md) looks at the published answers first, then the documents, and links to the answers it used. Drafts are never read.
- On the desk, **Start with a draft** has the helper write a first answer from the published answers and the documents, with its sources and search words filled in. It lists what it read. Nothing is saved until a person presses a button, and the history says the text began as an AI draft.

## The file

`faq.md` in the community pack, `/faq.md` on the site and the desk's import all use the same format:

```md
# Maple Commons questions and answers

A line or two about these answers. The first paragraph shows at the top of the questions page.

## Everyday rules

### When can trash and recycling bins go out?

- Address: trash-bins
- Tags: rules, trash
- Search words: garbage, curb, pickup day
- For: Rowhome
- Source: [Rules and Regulations, rule 1](/library/rules/1)
- Checked: 2026-11-04
- Check again: 2027-11-04

After 6 PM the night before pickup. Put them away by 8 PM on pickup day.
```

- `##` is a topic and `###` a question. Headings inside an answer use `####`.
- The list right under the question holds facts about it. Leave out any you don't need. `Source` can repeat.
- `Address` is the last part of the answer's link, in lower case letters, digits and dashes. Without one it comes from the question. It stays the same when the question is reworded, so links keep working.
- `For` names home types from `community.json`. Leave it out when the answer is for every home.
- An older file with no `###` headings still reads: a paragraph that starts with a **bold question?** begins an answer, and other text under a topic becomes an answer named after the topic.

`scripts/build-pack.ts` checks the file and names each problem with its question.

## Records

Migration `0012_answers.sql` adds `answers` (which text is live, which is a draft, check dates), `answer_versions` (every text ever saved), `answer_log` (who did what, and when) and `answer_notes` (notes from readers, without a name, address or account). At most 300 notes wait at a time, and the form uses the same limits and optional check as [the request form](requests.md#spam-guards).
