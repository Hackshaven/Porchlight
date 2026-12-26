# Help and the tours

A short tour for each kind of person, and a Help page with the steps for what people come to do. Every community gets them with nothing to set up.

## Who gets which tour

| Tour | Who it's for | Where it starts | What it shows |
| --- | --- | --- | --- |
| Around the site | Anyone, with no sign-in | The home page | Finding an answer, who fixes what, asking the AI helper, asking before a change to a home, sending a request, the 3D map when anyone can open it, and the calendar |
| Your home | Someone who has signed in | `/me` | Their home, or how to link one, then their requests, neighbor cards, details, dues and signing out |
| The staff desk | Anyone with access to the desk | The page they land on | Only the parts their role opens. A director sees the board's work, a manager sees the board's questions first, and someone with one part gets that part |

A tour shows only what the community has turned on: with no map or calendar, there is nothing about them. With no AI, the steps for minutes and packets are the ones for writing them by hand. Someone whose role can only look is told what they can read, and not to press buttons they don't have.

**The welcome** is a band at the top of the page where a tour starts. It shows on a first visit, and goes away once the person starts the tour or presses **Not now**. A browser that has been to the staff desk or to someone's own page isn't new, so it doesn't get the welcome on the home page.

**Help** is at the top of every page, in the menus and at the foot. `/help` is open to anyone. `/desk/help` has the steps for each part of the desk that the person's role opens, and **Help with this page** goes to the right part of it. Both offer the tours again.

## How it looks

The tours take their look from the pack, with nothing to add:

- the AI helper's picture (`community.assistant.avatar`) says each step, or the logo when there isn't one
- the line that shows how far along someone is follows `theme.divider`: a fence with a post for each step, or a row of trees
- the colors are the theme's, in light and dark

## How it works

A tour runs on the site's real pages, with no script. The step is in the address, as in `/explorer?tour=site.fixes`. The server adds the panel and puts a ring around the thing the step is about. A step that isn't on the person's own tour is ignored, and so is one on another page, so an address someone made up shows the plain page.

The panel comes before the page in the HTML, so the Tab key and a screen reader get to it first, and it's shown along the bottom of the window. In a very short window it sits above the page instead.

**Doing what a step says doesn't end the tour.** Tapping a part of the picture, asking the helper or sending a form leaves the panel where it was. On any other page, such as the answers to a search, a slim panel says to look around, with **Next** to go on and **Back** to the step. The staff tour waits only on the staff desk, and the others only outside it. **End the tour** goes to the same page with `?tour=off`, which forgets the tour and leads back to the plain address.

Two cookies do this, and neither holds anything about the person. `__Host-tour` holds the step someone is at, such as `site.fixes`, for half an hour. It's gone once they finish or end the tour. `__Host-toured` keeps the names of the tours a browser has started or turned down, for a year, so the welcome doesn't come back. It's set only when they start a tour or press **Not now**.

## Changing the words

Every word is in `src/help-words.ts`, apart from the headings of the Help pages in `src/pages-help.ts`.

- **A step** is a `Stop`: its page, a title, one or two short sentences, and `ring`, which finds the opening tag of the thing it's about. The staff tour also says whether a step is one of the main ones. When a role opens more than six parts, only those show, because a long tour is a chore.
- **A how-to** has a title that starts with a verb, and up to six steps. Staff how-tos are listed by area, and `level: 'change'` keeps one from people who can only look.
- **A new page** for residents or staff needs a how-to, and a step if it's something a newcomer should see on the first day.

Put the names of buttons in **bold**, exactly as the page has them. `test/help.test.ts` opens the made-up community's pages and fails if a button with that name isn't on one, so renaming a button means changing its how-to too.

## Plain words

The same test checks how the words read:

- 18 words in a sentence at most
- a reading level under fifth grade
- none of the office words in `test/helpers/plain.ts`, such as "submit", "utilize" and "prior to"

A program can't tell whether something is clear. Read a new step out loud, or better, hand it to someone who has never seen the page. To check other words, call `notPlain` from the same file.
