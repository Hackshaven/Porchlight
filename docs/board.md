# The board room

The board room is a part of the staff desk, under `/desk/board/`, for the board's own work: the projects it is tracking, the dates it must not miss, the decisions it makes, and what directors say about the board room itself. It suits a board best when directors have tried it on their own work first, so it can carry [a note and a feedback box](#settings-boardjson) on every page until the board has settled on it.

Only staff signed in through Cloudflare Access can open it, like the rest of the desk. It takes a [role](accounts.md#roles) that opens the board room. Meetings with their packets, the manager's reports, money, and contracts are parts of their own, so a role can have the board room without them, or some of them without the board room. A [requests-only sign-in](requests.md#requests-only-sign-ins) can't open any of it. A read-only viewer token sees the pages without their forms.

## What it shows

- **What needs the board** is the first thing a director sees after signing in: [the desk's front page](accounts.md#the-front-page), at `/desk`. It has a card for each thing that needs attention, late first. The next board meeting within 45 days and how many projects come to it; projects due in the next two weeks or overdue (paused ones are left out); calendar deadlines in the next 30 days; request clocks due in the next two weeks; requests that have waited two days or more for a reply; one card for the contracts that need a look; a CD that comes due in the next 45 days; the yearly disclosures from 60 days before owners have to have them, and records requests to answer; and, once the board adds reports, months that haven't come, a new report to look over and packet summaries to check; draft minutes to check, and checked ones for the board to approve when it meets within two weeks. Then what waits outside the board room: applications to review, readers' notes and answers due for a check, and people who signed in and aren't linked to a home. With more than nine, the first six are cards and the others are lines. Below them: the open requests, what's coming up, what changed in the last week, open projects soonest first, and ideas that aren't built yet, if the pack lists any.
- **Projects** (`/desk/board/projects`): one row per project, filtered by owner and by active, paused, finished or archived. Each project page shows every column, the decisions that name it, and a history of every change: who, when, the old text and the new. Staff add, edit and archive projects there. Nothing is deleted. If someone else saved the same project while a form was open, the save stops and shows the latest version with what was typed, so no change is lost without a trace.
- **Calendar** (`/desk/board/calendar`): a month at a time, as a grid of weeks, with the projects due on days that have no meeting. Each day with something on it links to that day in the month's list below the grid. Meeting days have a bar across the top; on a phone, days show how many things they hold instead of their titles. `?month=2027-02` picks a month and `?view=list` shows every date ahead as one list, as before. A meeting's page (`/desk/board/meeting/<date>/<id>`, or `/desk/board/meeting/<date>` for the first meeting that day, or `/desk/board/meeting/next`) lists the projects due that day, other deadlines on the same day and the decisions recorded for it, with a form to record more. With a location in the pack, the month also shows each snow and hail day, and each has a page for what was billed ([climate.md](climate.md)).
- **Contracts** (`/desk/board/contracts`): a timeline of the vendor contracts, with each one's end date, notice deadline and price ([below](#contracts)).
- **Climate** (`/desk/board/climate`): what the local weather record means for budgets, contract dates and outdoor work. [climate.md](climate.md) covers it. It's on when the pack has a `weather.json`.
- **Decisions** (`/desk/board/decisions`): a running log of what the board decided, with the result, the vote, the project and where it's recorded. The minutes stay the official record. Removing a decision keeps the row, marked removed.
- **Minutes** (`/desk/board/minutes`): drafted by an AI from a recording's transcript or written by hand, checked by a person, then approved by the board. [minutes.md](minutes.md) covers them.
- **Your inbox** (`/desk/board/inbox`): forwarded email and recordings, private to each person until they file them with a project or a meeting ([minutes.md](minutes.md#your-inbox)).
- **Reports** (`/desk/board/reports`): the manager's monthly reports together: what stands out, the money month by month, and questions to ask. A meeting's page can also hold a one-page summary of its packet. [reports.md](reports.md) covers both. Reports are on when `board.json` has `reports`.
- **Money** (`/desk/board/money`): the budget against what was spent, what each home would pay next year ([dues.md](dues.md)), how long each reserve fund lasts, what the insurance covers and where the money is kept. [money.md](money.md) covers it. It's on with the reports.
- **Records** (`/desk/board/records`): what every owner has to get each year and where each thing stands, and a log of owners' requests to see records. [records.md](records.md) covers it. It's on when `board.json` has `records`.
- **AI agents** (`/desk/board/agents`): what people's own AI agents can read here, the switches for more, how to connect one, and what they have read, with a list to search ([agents.md](agents.md)). It's on when the deployment has an address for agents.
- **Feedback** (`/desk/board/feedback`): notes sent from the box at the top of each board page, with the page each came from. Staff mark them done.

A project shows up on a meeting's page when its due text holds the meeting's date, such as "Mar 4, 2027 meeting". The board room reads dates written as `2027-03-04`, `Mar 4, 2027` or `3/4/2027`; anything else stays as text and puts the project on no date.

## Contracts

The Contracts page answers what a new director asks first: what have we signed, when does it end, how do we get out of it, and what does it cost? It needs no settings.

- **A timeline** of the 18 months around today, one row for each thing the board pays for. A bar runs from a contract's start to its end, and a mark shows the last day to give notice. A contract whose end nobody knows has a dashed bar. One that runs until someone ends it fades out. One that ended too long ago to draw keeps its row, with the date.
- **A table** with the same dates and the prices, the soonest date to act on first. `/desk/board/contracts.csv` downloads it.
- **Price history** (`/desk/board/contracts/prices`): what each thing has cost from one contract to the next ([below](#price-history)).
- **What we don't have yet**: the signed copies, end dates, notice periods and prices that nobody has found, to ask the manager or the vendor for.
- **Needs a look**: a notice deadline in the next 60 days (even for a contract that hasn't started, but not once the same vendor's next one is signed), an end in the next 90 days with nothing signed to follow it, and a contract that ended with nothing newer. These are also one card on the front page.

Only the name of the service and the vendor are required. **Leave out what no document says.** It shows as unknown, and nothing is worked out from it: no notice deadline without both an end date and a number of days, and no yearly total from a price that varies.

- **Contracts with the same name follow each other.** Call this year's and next year's "Landscaping" and they share a row, and the page knows that something is lined up. "Add the one that comes next" on a contract's page starts a new one with the same vendor and terms. One that starts more than 45 days before the other ends runs beside it instead.
- **The last day to give notice** is the end date less the days of notice. For a contract that ends by itself there is nothing to stop, so none shows. A contract can still count days another way, such as from the day a letter arrives, so read it before you rely on the date.
- **A year's cost** is worked out from a monthly, quarterly or yearly price, or a price for a contract of a year or less.
- **Budget lines** are the numbers or names in the manager's financial report ([reports.md](reports.md)), so [the money pages](money.md#budget) set a contract beside what was budgeted and spent.

Staff add, change and archive contracts there, with the same history and the same stop when two people save at once as projects have. Contract dates don't go on the board calendar by themselves.

### Price history

Add the contracts from earlier years under the same names as today's, and the Price history page sets them side by side: when each price held, what it came to, and how much it changed from the last price known. A thing with two prices two years apart or more also gets a line for the whole time, such as "up 41%, or about 5.2% a year". The same table is on each contract's own page.

- **Prices are compared by the year.** A monthly price counts twelve times, and a price for a season counts once. Work billed by the hour has no yearly price, so put the rates in "About the price", in the same order every year, and they read down the page.
- **A price nobody has found shows as unknown.** The next one is then compared with the last price known, and the page says which.
- **Year of the price** is for a contract whose dates nobody knows but whose year is, such as a tree care program for 2025 or the returns for one tax year. It keeps the price in order without a made-up start or end. A later one for the same thing takes over from it when its own year or start arrives. The Contracts page counts a price for a whole job toward its own year's total and no later one. A price with neither a date nor a year goes last, and nothing is compared with it.
- **A higher price can be for more work.** The page can't tell, so say in "About the price" what was included.

An earlier contract that a newer one took over from asks for nothing. One with nothing newer under the same name does, because the page can't know that the work is over: archive it instead.

## Files

A project, a contract, a records request, each thing owners get each year, and each fund, piece of work, coverage and account on the money pages can hold documents in two ways:

- **Add files**: PDFs or photos, from a phone or a computer. The site keeps its own copy.
- **Links**, for something kept somewhere else, such as a shared drive. One on each line, with its name first ("Bid sheet: https://…").

A project or a date takes files when its columns in `board.json` include `links`. Files need the R2 bucket that [requests](requests.md#photos-and-pdfs) use, bound as `FILES`. Without it, these pages take links alone.

- **Who can open one**: whoever can open the page it's on, and nobody else. A file's address is under the page's own, so a [role](accounts.md#roles) without the money pages can't open a file kept there, and files with a records request that only the board sees stay with the board. Someone who can only look can open files and not change them. Owners can't open any, and neither can [people's own AI agents](agents.md): an agent isn't told a file's name.
- **What's accepted**: the same types and checks as [files with a request](requests.md#photos-and-pdfs). Up to 6 files and 30 MB at a time, 10 MB a file, 12 files a record. They don't count toward `UPLOAD_DAILY_LIMIT`. If one is refused, nothing is saved, what was typed comes back, and the page asks for the files again, because browsers let go of them.
- **Names**: a file keeps its own name, tidied. **Rename or remove** beside it changes that. PDFs only download.
- **Removing one deletes the stored copy**, and nothing brings it back. The page's history keeps the name, who removed it and when. The app's copy is for convenience: keep the original with the association's records.

The files on a contract, a records request or a year's disclosures are named in the page's spreadsheet. The projects spreadsheet leaves them out, because it can be brought back in.

## The board's spreadsheets

Most boards already keep a project tracker and a calendar of deadlines in spreadsheets. The board room takes them in and gives them back:

- **Bring in** (`/desk/board/import?kind=project` or `?kind=date`): in Google Sheets, choose File, Download, Comma-separated values, then choose that file or paste its text. The page first shows what would be added and what would change, field by field, and changes nothing until someone presses "Make these changes". Projects match by ID, or by name when a row has no ID; dates match by date and item. A project or date on the lists wins over an archived one with the same name. A row that could be two items, or that repeats another row, is left out and named, so nothing is guessed. A row cut short changes only the cells it has. Rows the board room already has but the file doesn't are left as they are. Every change from a file is recorded in the history as coming from the spreadsheet. If anyone changes the list between the preview and the button, nothing is brought in and the page shows the new preview.
- **Download** (`/desk/board/projects.csv`, `/desk/board/calendar.csv`): the same columns in the same order, ready to open in a spreadsheet. A cell that a spreadsheet would treat as a formula (starting with `=`, `+`, `-` or `@`) gets an apostrophe in front, so it opens as text.

- **Calendar files** (`/desk/board/calendar.ics`, `?only=meetings`, or `/desk/board/calendar/<id>.ics` for one date): an iCalendar file that Apple Calendar, Google Calendar and Outlook open. Every date, and every open project due on a day with no meeting, is an event with the item's other columns in its notes and a link back to its page here (behind the sign-in). A date with a time (below) is an event at that time; a meeting at a set time shows as busy. Everything else is an all-day event shown as free time. The file names the community's time zone (`community.timeZone`), and times in it are in UTC, so each calendar app shows them in its own time zone with summer time worked out. A file is a copy as of the day it's downloaded. Each event keeps the same UID every time, so a calendar that already has an event updates it when a newer file is opened, rather than adding it twice, though that depends on the calendar app. Don't import a file into a calendar that already holds the same dates under other IDs: they would show twice. To keep a calendar app up to date instead, use a live calendar link (below), where the deployment turns them on.

So a board can keep both for a while: edit in the board room and download for whoever still reads the spreadsheet, or keep editing the spreadsheet and bring it in again before a meeting.

## Live calendar links

A live link is a secret address that Apple Calendar, Google Calendar or Outlook subscribes to, so the board calendar stays up to date there. Staff make one per person on `/desk/board/calendar/links` (linked from the calendar's "Add to your calendar" card), choosing everything or board meetings only. The page shows the new link once, with an "Open in Apple Calendar" button (a `webcal:` link) and how to add it to Google Calendar and Outlook. Only a hash of each link's secret is stored, so a lost link is turned off and a new one made. A link works only while the person who made it can open the board room. The list shows whose each link is, who made it, when it was last checked and who turned it off.

Calendar apps can't sign in, so the address itself is the key: anyone who has a link sees the calendar's dates and notes until it's turned off. The file is the same as the "Everything" or "Board meetings only" download, with a hint to check every hour. Apple Calendar lets each person choose how often it checks. Google Calendar picks its own schedule, usually within a day.

Live links are off unless the deployment turns them on, in three steps:

1. Keep the secret addresses out of the Worker's logs. With Workers Logs on (`"observability": { "enabled": true }`), Cloudflare writes one invocation log per request with the full URL, and its redaction rules may not catch a secret in the path. Turn those off and keep the app's own logs, which never include the secret: `"observability": { "enabled": true, "logs": { "invocation_logs": false } }` ([Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/#invocation-logs)). Do this in the same change as step 3, or before it.
2. In Cloudflare Zero Trust, edit the Access application in front of the site, go to **Destinations**, **Manage public paths**, and add `/feed/board/*`. Requests for that path then skip the sign-in. Everything else stays behind it.
3. Set the variable `CALENDAR_FEEDS` to `on` in `wrangler.jsonc` (`"vars": { "CALENDAR_FEEDS": "on" }`).

Steps 2 and 3 can happen in either order.

Without the variable, `/feed/board/` and the links page are not found, even if Access lets the request through. Without the public path, calendar apps get the Access sign-in page instead of the calendar.

## Settings: board.json

The board room is on when the community pack has a `board.json`. Every part of it is optional:

```json
{
  "prototype": "We're trying this out. Tell us what would make it useful.",
  "projects": {
    "columns": [
      { "key": "id", "label": "ID" },
      { "key": "title", "label": "Project" },
      { "key": "vendor", "label": "Vendor" },
      { "key": "owner", "label": "Lead" },
      { "key": "status", "label": "Status", "choices": ["Open", "In progress", "On hold", "Tabled", "Done", "Closed"] },
      { "key": "next", "label": "Next step", "long": true },
      { "key": "due", "label": "Due" },
      { "key": "updated", "label": "Updated" },
      { "key": "links", "label": "Links", "long": true }
    ],
    "waiting": ["On hold", "Tabled"],
    "done": ["Done", "Closed"]
  },
  "calendar": {
    "columns": [
      { "key": "date", "label": "Date" },
      { "key": "day", "label": "Weekday" },
      { "key": "time", "label": "Time" },
      { "key": "title", "label": "What" },
      { "key": "place", "label": "Place" },
      { "key": "category", "label": "Kind", "choices": ["Board meeting", "Deadline"] },
      { "key": "note", "label": "Notes", "long": true, "more": true },
      { "key": "owner", "label": "Lead", "choices": [] },
      { "key": "reminder", "label": "Reminder", "skip": true }
    ],
    "meetings": ["Board meeting"]
  },
  "coming": [
    { "id": "votes", "title": "Votes between meetings", "text": "A place for directors to vote by email and keep the record." }
  ]
}
```

- `prototype`: a note shown at the top of every board page and of the front page for the board, marked "Trying it out", with a box for feedback. Leave it out once the board has settled on the board room.
- `columns`: the spreadsheet's headings, in its order. `label` is the heading as written; imports match it (ignoring case and extra spaces) and downloads write it. `key` says what the column holds:
  - projects: `id`, `title` (required), `owner`, `status`, `next`, `due`, `links` and `updated` (the date a project last changed, filled in by the board room)
  - calendar: `date` and `title` (both required), `day` (the weekday, filled in), `time`, `place`, `category`, `owner`, `note` and `source`. `time` is a time of day in the community's time zone, such as "6 PM", "6:30 PM", "18:00" or "6 to 8 PM"; without an end, it lasts an hour. A date with an empty `time` (or no `time` column) uses a time written in its title, such as "Board meeting (6 PM, online)", and otherwise lasts all day. The form has a start and an end to pick, and a spreadsheet with a time that can't be read is refused.
  - any other key, such as `vendor` or `amount`, is kept as plain text.

  `choices` makes a column's box a menu, so the same thing is always written the same way and the list can be sorted. The menu offers these values in this order, then any others already in use, then "Something else" for a new one. A choice can have its own words: `{ "value": "14", "label": "2 weeks" }`. An empty list (`[]`) offers what's in use, which suits people's names. Spreadsheets aren't held to the menu. `more` puts a column under **More details** on the form.

  `long` makes a column a paragraph instead of one line. `skip` leaves a column out of imports and downloads, for one a spreadsheet formula fills in. Without `columns`, projects use ID, Project, Owner, Status, Next step, Due, Documents, and the calendar uses Date, Time, Item, Category, Lead, Notes, Source.
- `waiting` and `done`: statuses that mean a project is paused or finished. Any other status counts as active. Defaults: on hold, paused, waiting, tabled, deferred; done, closed, complete, completed, finished, cancelled, canceled.
- `meetings`: calendar categories that mean a board meeting. Default: Meeting and Meetings. **Add a meeting** asks only for the day, the time, the place and a name, and sets the first of these as the category.
- `reports`: turns on the Reports and [Money](money.md) pages and says when the manager's reports are expected ([reports.md](reports.md#turning-it-on)).
- `minutes`: which decisions the minutes have to record with each director's vote by name ([minutes.md](minutes.md#votes-by-name)).
- `records`: turns on the Records pages, with what the community's own documents add to the law pack's list ([records.md](records.md#settings)).
- `coming`: ideas that aren't built yet, each shown on the front page with a link to say whether it would help. Without it, the front page has no ideas.

`links` turns each `https://` address into a link, named by the words before it on the same line ("Bid sheet: https://…").

## Records

Projects, dates, contracts, reserve funds, decisions and feedback live in the records database (`migrations/0006_board.sql`, `migrations/0019_contracts.sql`, `migrations/0021_money.sql`, `migrations/0039_dues.sql`), never in the pack or in git, because they hold names, amounts and the board's working notes. `board.json` holds only the column headings and lists of words.

The tables are `board_items` (projects and dates, with columns a community adds kept as JSON in `fields`), `board_contracts` (one row per contract, empty where something isn't known), `board_changes` (one row per changed field of any of them), `board_decisions` and `feedback`. `board_files` (`migrations/0035_board_files.sql`) has one row for each [file](#files), with its name and where its copy is in the bucket. A removed one keeps its row. [money.md](money.md#records) lists the tables of the money pages, and [records.md](records.md#where-its-kept) those of the records pages. Live calendar links are in `calendar_feeds` (`migrations/0008_calendar_feeds.sql`): whose each link is, its settings and a hash of its secret, never the secret. [minutes.md](minutes.md#records) lists the tables for the inbox and the minutes.
