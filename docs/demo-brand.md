# Maple Commons: story and brand

Maple Commons is the made-up neighborhood in the demo. This page holds its history and its look, so new demo content fits what is already there. Everything here is invented. Keep it that way: no real community, person, street or business, only `example.org` addresses and 555-01xx numbers.

## The idea

**One stubborn tree.** Two hundred sugar maples were planted and one lived. The orchard, the mill and the neighborhood grew up around it. Every part of the brand comes back to one red tree in a row of green ones.

The motto is **Stubborn since 1888**.

## The story

| Year | What happened |
| --- | --- |
| 1888 | Ida and Amos Pell arrive by train from Vermont with 200 sugar maple seedlings, to sell Colorado its first maple syrup |
| 1891 | One maple is left. Ida won't let Amos pull it. They plant apples around it |
| 1904 | The cider mill opens beside the orchard |
| 1911 | Ida paints the Stubborn Maple crate label |
| 1916 | Colorado goes dry four years before the country (this part is true). The mill switches to sweet cider |
| 1936 | The creek stops in a drought. Neighbors pass buckets from the mill pond by hand. The last bucket goes to the maple |
| 1962 | The mill presses its last apples, after three late frosts in a row |
| 2001 | The first plan for homes runs Maple Court through the tree. Ida's great-granddaughter June brings the pint of syrup to the meeting, and the plan is redrawn |
| 2003 | Maple Commons opens: nine rowhomes and four houses |
| 2026 | The website moves to Porchlight |

The pint of syrup is all the maple ever gave, in its best year. The family never opened it.

**Places.** The Old Maple stands on the green, south of Building B. The mill pond is at the west end of the green and catches storm water now. The mill is next door, outside the association, and is a bakery. The crabapples on Orchard Lane stand where the first row of apples did.

**Traditions.** Bucket Day is the first Saturday in April: a bucket of water for the Old Maple, then spring planting. First Press is in October, just before the annual meeting. Lights On is the first evening of December, when every porch light comes on at five.

**Rule.** The Declaration protects the Old Maple (2.6): the association waters and prunes it, nobody climbs it, hangs anything from it or cuts into it, and removing it takes two thirds of the owners.

## The look

The model is a fruit crate label of about 1911: flat color, a big sun, heavy lettering, a dark border. Draw simple shapes with no outlines and no textures. Only the sky and the sun may fade.

| Color | Hex | Use |
| --- | --- | --- |
| Label navy | `#17345A` | Header, headings, buttons |
| Sky blue | `#2B5C8F` | Skies, label background |
| Maple red | `#C9311B` | The tree. On the site, links and small accents use `#B52A15`, which is dark enough for text |
| Leaf orange | `#EC6426` | Leaves only |
| Sun gold | `#F7A823` | The sun, the chosen spot on a picture. Never text on a light background |
| Cider | `#FFD98A` | Small lettering on navy, lit windows |
| Crate cream | `#FFF6E3` | Lettering on navy, label borders |
| Wheat | `#E8B04A` | Ground |
| Orchard green | `#2F7050` | Apple trees |

Text and background pairs in `packs/demo/theme.json` meet WCAG AA (4.5 to 1). Check again when a color changes.

**In the dark** the page is a night sky, and the lettering takes the light colors:

| Color | Hex | Use |
| --- | --- | --- |
| Night | `#101A28` | The page |
| Night, nearer | `#1A2738` | Cards and boxes to type in |
| Moonlit blue | `#A9CBF0` | Headings and buttons, in place of label navy |
| Ember | `#FF9D86` | Links and small accents, in place of maple red |
| Lamplight | `#463313` | Behind a note or a warning |

The header, page headings, footer and pictures don't change. A drawing with dark lettering and no background needs a second file for the dark, like `art/same-hill-dark.svg`.

**Type.** Headings are Sansita Bold; the logo and the label use Sansita ExtraBold, drawn as shapes so no font has to load. Everything else is Atkinson Hyperlegible Next, made for low-vision readers. Both are open fonts from Google Fonts, kept in `packs/demo/fonts/` with their licenses.

**Logo.** A maple leaf that is also a tree on a hill, between two round apple trees, in front of the sun. `logo.svg` is the mark alone, for the header and anything small. `art/logo-with-name.svg` has the name and motto, and needs a navy background.

**Red is for the maple.** In any scene, only the Old Maple has red leaves. Apples, doors and barn trim can be red, but nothing else that big.

**In the weather.** The Old Maple keeps its leaves in the snow. It's stubborn. The December lights go on the mill and the homes, never on the tree: the Declaration says so (2.6).

**The row.** The dots between page sections are the orchard: eight in the line color, one in red (`"divider": "row"`).

**Acorn**, the AI helper, is a squirrel in an acorn-cap hat who remembers where everything is buried. Acorn is polite, brief and shows the page. Acorn never decides anything.

## The voice

Dry, warm and short. Say the plain fact and stop: "She painted the maple, because that was what people always asked about." Jokes are small and never about a neighbor. Rules, deadlines and emergency text are always plain, with no jokes at all.

Say that it's made up wherever someone could take the history for real: the Our story page ends with that line, and the label's caption says it too.

## The files

| File | What it is |
| --- | --- |
| `logo.svg` | The mark |
| `art/logo-with-name.svg` | The mark, name and motto |
| `art/home-banner.svg` | The orchard, the mill and the Old Maple, for the home page |
| `art/banner/` | The same scene in layers, so the home page can show the weather ([banner.md](banner.md)): the land, the land under snow, lit windows, Acorn in a scarf, under a leaf and with a lantern, and pictures for December, Bucket Day and the end of October |
| `art/page-banner.svg` | The row, for page headings |
| `art/footer.svg` | The neighborhood at dusk with the porch lights on |
| `art/crate-label.svg` | Ida's 1911 label |
| `art/same-hill.svg` | The same hill in five years. `art/same-hill-dark.svg` is the same with light lettering, for dark pages |
| `art/rowhomes.svg`, `art/house.svg` | The buildings in "Who fixes this?" |
| `art/acorn.svg` | Acorn |

All are drawings made for this project, under the packs' license (CC BY 4.0).
