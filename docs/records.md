# The records pages

**Records** (`/desk/board/records`) is the part of [the board room](board.md) for two things an association owes its owners: the disclosures they get each year, and an answer when they ask to see the association's records. It's a prototype, like the rest of the board room.

Three rules hold on both pages:

- **Nothing here is shown to owners.** The app doesn't publish the list, send the notice or answer a request. A person does, then writes down that it was done.
- **What nobody has checked says so.** A thing no one has looked at shows as "Not looked at yet", never as ready.
- **The rules come from settings.** A state's [law pack](#law-packs) has the lists and the deadlines, and each community adds what its own documents ask for. The pages are a summary to work from, not legal advice.

Only staff can open these pages, a read-only viewer token sees them without the forms, and [people's own AI agents](agents.md) can't read them. No AI is used here.

## For owners

`/desk/board/records` lists everything owners have to get for a fiscal year: the budget, the financial statements, the insurance, the governing documents, the minutes and the written policies. It opens on the year to work on, which changes to the next one 100 days before that year starts, or after this one's deadline if that's later. `/desk/board/records/2027` is one year, and `/desk/board/records/2027.csv` downloads it.

Each thing is one of three: **Ready**, **Still needed**, or **Nothing to give**, which takes a note that says why. It can hold [files and links](board.md#files) and notes on who is working on it. Files stay with the board: owners can't open them here, so they still have to be given their copy. Its page also shows the rule that asks for it, what was written down the year before, and what the rest of the board room knows:

- the budget and the insurance link to their [money pages](money.md)
- the minutes list last year's meetings from the board calendar, and whether each one's [minutes](minutes.md) are a draft, checked or approved
- a document in the community's library links to its page

Bylaws rarely change. For things like that, one press says that last year's answer still holds and brings its files along, or that the document on the Documents page is current. A budget has no such button, because it's new every year.

**Giving them to owners** records the day, how, and where. For a web page, owners also have to be told its address, so the page asks for the day that went out until someone writes it down. **Words for a notice to owners** lists what is ready, to copy into an email or a letter.

The desk's front page has a card for the board from 60 days before the deadline until someone writes down that owners have them and, for a web page, the day they were told its address. A late year keeps its card after work on the next one begins. Years before the first one with something written down here get none, so a board that starts this year isn't chased about the past.

## Records requests

`/desk/board/records/requests` is a log of who asked to see what, by when they had to have an answer, what they got, and what was held back and why.

Requests sent [on the site](requests.md) show here by themselves, with the deadline they have on the desk. Answer the owner there, then press **Write down the answer**. The day it came and its deadline stay the desk's. **Write one down** is for a request that came by email, by letter or in person. Its deadline is worked out from the day it came.

When something was held back, the form offers the law pack's reasons: what the association has to hold back, and what it may. Name the records in the notes without saying what is in them.

The request itself and what was sent can be kept with it, as [files or links](board.md#files). Files with a request that was sent to only the board open only for someone whose role sees those.

**The year in numbers** says how many requests came, how many had an answer in time, and why anything was held back, in a few sentences to read out at the annual meeting. It names nobody. A request that was closed on the desk with no answer written down here is counted apart, so the numbers don't claim more than they know. One [marked as spam](requests.md#marking-spam) isn't counted.

Finished requests stay on the log. **Take it off the log** is for one that was added by mistake, or twice: the numbers stop counting it, and the page says how many were left out that way.

A request written down here gets a card on the front page two weeks before its answer is due. One from the site gets its card from the clock on the desk while that runs. Where the law sets a cost for leaving a certified letter unanswered, the card and the request say from which day, and that any fee has to be paid first.

Business days skip weekends but not holidays, as [the desk's clocks](requests.md) do.

## Settings

Add `records` to the pack's `board.json`. An empty group is enough where the law pack has the lists:

```json
{
  "records": {
    "yearStarts": "01-01",
    "days": 90,
    "sources": { "disclosures": "Bylaws 8.2", "requests": "Bylaws 8.3" },
    "items": [
      { "id": "bylaws", "library": ["bylaws"] },
      {
        "id": "declaration",
        "group": "Governing documents",
        "label": "The declaration of covenants",
        "about": "The law leaves it out. The bylaws add it.",
        "citation": "Bylaws 8.2",
        "standing": true,
        "library": ["declaration"]
      }
    ],
    "leaveOut": ["reserve-study"]
  }
}
```

- `yearStarts`: the first day of the fiscal year, as month and day. Default: `01-01`. A year that starts on another day is named for both calendar years, such as 2027-28.
- `days`: calendar days after a fiscal year ends to give owners everything. Default: the law pack's. Set it when the community's own documents give less time.
- `sources`: where the community's own documents say the same or more, shown beside the law.
- `items`: things to add. One with the id of a law pack item changes that item, and needs only what's different.
  - `group`, `label`: the heading it goes under and its name. A new item needs both. `{this}` and `{last}` in a label turn into the fiscal year and the one before it.
  - `about`, `citation`, `link`: more about it, the rule that asks for it, and that rule's address.
  - `standing`: `true` for something that rarely changes, which gets the one-press button.
  - `from`: `budget`, `insurance` or `minutes`, for the help described above.
  - `library`: ids in `library.json` of the documents that are it.
- `leaveOut`: ids of law pack items that don't apply here.
- `ways`: takes the place of the law pack's ways to give it all to owners. Each has an `id`, a `label`, an optional `about`, and `tell` when owners have to be told where to look.

Without `records`, both pages are off. `npm run pack` names an item, a rule or a document id that doesn't fit.

## Law packs

`packs/law/<state>/records.json` holds what a state's law asks for, with a citation for each part:

- `disclosures`: the `days`, the `citation` and its `link`, the `items` and the `ways`, in the same form as in `board.json`
- `requests`: the `citation` and its `link`, a few `rules` in plain words, what follows when a `certified` letter has no answer after so many days, and the reasons to hold records back (`must` and `may`), each with its part of the section

The deadline for an answer is the clock `records-request` in the pack's `clocks.json`, so the desk and this page agree. A community in a state without `records.json` can still keep a yearly list of its own: give `board.json` the `items` and the `days`.

Laws change. Before a new year's list is used, check the sections it cites, and send a correction for everyone in that state.

## Where it's kept

What the board writes down lives in the records database (`migrations/0023_records.sql`), never in the pack or in git: `disclosure_items` (one row for each thing and year), `disclosure_years` (how a year's were given to owners) and `records_requests`. Each has the same history and stop when two people save at once as projects have, with its changes in `board_changes`. A request can be taken off the log (`archived`), and nothing is deleted.

The reading and saving is in `src/disclosures.ts` and `src/records.ts`, and the pages in `src/pages-records.ts`. The demo's samples, in `demo/records.ts`, are made up.
