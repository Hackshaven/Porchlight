# Community pack format

A community pack is a folder of plain files. `scripts/build-pack.ts` validates it and bundles it into the Worker. `packs/demo/` is a complete example, and `npm run new-community` starts a new one ([setup.md](setup.md)).

| File | Required | What it holds |
| --- | --- | --- |
| `community.json` | yes | Name, place, home types, contacts, clocks, disclaimer, custom pages |
| `theme.json` | yes | Colors and fonts |
| `maintenance.json` | no | Who looks after each part of a home, per home type (drives "Who fixes this?") |
| `paint.json` | no | Approved colors and the color for each part of each building group |
| `timeline.json` | no | History entries for the timeline block |
| `faq.md` | no | The first questions and answers, each with its topic, tags, search words and sources. Staff edit them on the desk after that (see [answers.md](answers.md)) |
| `pages/*.md` | no | Custom pages listed in `community.json` |
| `skill/` | no | Notes only this community needs, for the AI helper in people's own AI apps ([ask.md](ask.md#the-helper-in-peoples-own-ai-apps)) |
| `skill-board/` | no | Notes on how your board works, for the guide an AI agent gets when it's signed in to the board room ([agents.md](agents.md#the-guide-to-board-work)) |
| `library.json` | no | Public documents for the Documents page and its cited search (text goes to the records database, see below) |
| `forms.json` | no | Forms people fill in online, such as an exterior change request, an RSVP or a poll (see [forms.md](forms.md)) |
| `reviews.json` | no | Turns on the review screen for architectural requests: what an application needs, the rules to check for each kind of change, and what every decision letter says (see [reviews.md](reviews.md)) |
| `logo.svg` | no | Square mark shown beside the name in the header (served at `/logo.svg`) |
| `hero.svg` | no | Wide artwork along the bottom of the home page banner (served at `/hero.svg`) |
| `art/` | no | Pictures named in `theme.json`, `maintenance.json`, `timeline.json`, `community.json` or a custom page (see [Pictures](#pictures)) |
| `fonts/` | no | Fonts named in `theme.json`, each with its license (see [Fonts](#fonts)) |
| `board.json` | no | Turns on the board room on the staff desk, with the columns of the board's project tracker and calendar (see [board.md](board.md)) and when the manager's reports are expected, which also turns on the money pages (see [reports.md](reports.md) and [money.md](money.md)). It can also turn on the yearly disclosures and the records request log (see [records.md](records.md)) |
| `weather.json` | no | The community's location and snow agreements. Puts snow and hail days on the board calendar and adds a climate page, both filled from public records (see [climate.md](climate.md)). It can also show weather alerts on the home page (see [news.md](news.md#weather-alerts)) and the weather now (see [banner.md](banner.md)). Needs `board.json` |
| `safety.json` | no | The county's emergency posts on the home page, the community's own line under a weather alert, and the page that says who to call (see [safety.md](safety.md)) |
| `property.json` | no | Each home's account number with the county. Puts links to the county's record on the board's map, and adds a page of recorded sales to the money pages (see [property.md](property.md)). Sales need `reports` in `board.json` |
| `map/` | no | A 3D map of the community's land, homes, trees and more, with layers that can be for everyone, residents or the board (see [map.md](map.md)) |

## community.json

```json
{
  "id": "maple-commons",
  "name": "Maple Commons Owners Association",
  "shortName": "Maple Commons",
  "place": "Example City, Colorado",
  "lawPack": "us-co",
  "homeTypes": [{ "id": "rowhome", "label": "Rowhome" }],
  "contacts": {
    "manager": { "name": "…", "org": "…", "email": "…", "phone": "…", "note": "…" },
    "portal": { "name": "Owner portal", "url": "https://…", "note": "…" },
    "emergency": "What to do after calling 911."
  },
  "clocks": { "architecturalDecisionDays": 45 },
  "disclaimer": "An informal guide. The governing documents and state law control.",
  "pages": [{ "slug": "our-story", "title": "Our story", "file": "pages/our-story.md", "intro": "How the neighborhood began." }],
  "assistant": { "name": "Acorn", "intro": "Ask about our rules and documents." },
  "signIn": { "intro": "Owners and residents can sign in to follow their requests." },
  "calendar": { "intro": "Owners are welcome at every board meeting." },
  "privacy": { "caretaker": "a volunteer on the board" },
  "neighbors": {},
  "visits": {},
  "mail": { "domain": "example.org", "offices": [{ "id": "secretary", "name": "Secretary" }] },
  "porch": {
    "tagline": "A made-up neighborhood for trying Porchlight",
    "quickLinks": [{ "label": "When can bins go out?", "href": "/faq?q=bins" }]
  }
}
```

`porch` is optional. `tagline` is the small line above the home page heading (it defaults to `place`). `quickLinks` are the suggested questions a new site starts with, as buttons under the box on the home page. Each `href` is a path on the site or an `https://` address. Staff can change them on the desk, and from their first change on, the site uses the desk's list and not this one ([answers.md](answers.md#suggested-questions-on-the-home-page)).

`assistant` is optional. It turns the box at the top of the home page into one for questions, and adds the Ask page (`/ask`), where an AI helper with this `name` answers them from the document library and cites each passage. It needs a `library.json` and a Workers AI binding; see [ask.md](ask.md). `intro` replaces the first line of that page. `"skill": { "version": "2027-01-15" }` also offers the helper as a download for people's own AI apps, filled in from the pack and from any notes in its `skill/` folder. Change the version when a change is worth a new copy. See [ask.md](ask.md#the-helper-in-peoples-own-ai-apps).

`signIn` is optional. It turns on resident sign-in by emailed code and the "Your home" page (`/me`), and adds a **Your home** link to the header. `{}` is enough; `intro` replaces the first paragraph of the sign-in page (400 characters at most). It needs the records database and an email binding; see [signin.md](signin.md).

`calendar` is optional. It turns on the residents' calendar (`/calendar`), its menu item and home page tile, and the address calendar apps can follow. `{}` is enough; `intro` replaces the line under the page's heading (400 characters at most, links allowed). Staff choose the dates on the desk; see [news.md](news.md).

`pages` are pages of your own, such as a history. Each needs a `slug` for its address (`/p/our-story`), a `title` and a Markdown `file`; `intro` is the line under the title. They go in the menu and on the home page. With `"footer": true`, a page is linked at the foot of every page instead, which suits one that people look for now and then, such as "About this site".

`privacy` is optional. It turns on the "Your privacy" page (`/privacy`), which says what the site does with what people send. The site writes that part from what is turned on. `{}` is enough; the fields say who reads requests, who looks after the site, how long things are kept, who to ask and when the board adopted the page. `file` puts your own words there. Read [privacy.md](privacy.md#before-you-publish-it) before owners see it.

`neighbors` is optional. It turns on neighbor cards, Lend a hand and messages between neighbors (`/neighbors`), for people signed in and linked to a home, so it needs `signIn`. `{}` is enough; `intro` replaces the line under the page's heading (200 characters at most), and `quilts` the colors of the barn quilts that stand in for photos. Decide who looks at reports first: [neighbors.md](neighbors.md#before-you-turn-it-on). `neighborsTrial`, in its place, shows it only to people whose role opens Neighbor cards ([trying it first](neighbors.md#trying-it-first)).

`visits` is optional. It counts how many people use the site and what they open, for a page on the staff desk (`/desk/visits`), with no cookies and no scripts. Staff are counted by name, so tell them first: [visits.md](visits.md#turning-it-on). `{}` is all there is to it.

`mail` is optional. It sets up shared email addresses for the board, such as `secretary@example.org`. `domain` is what comes after the @, and each office has an `id` (what comes before it) and a `name`. Who holds each one is chosen on the site, never here. It takes a few steps in Cloudflare too: [mail.md](mail.md#turning-it-on).

`lawPack` is optional. It names a folder under `packs/law/`, which supplies legal clocks such as records-request deadlines, what owners have to get each year ([records.md](records.md#law-packs)), and what an association can't refuse ([reviews.md](reviews.md)). Leave it out if there isn't one for your state: [setup.md](setup.md#9-if-your-state-isnt-there-yet) says what works without it.

## theme.json

Ten colors as `#rrggbb` (`brand`, `onBrand`, `surface`, `raised`, `ink`, `inkMuted`, `accent`, `line`, `tint`, `warmTint`) and two font stacks (`display`, `body`), which can name [fonts of your own](#fonts). Check that text colors meet WCAG AA contrast on their backgrounds.

Two more colors are optional. `header` is the background of the site header and the page headings; match it to the top edge of your banner art (it defaults to `brand`). `highlight` marks the chosen spot on a building picture; it is never used for text, so it can be a light color such as a gold (it defaults to `accent`).

`divider` set to `"rails"` separates page sections with two thin lines in the `line` color, like a two-rail fence. `"row"` draws a short row of dots with one in the `accent` color, like one red tree in an orchard. Leave it out for plain space.

### Fonts

Without anything more, pages use the fonts a visitor's device has. To use others, keep them in the pack's `fonts/` folder, and the site serves them itself:

```json
"fonts": {
  "display": "Sansita, Georgia, serif",
  "body": "system-ui, sans-serif",
  "files": [
    { "family": "Sansita", "weight": "700", "file": "fonts/sansita-700-latin.woff2", "range": "U+0000-00FF" }
  ]
}
```

You don't have to write `files` by hand. Pick a font on [Google Fonts](https://fonts.google.com/), copy the address of its stylesheet from **Get embed code**, and run this in the Porchlight folder. It downloads the files into the pack and lists them:

```sh
PACK_DIR=../my-settings/pack npm run fonts -- "https://fonts.googleapis.com/css2?family=Sansita:wght@700&display=swap"
```

Then put the font's license in the same folder. Its page on Google Fonts has it.

- `weight` is one weight, or two for a font that holds every weight between, such as `"400 700"`. `style` is `"italic"` or left out.
- `range` is the letters in the file, so a browser gets only the files a page needs.
- Files are WOFF2, 300 KB at most.

`googleFontsCss` still works in place of `files`: it is the address of Google's stylesheet. But then every visitor's browser asks Google for the fonts, which tells Google the visitor's internet address. To move off it, run `npm run fonts` with no address.

### Pictures in the theme

`art` names optional pictures from the pack folder:

```json
"art": {
  "logoLarge": { "file": "art/logo-with-name.png", "alt": "Maple Commons" },
  "homeBanner": { "file": "art/banner.png", "focus": "25% 50%" },
  "pageBanner": { "file": "art/banner.png", "focus": "30% 25%" },
  "footer": { "file": "art/skyline.png" }
}
```

- `logoLarge`: the full logo with the name, shown large at the top of the home page. Use a transparent background and make it at least 64 px tall on a phone (about 350 px wide for a 4:1 logo).
- `homeBanner`: wide art along the bottom of the home page banner, in place of `hero.svg`. Its top edge should be the `header` color so it blends in. On phones it is cropped to 190 px tall; `focus` (a CSS `object-position`) says which part stays in view. For taller art, `rise` (1 to 40) lets it reach up behind the text on wide screens, by that percent of its width, and never by more than its height. Then keep the left side of the picture calm, because the text sits on it, and phones show 240 px of it. `weather` gives the banner layers, so it can show the weather, the hour and some days of the year: [banner.md](banner.md).
- `pageBanner`: a strip along the bottom of the heading on the inner pages, cropped to 150 px (96 px on phones). It can be the same file as `homeBanner` with a different `focus`.
- `footer`: art that rises into the footer, such as a skyline. Its bottom edge should be the `brand` color.

### Light and dark

`dark` is optional. With it, every page has a light and a dark version. A page follows the visitor's phone or computer, and a button in the header and the menus switches it:

```json
"dark": {
  "colors": {
    "brand": "#a9cbf0",
    "onBrand": "#10233d",
    "surface": "#101a28",
    "raised": "#1a2738",
    "ink": "#eef3f9",
    "inkMuted": "#b0bfcf",
    "accent": "#ff9d86",
    "line": "#43546a",
    "tint": "#1f3550",
    "warmTint": "#463313",
    "highlight": "#f7a823"
  },
  "art": { "art/same-hill.svg": "art/same-hill-dark.svg" }
}
```

- `colors`: the same ten colors for a dark page, and `highlight` if you use it. Here `brand` is for headings and buttons on a dark background, so it's a light version of your color, and `onBrand` is the dark lettering on those buttons. `npm run pack` stops if text would be hard to read (under 4.5 to 1).
- `art`: pictures that need another version on a dark page, such as one with dark lettering and no background of its own. Name the usual file, then the other one. Most pictures don't need it.

The site header, the page headings and the footer look the same in both, because your banner and footer art is drawn for them. Printed pages are always light.

A visitor's choice is kept for a year in a cookie in that browser (`__Host-look`), which holds the word `light` or `dark` and nothing else. Choosing what the device is already set to removes it, and pages follow the device again. The button loads the page again, so on a page with a form to fill in it says that first. With `dark`, browsers are told not to keep pages (`cache-control: no-store`), so the Back button never shows one in the look someone just left.

## maintenance.json

```json
{
  "source": "the Design Guidelines maintenance chart",
  "parts": [
    {
      "id": "roof",
      "label": "Roof",
      "words": ["shingles"],
      "byHomeType": {
        "rowhome": {
          "who": "shared",
          "what": "Plain-language answer.",
          "approval": "Does a change need approval?",
          "material": "Optional color or material rule.",
          "source": "Declaration 6.1"
        }
      }
    }
  ]
}
```

`who` is one of `association`, `owner`, `shared` or `ask` (ask the manager). Every home type key must exist in `community.homeTypes`.

`words` is optional: up to 20 other names people use for the part. [Ask](ask.md) reads a part's rules when a question has every word of its label (or of either half of a label such as "Siding and paint") or of one of these names. The AI helper reads the names too, so "community garden" here tells it who looks after that.

### The house drawing

"Who fixes this?" shows one built-in drawing of a home with a garage. Each place on it is a link to a part. A part lands on the place named by its `spot`, or by its `id` when that is a place name. Places: `roof`, `siding`, `trim`, `windows`, `front-door`, `garage-door`, `porch-light`, `gutters`, `fence`, `yard`, `heat-pump`, `common-areas`. Places with no part are drawn but not linked, and `trim` opens the `siding` part when there is no trim part. Parts with no place still appear in the list under the drawing, which is also what keyboard and screen reader users get.

`look` colors the drawing for each home type. Any color left out uses a neutral default.

### Building pictures

`views` replaces the drawing with pictures of the community's own buildings, such as photos or renders of a 3D model, each with numbered spots that link to parts:

```json
"views": [
  {
    "id": "rowhome-front",
    "label": "Rowhome front",
    "homeType": "rowhome",
    "file": "art/rowhome-front.jpg",
    "alt": "A row of three rowhomes from the street",
    "caption": "Where the picture came from, and any credit it needs.",
    "pins": { "roof": [50, 25.5], "front-door": [47, 76] }
  }
]
```

Each pin is `[left, top]` in percent of the picture's width and height, at the middle of the part. Spots are numbered in the order listed, and the same numbers label the list under the picture, which is what keyboard and screen reader users get. Keep spots at least 140 px apart in a 1600 px wide picture so they don't touch on a phone, where they shrink to 34 px. The picked part's name shows beside its spot, on whichever side keeps it inside the picture and off the other spots (worked out when the page is made, so no script is needed). Phones leave the name off the picture, because the answer right under it starts with the name. Parts with no spot in a picture are listed under it, linked to another picture of the same home type that shows them. A home type with no picture keeps the drawing. Tabs above the picture switch between the pictures. Old links such as `/explorer?type=rowhome&part=gutters` still work: they open the first picture of that type that shows the part.


```json
"look": {
  "rowhome": { "body": "#7d8f94", "trim": "#f7f5ef", "door": "#1f4e5a", "garage": "#f7f5ef", "fence": "#8a7356" }
}
```

## paint.json

`colors` lists `{ "name", "code" }`, with an optional `"hex"` such as `"#6B8460"` for a color chip beside the name. Chips are approximate screen colors, never paint matches; say where they come from in the optional `chipNote`, which shows under the color key. Each group has an `id`, optional `label` and `addresses`, and `parts` mapping a part name to a color name from `colors`. Write each `addresses` entry as house numbers, then the street they share, such as `"2, 4, 6 Orchard Lane"`: the staff desk uses these lists to find a home's paint group when it links a person to a home. `typeNotes` is optional: a note per home type id for kinds of home with no paint group, such as homes whose owners choose their own colors. It shows on the paint page and on a home's card instead of "not set". A value containing "confirm" is allowed for colors still being checked.

## library.json

The document library: the community's public documents, searchable on `/library` with every result citing its document, page and section. The text is not bundled into the Worker. `scripts/build-library.ts` turns it into SQL for the records database, and a deploy loads it when it changed:

```sh
PACK_DIR=../settings/pack node scripts/build-library.ts --out library.sql
npx wrangler d1 execute DB --remote --file library.sql
```

```json
{
  "documents": [
    {
      "id": "declaration",
      "title": "Declaration of Covenants",
      "kind": "governing",
      "summary": "Who maintains what and what needs approval.",
      "note": "Optional: something a reader should know before relying on it.",
      "file": "library/declaration.txt",
      "textFrom": "pdf-text",
      "source": { "label": "Owner portal", "url": "https://example.org/docs/declaration.pdf" },
      "parts": [{ "from": 1, "to": 40, "label": "Declaration as recorded" }, { "from": 41, "to": 44, "label": "First Amendment" }]
    }
  ]
}
```

- `kind` is one of `governing`, `policy`, `form`, `guide`, `reference`, `minutes`, `other`.
- `file` is a path inside the pack folder. A `.txt` file holds one page per form feed character, which is what `pdftotext` writes; join OCR output the same way, so page numbers match the PDF. A `.md` file (such as a welcome guide) is cited by heading instead of page; use `"textFrom": "markdown"` for it.
- `textFrom` is `pdf-text`, `ocr`, `markdown` or `typed`. Pages for `ocr` documents warn that machine-read text can be off.
- `source.url` is where readers can open the original. The original always controls. `source.sha256` is the checksum of the original this text was made from; `scripts/sync-library.ts` writes it.
- `folder`, beside `documents`, is optional: `{ "url": "https://drive.google.com/drive/folders/...", "ignore": [] }`. See [library.md](library.md) for keeping the text in step with Google Drive.
- Leave `faq.md` out of this list. The Documents search doesn't need it, and the AI helper reads the published answers on its own.
- `parts` labels page ranges when one file bundles several documents (a declaration with its amendments). Headings found on earlier pages stop at the start of each part.

Only put public documents here. Anyone who can open the site can read and search them.

## Pages and blocks

Pages are Markdown. The page's `title` from `community.json` is its heading, so the file can start with the same `# Title` or leave it out. `intro` is one sentence shown under the title and on the page's home page tile (300 characters at most).

A picture goes on a line of its own, with alt text and an optional caption: `![What it shows](art/mill.png "The mill in 1952.")`. The file must be in the pack ([Pictures](#pictures)). One more than three times as wide as it is tall gets the full width of the page and scrolls sideways on phones.

A line holding only `{{timeline}}` inserts the timeline block. It is the only block so far.

## Pictures

Pictures live in the pack folder, usually under `art/`, and can be PNG, JPEG, WebP or SVG, up to 1.5 MB each. Besides `theme.art` and maintenance `views`:

- `theme.art.icon`: the picture for a browser tab, a bookmark and a phone's home screen. It must be a square PNG at least 180 pixels wide, with a background of its own, because phones cut its corners round. Without it, browsers that can use `logo.svg` in the tab still do.
- `community.assistant.avatar`: a picture of the AI helper, shown beside the box on the home page, on its answers and beside each step of the [tours](help.md).
- `timeline.picture` (`file`, `alt`, `caption`): shown beside the timeline on the home page.
- `timeline.panorama`: a wide picture under the timeline, such as a labeled view. It scrolls sideways on phones.

`npm run pack` checks each picture, reads its size from the file, and copies it to `src/generated/public/art/` with a content hash in its name, so a changed picture gets a new address and browsers can keep the old one for a year. The Worker serves that folder as [static assets](https://developers.cloudflare.com/workers/static-assets/), so a deployment's `wrangler.jsonc` needs this block, with the path from that file:

```jsonc
"assets": {
  "directory": "./src/generated/public",
  "binding": "ASSETS",
  "run_worker_first": ["/map/*", "/desk/*", "!/map/viewer/*"]
}
```

Keep `run_worker_first`. Without it, files meant only for the board, such as the 3D map's board layers, would go to anyone who knows their address, because static assets are served before the Worker gets to check who is asking.

The build also writes a `_headers` file there: pictures are sent with `nosniff`, a long cache time and a sandbox policy, so an SVG can't run script even when opened directly. SVG pictures get the same checks as `logo.svg`. Give every picture that shows something an `alt` text; leave it out only for decoration.

## Artwork

`logo.svg` and `hero.svg` are plain drawings. The build drops comments, the XML header and `<metadata>`, then refuses any file with script, embedded content, event handlers, or links to other files. Give `hero.svg` a wide `viewBox` and `preserveAspectRatio="xMidYMax slice"` so it fills the banner on any screen. Use only artwork the community owns or may share.

## Safety

All pack text is escaped before it reaches the page. Links may only point at `https:`, `mailto:`, `tel:` or the site itself. Pages run with a Content Security Policy that allows no scripts. A few pages need one and may run only the site's own: the [3D map](map.md), the forms where people can [mark a spot on a photo](forms.md#marking-a-spot-on-a-photo), the board room pages that read a PDF, the staff pages with [the editor](editor.md), and the pages with a **Copy** button beside a field, such as the calendar's address.
