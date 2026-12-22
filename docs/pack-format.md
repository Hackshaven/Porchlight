# Community pack format

A community pack is a folder of plain files. `scripts/build-pack.ts` validates it and bundles it into the Worker. `packs/demo/` is a complete example.

| File | Required | What it holds |
| --- | --- | --- |
| `community.json` | yes | Name, place, home types, contacts, clocks, disclaimer, custom pages |
| `theme.json` | yes | Colors and fonts |
| `maintenance.json` | no | Who looks after each part of a home, per home type (drives "Who fixes this?") |
| `paint.json` | no | Approved colors and the color for each part of each building group |
| `timeline.json` | no | History entries for the timeline block |
| `faq.md` | no | Questions and answers in Markdown; each `##` heading is a searchable section |
| `pages/*.md` | no | Custom pages listed in `community.json` |
| `library.json` | no | Public documents for the Documents page and its cited search (text goes to the records database, see below) |
| `logo.svg` | no | Square mark shown beside the name in the header (served at `/logo.svg`) |
| `hero.svg` | no | Wide artwork along the bottom of the home page banner (served at `/hero.svg`) |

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
  "pages": [{ "slug": "our-story", "title": "Our story", "file": "pages/our-story.md" }],
  "assistant": { "name": "Acorn", "intro": "Ask about our rules and documents." },
  "signIn": { "intro": "Owners and residents can sign in to follow their requests." },
  "porch": {
    "tagline": "A made-up neighborhood for trying Porchlight",
    "quickLinks": [{ "label": "When can bins go out?", "href": "/faq?q=bins" }]
  }
}
```

`porch` is optional. `tagline` is the small line above the home page heading (it defaults to `place`). `quickLinks` appear as chips under the search box; each `href` is a path on the site or an `https://` address.

`assistant` is optional. It turns on the Ask page (`/ask`), where an AI helper with this `name` answers questions from the document library and cites each passage. It needs a `library.json` and a Workers AI binding; see [ask.md](ask.md). `intro` replaces the first line of that page.

`signIn` is optional. It turns on resident sign-in by emailed code and the "Your home" page (`/me`), and adds a **Your home** link to the header. `{}` is enough; `intro` replaces the first paragraph of the sign-in page (400 characters at most). It needs the records database and an email binding; see [signin.md](signin.md).

`lawPack` names a folder under `packs/law/`, which supplies legal clocks such as records-request deadlines.

## theme.json

Ten colors as `#rrggbb` (`brand`, `onBrand`, `surface`, `raised`, `ink`, `inkMuted`, `accent`, `line`, `tint`, `warmTint`) and two font stacks (`display`, `body`). `googleFontsCss` may point at a `https://fonts.googleapis.com/` stylesheet. Check that text colors meet WCAG AA contrast on their backgrounds.

## maintenance.json

```json
{
  "source": "the Design Guidelines maintenance chart",
  "parts": [
    {
      "id": "roof",
      "label": "Roof",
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

### The house drawing

"Who fixes this?" shows one built-in drawing of a home with a garage. Each place on it is a link to a part. A part lands on the place named by its `spot`, or by its `id` when that is a place name. Places: `roof`, `siding`, `trim`, `windows`, `front-door`, `garage-door`, `porch-light`, `gutters`, `fence`, `yard`, `heat-pump`, `common-areas`. Places with no part are drawn but not linked, and `trim` opens the `siding` part when there is no trim part. Parts with no place still appear in the list under the drawing, which is also what keyboard and screen reader users get.

`look` colors the drawing for each home type. Any color left out uses a neutral default.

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
- `file` is a path inside the pack folder. A `.txt` file holds one page per form feed character, which is what `pdftotext` writes; join OCR output the same way, so page numbers match the PDF. A `.md` file (such as `faq.md`) is cited by heading instead of page; use `"textFrom": "markdown"` for it.
- `textFrom` is `pdf-text`, `ocr`, `markdown` or `typed`. Pages for `ocr` documents warn that machine-read text can be off.
- `source.url` is where readers can open the original. The original always controls.
- `parts` labels page ranges when one file bundles several documents (a declaration with its amendments). Headings found on earlier pages stop at the start of each part.

Only put public documents here. Anyone who can open the site can read and search them.

## Pages and blocks

Pages are Markdown. A line holding only `{{timeline}}` inserts the timeline block. More blocks (map, gallery, people, document list) come in later phases. A block a community needs that others don't can live in its settings repo until it is general enough to add here.

## Artwork

`logo.svg` and `hero.svg` are plain drawings. The build drops comments, the XML header and `<metadata>`, then refuses any file with script, embedded content, event handlers, or links to other files. Give `hero.svg` a wide `viewBox` and `preserveAspectRatio="xMidYMax slice"` so it fills the banner on any screen. Use only artwork the community owns or may share.

## Safety

All pack text is escaped before it reaches the page. Links may only point at `https:`, `mailto:`, `tel:` or the site itself. Pages run with a Content Security Policy that allows no scripts.
