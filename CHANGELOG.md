# Changes

What each version of Porchlight changes, newest first, and whether there is anything to do by hand. [docs/running.md](docs/running.md#updating-porchlight) says how to update a site and how to go back.

**How versions are numbered.** The last number goes up for fixes. The middle one goes up for new features, which may add tables to the database: an update adds them by itself, and older code still runs with them there. The first goes up only when a community has something to do by hand, such as changing its pack or a setting. That version's notes start with **To do**.

## Unreleased

- **The board's questions, first on the manager's page**: when the manager signs in, the questions the board has sent and still waits on are at the top of the front page, the longest wait first. The manager answers there, in words or with files, and the board says whether that settles it. Questions the board hasn't sent, and what it wrote down about an answer, stay with the board ([docs/reports.md](docs/reports.md#the-managers-side)). **Before you update:** anyone whose role opens the manager's reports but not contracts will see the questions already marked as sent.
- **Light and dark**: pages follow the visitor's phone or computer, and a button in the header and the menus switches between the two and remembers it in that browser. The header, headings and footer keep their colors and pictures, and printed pages stay light. It takes no script. It's off until a pack has a second set of colors in `theme.dark` ([docs/pack-format.md](docs/pack-format.md#light-and-dark)).
- **Neighbor cards and Lend a hand**: people who want to can share a card with a first name, what they enjoy and a barn quilt in place of a photo, ask for or offer small favors, and write to each other through the site without giving out an email address. Only signed-in people linked to a home see any of it. Anyone can report a card, a line, a post or a conversation, and a new page on the staff desk, **Cards to check**, is for a volunteer who can have that and nothing else. It's off until a pack has `neighbors` in `community.json` ([docs/neighbors.md](docs/neighbors.md)). Migration 0032 adds its tables, which stay empty while it's off.
- **Mark as spam**: staff can clear a junk request off the desk with one press. The lists, the counts, the deadlines and the map leave it out, the sender gets no email, and one press puts it back with the deadline it always had. A Spam tab lists what was marked ([docs/requests.md](docs/requests.md#marking-spam)).
- **The weather on the home page**: the temperature, sky and wind from the nearest airport, and a banner that matches: the sun or the real moon, clouds, rain, snow, fog, wind and lightning, with pictures of the community's own for some days of the year. It stands still for people who asked for less motion, everyone else can pause it, and the fun stops while a severe alert is on. It's off until a pack names a station, and the banner stays as it is until a pack gives it layers ([docs/banner.md](docs/banner.md)).
- **Measuring on the 3D map**: tap two spots for a distance, how much higher one end is, and the slope. Tap three corners or more for an area, the length around it, and how much mulch or rock covers it. A tap on a roof gives its height ([docs/map.md](docs/map.md#getting-around)).
- **The management company can do its part of the packet**: the board room is now five parts that a role can open one by one, so the Community manager role adds the monthly reports and the meeting packets and looks at the budget, reserves and insurance. The board's draft questions, contracts, minutes, projects and notes stay closed to it. Other roles open what they did before. If someone already has the Community manager role, it stays at requests until an administrator opens more ([docs/accounts.md](docs/accounts.md#roles)).
- **One menu**: the staff desk's menu now lists every page, the board room's included, in groups, and the board room's second menu is gone. It runs down the side in a wide window. On a phone, the staff desk and the residents' pages both have one **Menu** button, so nothing runs off the side of the screen. Who is signed in and **Sign out** moved into the menu, and the board room's trial note takes one line ([docs/accounts.md](docs/accounts.md#getting-to-the-desk)).
- **A front page that starts with what needs you**: signing in to the staff desk now opens on what waits, late first, instead of the list of requests. A director sees what needs the board. A manager sees what needs them: requests to answer, reports that are due and meetings without a packet. The open requests and the dates ahead are below. Each person sees only what their role opens, and someone with one part of the desk goes straight to it. The list of requests moved to `/desk/requests`, and links to `/desk/board` and to the closed requests lead to the right place ([docs/accounts.md](docs/accounts.md#the-front-page)).
- **Moving to another address**: a site can move, such as from `app.example.org` to `example.org`, and its old addresses forward to the same page at the new one. Calendars people follow and copies of the AI helper keep working where they are. It's off until a site sets `OLD_HOSTS` ([docs/running.md](docs/running.md#moving-to-another-address)).
- **A missing page helps**: an address the site doesn't have now gets a search box for the questions and links to the pages people want most.
- **A map for everyone**: places such as mailboxes, guest parking and the dog park get their own pins, cards and links, with directions in Google Maps or Apple Maps, and `/map?at=dog-park` opens the map at one. Staff can put an announcement or a date on the map: an event, maintenance, or parking that has been plowed. Its pin goes away by itself ([docs/map.md](docs/map.md#places-directions-and-news), [docs/news.md](docs/news.md#on-the-map)).
- **More of the map can stay with the board**: a tree list, a line about what the map gets wrong, and what a small structure's card says about costs can each have their own audience, and the browser is never sent what a person may not see. "Your own layer", for opening a file on the map, is on the desk's map only.
- **Sign out everywhere**: on Your home, one button signs a person out on every phone and computer. Staff can do it for someone who lost a phone, from the person's page on the desk. Signing in again in the same browser also ends the session that was there ([docs/signin.md](docs/signin.md#how-signing-in-works)).
- **Sign-in limits that hold up on a busy day**: codes last 10 minutes instead of 15, and an address has a daily limit on emails and on wrong codes. The link in the email always works, so nobody can lock someone else out. People who have signed in before keep a share of the site's hourly emails ([docs/signin.md](docs/signin.md#limits)).
- **Files and forwarded email are read more carefully**: the check on PDFs opens more of the ways a PDF can be packed, and one it can't open is turned away with what to do instead. An email with odd HTML takes no longer to read than a tidy one. A form with files is read only once its sender is under the limit.
- **`https` from the app too**: a visit over plain `http` is sent to `https` by the app itself, even where Cloudflare's setting for it is off. Working on your own computer still needs no `https`.
- **The log says when the desk turns someone away**, with the part of the desk and the reason, and never who it was ([docs/security.md](docs/security.md#what-the-log-says)).
- **A security guide**: [docs/security.md](docs/security.md) has the settings to turn on, the limits on signing in, how soon to fix a weak package, and what to do if records may have gotten out.
- **For people who work on the code**: [CONTRIBUTING.md](CONTRIBUTING.md), and a type check on every change (`npm run types`). The check for a community's private details reads merges, file names and binary files too. The steps GitHub runs are pinned to exact versions, in the starter folder as well.
- **Backups work on Windows**: `npm run backup` stopped with an error there, and Git could change the line endings of the scripts so they didn't start. A new settings folder keeps them right. For one you already have, copy [starter/.gitattributes](starter/.gitattributes) into it.
- The arrow on lines that fold open is drawn right again on the reports, packet, minutes and review pages, where an older plus sign sat on top of it.

Migration 0028 changes the roles and adds no table. Migration 0029 adds two columns to `announcements` and to `public_dates`. Migration 0030 adds two columns to `requests`. Migration 0031 adds four columns to `board_questions` and one to `board_question_files`.

**To do:** nothing.

## [1.0.0]

The first release. Everything the [README](README.md#what-it-does) lists is in it.

New since the last commit before it, for anyone already running Porchlight from `main`:

- **A setup guide and a running guide**: [docs/setup.md](docs/setup.md) goes from nothing to a working site, and [docs/running.md](docs/running.md) covers updates, backups, people coming and going, and what to do when something breaks. `npm run new-community` makes a community's private settings folder.
- **Accounts and roles**: at `/desk/accounts`, administrators add people to the staff desk, give each a role, and take the access away again. A role says which parts of the desk someone can look at or change. There are five to start with, for administrators, directors, a manager, a review committee and someone who only looks, and a board can change them or add its own. The site can also keep Cloudflare's sign-in list in step, with a key for that one list ([docs/accounts.md](docs/accounts.md)).
- **A staff menu, and a way in**: every page of the staff desk has one menu with the parts your role opens. The foot of every public page has a **Board and manager sign-in** link, and **Your home** has a button for people with access ([docs/accounts.md](docs/accounts.md#getting-to-the-desk)).
- **An AI's suggestions for a request**: on the desk, staff can ask the AI how to sort a request and for a draft reply with its sources. A person saves the sorting and posts the reply. It needs Workers AI, and the forms that send a request then say that staff can ask an AI about it ([docs/requests.md](docs/requests.md#an-ais-suggestions)).
- **The AI helper in people's own AI apps**: the Ask page can offer the helper as a download for Claude, ChatGPT and Gemini, with the steps for each. Porchlight has the guides, your pack fills them in, and a few notes of your own add the rest. The download always has today's published answers, and an older copy says when there is a newer one ([docs/ask.md](docs/ask.md#the-helper-in-peoples-own-ai-apps)).
- **News and dates**: staff write announcements that show on the home page on the days they choose. A residents' calendar lists meetings and other dates, and people can follow it in Apple Calendar, Google Calendar or Outlook. The board's own calendar stays private: a meeting shows only when someone picks it. The home page can also show weather alerts from the National Weather Service ([docs/news.md](docs/news.md)).
- **An easier 3D map**: drag to move, pinch or scroll to zoom, twist or right-drag to turn, and double-tap to go to a spot. The map turns around what you picked and can't be lost off the screen. **Walk** shows the neighborhood from the ground, at eye level ([docs/map.md](docs/map.md)).
- **Sorting**: staff can change what a request is about, how soon it needs attention and which part of the house it concerns, with or without an AI. A request sorted as something else can't go on the records log.
- **Backups**: `npm run backup` copies the records, photos and PDFs to your own computer.
- **Any state**: `lawPack` in `community.json` can be left out, so a community in a state with no law pack can run Porchlight. A `lawPack` that isn't in `packs/law` now stops the build instead of being passed over.
- **No "Who fixes this?" without `maintenance.json`**: the page, its menu item and its tile on the home page are gone when there is nothing to show.
- **An icon for browser tabs and phone home screens**, from the pack's logo and, if there is one, `theme.art.icon`.
- The manager's name, email and phone are at the foot of every page, and phone numbers in the emergency text can be tapped to call.
- **The demo shows where photos and PDFs go**: forms in the public demo have the box for files, switched off with a note. Sites are unchanged.
- A link to the request form can also fill in the place and how soon ([docs/requests.md](docs/requests.md#how-it-works)). The helper uses it.
- Headings that fold open have an arrow again, and links that look like buttons keep their text color under the pointer.
- **Accessibility**: every page in the demo is checked against WCAG 2.2 A and AA on every pull request, at two screen sizes. Fixed what that found: tables that scroll can be reached from the keyboard, the menu, calendar and map are named for screen readers, and links in the demo's package list are bigger.
- **The version** a site runs is at the foot of every staff page.
- Browsers are told to use only `https` for the site (`Strict-Transport-Security`, one year).

Migration 0025 adds one table, for the suggestions. Migration 0026 adds two, for the announcements and the residents' dates. Migration 0027 adds three, for accounts and roles.

**To do:** nothing, if your pack has a `lawPack` that exists. Everyone in `STAFF_EMAILS` and `REQUEST_STAFF_EMAILS` keeps what they had. Four new things are off until you turn them on:

- Cloudflare's sign-in list, kept in step by the site: make the key in [docs/accounts.md](docs/accounts.md#letting-the-site-keep-the-sign-in-list)
- the helper as a download: add `assistant.skill` to `community.json`
- the residents' calendar: add `calendar` to `community.json`, and if the site is behind a sign-in, let `/calendar.ics` through so calendar apps can read it
- weather alerts: add `"alerts": true` to `weather.json`

[1.0.0]: https://github.com/hackshaven/porchlight/releases/tag/v1.0.0
