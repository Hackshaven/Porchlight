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
  "porch": {
    "tagline": "A made-up neighborhood for trying Porchlight",
    "quickLinks": [{ "label": "When can bins go out?", "href": "/faq?q=bins" }]
  }
}
```

`porch` is optional. `tagline` is the small line above the home page heading (it defaults to `place`). `quickLinks` appear as chips under the search box; each `href` is a path on the site or an `https://` address.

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

`colors` lists `{ "name", "code" }`. Each group has an `id`, optional `label` and `addresses`, and `parts` mapping a part name to a color name from `colors`. A value containing "confirm" is allowed for colors still being checked.

## Pages and blocks

Pages are Markdown. A line holding only `{{timeline}}` inserts the timeline block. More blocks (map, gallery, people, document list) come in later phases. A block a community needs that others don't can live in its settings repo until it is general enough to add here.

## Artwork

`logo.svg` and `hero.svg` are plain drawings. The build drops comments, the XML header and `<metadata>`, then refuses any file with script, embedded content, event handlers, or links to other files. Give `hero.svg` a wide `viewBox` and `preserveAspectRatio="xMidYMax slice"` so it fills the banner on any screen. Use only artwork the community owns or may share.

## Safety

All pack text is escaped before it reaches the page. Links may only point at `https:`, `mailto:`, `tel:` or the site itself. Pages run with a Content Security Policy that allows no scripts.
