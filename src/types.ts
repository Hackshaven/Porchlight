// The community pack: everything that makes one deployment about one neighborhood.
// The app reads only this shape, so the same code serves any community.
// docs/pack-format.md explains each field.

import type { BuiltMap } from './map.ts';
import type { BoardGuide, Skill } from './skill.ts';

export type Who = 'association' | 'owner' | 'shared' | 'ask';

export interface Contact {
  name?: string;
  org?: string;
  email?: string;
  phone?: string;
  url?: string;
  note?: string;
}

export interface HomeType {
  id: string;
  label: string;
}

export interface PageRef {
  slug: string;
  title: string;
  file: string;
  /** One sentence under the page's title and on its home page tile. */
  intro?: string;
  /** Links the page at the foot of every page, and leaves it out of the menu and off the home page. */
  footer?: boolean;
}

/** What the association decides about privacy. The site writes the rest of the page itself (docs/privacy.md). */
export interface Privacy {
  /** Who reads requests, to finish "Your request goes to…". Defaults to the board and the manager. */
  readers?: string;
  /** Who looks after the site and could open its records, such as "a volunteer on the board". */
  caretaker?: string;
  /** How long requests are kept, in a sentence or two. May hold [links](https://example.org). */
  kept?: string;
  /** Who to ask, in place of the manager, in a sentence or two. May hold links. */
  ask?: string;
  /** The day the board adopted the page, as YYYY-MM-DD. Until then the page says it hasn't. */
  adopted?: string;
  /** A Markdown file with the association's own page. A line that says {{this-site}} puts what the site writes there. */
  file?: string;
}

export interface QuickLink {
  label: string;
  href: string;
}

export interface Neighbors {
  /** The line under the page's heading. */
  intro?: string;
  /** Four sets of colors for the barn quilts that stand in for photos. Leave it out for the ones that come with the app. */
  quilts?: QuiltColors[];
}

/** One set of colors for the barn quilts on neighbor cards, each a #rrggbb color. */
export interface QuiltColors {
  /** What people pick, such as "Red". */
  name: string;
  main: string;
  center: string;
  accent: string;
  /** Behind the pattern. */
  ground: string;
}

/** The board's shared email addresses. Who holds each one is chosen on the site, not here. */
export interface BoardMail {
  /** What comes after the @, such as example.org. It has to be set up for sending and receiving in Cloudflare. */
  domain: string;
  offices: MailOffice[];
}

export interface MailOffice {
  /** What comes before the @, such as "secretary". It's also how the records name the office, so keep it. */
  id: string;
  /** What people call it, such as "Secretary". */
  name: string;
}

export interface Community {
  id: string;
  name: string;
  shortName: string;
  place: string;
  /** A folder under packs/law with the state's clocks and rules, such as us-co. Leave it out where there is none yet. */
  lawPack?: string;
  /** IANA time zone for deadlines, such as America/Denver. Defaults to UTC. */
  timeZone?: string;
  homeTypes: HomeType[];
  contacts: {
    manager?: Contact;
    portal?: Contact;
    emergency: string;
  };
  clocks: {
    architecturalDecisionDays?: number;
  };
  disclaimer: string;
  pages?: PageRef[];
  /** The AI helper on the Ask page. Leave it out and there is no Ask page. Needs a library and an AI binding. */
  assistant?: {
    /** What the helper is called, such as "Sprout". Shown as "Ask Sprout". */
    name: string;
    /** One or two sentences at the top of the Ask page. */
    intro?: string;
    /** A picture of the helper (a file in the pack's art folder), shown on its home page card and the Ask page. */
    avatar?: string;
    /** Offers the helper as a download for people's own AI apps (docs/ask.md). The pack's skill/ folder adds to what it knows. */
    skill?: {
      /** The day it last changed enough to be worth a new copy, such as "2027-01-15", with a letter for a second version that day. Copies compare it with the site's. */
      version: string;
      /** The skill's name in an AI app. Defaults to the community's id with "-helper". A copy with another name isn't replaced by a new one. */
      name?: string;
    };
  };
  /**
   * Resident sign-in by emailed code. Leave it out and there is no sign-in or "Your home" page.
   * Needs the records database, an email binding and EMAIL_FROM (docs/signin.md).
   */
  signIn?: {
    /** A sentence or two at the top of the sign-in page: who can sign in and what they'll see. */
    intro?: string;
  };
  /**
   * The residents' calendar: a page of dates staff choose to share, with a file calendar apps can follow.
   * Leave it out and there is no calendar page. Needs the records database (docs/news.md).
   */
  calendar?: {
    /** A sentence or two at the top of the page, such as how to join a board meeting. May hold [links](https://example.org). */
    intro?: string;
  };
  /**
   * The "Your privacy" page: what the site does with what people send, written from what is turned on.
   * Leave it out and there is no page (docs/privacy.md).
   */
  privacy?: Privacy;
  /**
   * Neighbor cards, Lend a hand and messages between neighbors, for people signed in and linked to a home.
   * Leave it out and none of it is there. Needs signIn (docs/neighbors.md).
   */
  neighbors?: Neighbors;
  /**
   * The same, in place of `neighbors`, to try it before anyone else can see it: only for people whose role
   * opens Neighbor cards on the staff desk, and with no word of it on any other page.
   */
  neighborsTrial?: Neighbors;
  /**
   * Counts how many people use the site, what they open and how long they stay, and shows it on the staff
   * desk. Leave it out and nothing is counted. Needs the records database (docs/visits.md).
   */
  visits?: Record<string, never>;
  /**
   * Shared email addresses for the board's offices, such as secretary@example.org. What comes to them is
   * kept on the site and passed on to whoever holds the office. Leave it out and there are none. Needs the
   * records database, a private bucket and an email binding (docs/mail.md).
   */
  mail?: BoardMail;
  porch?: {
    /** Small line above the home page heading, e.g. "A lakeside neighborhood". Defaults to place. */
    tagline?: string;
    /** Common questions shown as chips under the search box. Relative paths or https links. */
    quickLinks?: QuickLink[];
  };
}

/** A picture from the pack folder, usually under art/. */
export interface Picture {
  /** Path inside the pack folder, such as "art/barn.png". PNG, JPEG, WebP or SVG. */
  file: string;
  /** What the picture shows, for screen readers. Leave out for decoration. */
  alt?: string;
  caption?: string;
}

/** Wide artwork that is cropped to fit, with the part to keep in view. */
export interface Banner {
  file: string;
  /** CSS object-position for narrow screens and short strips, such as "25% 40%". Defaults to the center. */
  focus?: string;
}

/** The home page's banner, which can also stand tall beside the text on wide screens. */
export interface HomeBanner extends Banner {
  /** How far the picture reaches up behind the home page text on wide screens, in percent of its width (1 to 40). */
  rise?: number;
  /** Lets the banner show the weather and the time of day (docs/banner.md). */
  weather?: BannerWeather;
}

/** What the banner's extra pictures can wait for. "day" is until the sun sets. "clear", "partly" and "cloudy" mean dry. */
export const SKY_WORDS = ['day', 'night', 'clear', 'partly', 'cloudy', 'rain', 'snow', 'thunder', 'fog', 'smoke', 'wind', 'hot'] as const;
export type SkyWord = (typeof SKY_WORDS)[number];
/** How an extra picture moves, for people who haven't asked for less motion. */
export const BANNER_MOVES = ['twinkle', 'bob', 'cross', 'blow'] as const;

/** Layers for the banner. The app draws the sky behind them. Every picture here has the same size as `land`. */
export interface BannerWeather {
  /** The banner with a clear (transparent) sky. */
  land: string;
  /** The same with snow on the ground, for when it snows. */
  snow?: string;
  /** What lights up after dark, such as windows. */
  lights?: string;
  /** Where the land meets the sky, in percent of the picture's height from its bottom. */
  horizon: number;
  /** Where the sun is, in percent from the left of the page, and how big, in percent of its width. */
  sun?: { left?: number; size?: number };
  /** Where the moon is. In the sun's place when left out. */
  moon?: { left?: number };
  /** Pictures laid over the land on some days or in some weather. */
  extras?: BannerExtra[];
  /** Days with fireworks after dark. */
  fireworks?: string[];
}

export interface BannerExtra {
  file: string;
  /** "07-04", "10-25/10-31" or "thanksgiving-week". Any day when left out. */
  days?: string[];
  /** It shows when all of these are so. */
  when?: SkyWord[];
  move?: (typeof BANNER_MOVES)[number];
  /** Of the pictures in one group, only the first that fits shows, such as one animal in different coats. */
  group?: string;
}

export interface Theme {
  colors: {
    brand: string;
    onBrand: string;
    surface: string;
    raised: string;
    ink: string;
    inkMuted: string;
    accent: string;
    line: string;
    tint: string;
    warmTint: string;
    /** Background of the site header and page headings. Match the top edge of your banner art. Defaults to brand. */
    header?: string;
    /** A bright color for marks only, never text: the ring on the chosen spot of a building picture. Defaults to accent. */
    highlight?: string;
  };
  fonts: {
    display: string;
    body: string;
    /** Fonts in the pack, which the site serves itself (`npm run fonts` puts them there). */
    files?: FontFile[];
    /** Google's stylesheet instead. Then every visitor's browser asks Google for the fonts. */
    googleFontsCss?: string;
  };
  /**
   * The site in the dark. With it, pages follow the visitor's phone or computer, and a button switches.
   * The header, the page headings and the footer stay as they are, since their art is drawn for them.
   */
  dark?: {
    /** All ten colors again, for a dark page. `highlight` is optional here too. */
    colors: Omit<Theme['colors'], 'header'>;
    /** Pictures that need another version on a dark page, such as one with dark lettering and no background: its file, then the other's. */
    art?: Record<string, string>;
  };
  /** Optional artwork from the pack folder. */
  art?: {
    /** The full logo with the name, shown large at the top of the home page. Use a transparent background. */
    logoLarge?: Picture;
    /** Wide art along the bottom of the home page banner. Its top edge should be the header color. Replaces hero.svg. */
    homeBanner?: HomeBanner;
    /** A strip along the bottom of each page heading, cropped to about 150 px tall. */
    pageBanner?: Banner;
    /** Art that rises into the footer, such as a skyline. Its bottom edge should be the brand color. */
    footer?: Picture;
    /** A square PNG of 180 px or more, for a phone's home screen and browsers whose tabs can't show logo.svg. */
    icon?: Picture;
  };
  /**
   * How page sections are divided: "rails" draws two thin lines in the line color, like a two-rail fence;
   * "row" draws a short row of dots with one in the accent color, like one red tree in an orchard.
   */
  divider?: 'rails' | 'row';
}

export interface PartRule {
  who: Who;
  what: string;
  approval: string;
  material?: string;
  source?: string;
}

/** Places on the built-in house drawing that a part can be tied to. */
export const SPOTS = [
  'roof',
  'siding',
  'trim',
  'windows',
  'front-door',
  'garage-door',
  'porch-light',
  'gutters',
  'fence',
  'yard',
  'heat-pump',
  'common-areas',
] as const;
export type Spot = (typeof SPOTS)[number];

export interface Part {
  id: string;
  label: string;
  /** Where the part sits on the house drawing. Defaults to the part id when that is a spot name. */
  spot?: Spot;
  /** Other names people use for it, so the helper finds it: "entry door", "HVAC". */
  words?: string[];
  byHomeType: Record<string, PartRule>;
}

/** Colors for the house drawing, per home type. Any left out use neutral defaults. */
export interface HouseLook {
  body?: string;
  trim?: string;
  door?: string;
  garage?: string;
  fence?: string;
}

/**
 * A picture of a real building for "Who fixes this?", with numbered spots that link to parts.
 * With views, the explorer shows these instead of the built-in drawing.
 */
export interface BuildingView {
  id: string;
  /** Tab label, such as "Townhome front". */
  label: string;
  /** The home type whose rules this picture answers. */
  homeType: string;
  file: string;
  alt: string;
  /** Shown under the picture, such as where the model came from. */
  caption?: string;
  /** Spots by part id: [left, top] as percentages of the picture's width and height. Numbered in this order. */
  pins: Record<string, [number, number]>;
}

export interface Maintenance {
  source: string;
  parts: Part[];
  look?: Record<string, HouseLook>;
  views?: BuildingView[];
}

export interface PaintColor {
  name: string;
  code: string;
  /** An approximate screen color for a chip, such as "#6B8460". Never a paint match. */
  hex?: string;
}

export interface PaintGroup {
  id: string;
  label?: string;
  addresses?: string[];
  parts: Record<string, string>;
  note?: string;
}

export interface Paint {
  source: string;
  colors: PaintColor[];
  groups: PaintGroup[];
  /**
   * For kinds of home that have no paint group, such as homes whose owners choose their
   * own colors: a note, by home type id, shown instead of "not set".
   */
  typeNotes?: Record<string, string>;
  /** Where the chip colors come from, shown under the color key when any color has a hex. */
  chipNote?: string;
}

export interface TimelineEntry {
  year: string;
  text: string;
  source?: string;
}

export interface Timeline {
  title: string;
  entries: TimelineEntry[];
  /** A picture beside the timeline on the home page. */
  picture?: Picture;
  /** A wide picture under the timeline, such as a labeled view. Scrolls sideways on phones. */
  panorama?: Picture;
}

export interface LawClock {
  id: string;
  label: string;
  days: number;
  dayKind: 'calendar' | 'business';
  startsOn: string;
  citation: string;
}

export interface LawPack {
  id: string;
  jurisdiction: string;
  asOf: string;
  clocks: LawClock[];
  notes?: string[];
  /** What the law keeps an association from refusing, from limits.json. Shown on the review screen (docs/reviews.md). */
  limits?: LawLimit[];
  /** The day the limits were last checked at the source. */
  limitsChecked?: string;
  /** What owners have to be given each year (records.json). */
  disclosures?: DisclosureRules;
  /** What an owner who asks for records can see, and what stays back (records.json). */
  requests?: RecordsRequestRules;
}

/** One limit in a law pack, in plain words, with where to read it. */
export interface LawLimit {
  /** What it's about, such as "ev". A community's reviews.json says which kinds of change that is. "any" is for every request. */
  topic: string;
  label: string;
  text: string;
  citation: string;
  url: string;
}

/** One thing owners have to be given each year. */
export interface DisclosureItem {
  id: string;
  /** The heading it goes under. */
  group: string;
  /** {this} and {last} turn into the fiscal year that has started and the one before it. */
  label: string;
  about?: string;
  /** The rule that asks for it. */
  citation?: string;
  /** Where to read that rule, when it isn't on the page of the whole list's. */
  link?: string;
  /** Rarely changes from one year to the next, so last year's can be used again with one press. */
  standing?: boolean;
  /** The part of the board room that helps with it. */
  from?: (typeof DISCLOSURE_FROM)[number];
  /** Documents in library.json that are it. */
  library?: string[];
}
export const DISCLOSURE_FROM = ['budget', 'insurance', 'minutes'] as const;

/** A way of giving it all to owners. `tell` is for one where owners have to be told where to look. */
export interface DisclosureWay {
  id: string;
  label: string;
  about?: string;
  tell?: boolean;
}

export interface DisclosureRules {
  /** Calendar days after the end of a fiscal year. */
  days: number;
  citation: string;
  link?: string;
  about?: string;
  items: DisclosureItem[];
  ways: DisclosureWay[];
}

/** A reason to hold records back. `citation` is the part of the law's section. */
export interface HoldReason {
  id: string;
  label: string;
  /** A shorter label, for lists. */
  short?: string;
  citation?: string;
}

/** The deadline is the law pack's clock "records-request". */
export interface RecordsRequestRules {
  citation: string;
  link?: string;
  rules?: string[];
  /** What follows when a request that came by certified mail goes unanswered this many calendar days. */
  certified?: { days: number; text: string };
  /** What the association may hold back, and what it has to. */
  may?: HoldReason[];
  must?: HoldReason[];
}

/** What a library document is, for grouping on the Documents page. */
export const LIBRARY_KINDS = ['governing', 'policy', 'form', 'guide', 'reference', 'minutes', 'other'] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

/** How a document's text was made: a PDF's own text, OCR of a scan, Markdown, or typed in. */
export const TEXT_FROM = ['pdf-text', 'ocr', 'markdown', 'typed'] as const;
export type TextFrom = (typeof TEXT_FROM)[number];

/** One document in library.json. Its text goes to the records database, not into the Worker. */
export interface LibraryEntry {
  id: string;
  title: string;
  kind: LibraryKind;
  summary?: string;
  /** Something a reader should know first, such as "this form still shows an old deadline". */
  note?: string;
  /** Path inside the pack folder. Text files hold one page per form feed; .md files are cited by heading. */
  file: string;
  textFrom: TextFrom;
  /** Where the original lives, so readers can check it. */
  source?: {
    label?: string;
    url?: string;
    /** Of the original this text was made from, so scripts/sync-library.ts can tell when a Google Drive file was replaced. */
    sha256?: string;
  };
  /** Labels for page ranges in a file that bundles several documents. */
  parts?: Array<{ from: number; to: number; label: string }>;
}

export interface LibraryManifest {
  documents: LibraryEntry[];
  /** A shared Google Drive folder to watch for new and missing PDFs. `ignore` lists file ids that don't belong in the library. */
  folder?: { url: string; ignore?: string[] };
}

/** A column of the board's project list or calendar, as the spreadsheet it comes from names it. */
export interface BoardColumn {
  /**
   * What the column holds. Projects know id, title, owner, status, next, due, links and updated (the date
   * a project last changed); the calendar knows date, day (its weekday), time (a time of day such as 6 PM), place, title, category,
   * owner, note and source. Any other key is kept as plain text.
   */
  key: string;
  /** The column's heading in the spreadsheet. Imports match it and exports write it. */
  label: string;
  /** Edited as a paragraph rather than one line. */
  long?: boolean;
  /** Left out of imports and exports, such as a column a spreadsheet formula fills in. */
  skip?: boolean;
  /**
   * Makes the box on the form a menu of these, then of any other values already in use. "Something else"
   * lets a person type a new one. An empty list offers only what's in use.
   */
  choices?: Array<string | { value: string; label: string }>;
  /** Kept under "More details" on the form, for a box most people can skip. */
  more?: boolean;
}

/** When a kind of monthly report is expected. */
export interface ReportSchedulePack {
  /** The day of the next month each month's report is expected by. */
  due: number;
  /** The first month to expect, such as "2027-01". Without it, the month of the first report added. */
  from?: string;
}

export interface BoardReportsPack {
  /** The balance sheet and budget comparison. A month that hasn't come by then is flagged. */
  financials?: ReportSchedulePack;
  /** The manager's written report. Leave it out when one comes only with meetings. */
  management?: ReportSchedulePack;
  /** Who looks over the questions before they go to the manager. Use a role, such as "the Treasurer". */
  reviewer?: string;
  /** Names that aren't owners' and stay in what is saved: the manager, vendors, contractors. */
  known?: string[];
  /** The most one account should hold, in dollars, before asking whether it's insured. Default 250000. */
  insuredLimit?: number;
}

/** The board room: the board's projects, calendar, decisions and feedback, on the staff desk (docs/board.md). */
export interface NamedVotes {
  /** Words that mark such a decision, such as "collection agency" or "account ... attorney". The start of a word is enough. */
  words: string[];
  /** The rule that asks for it, shown to whoever checks the minutes. */
  source: string;
}

/** The community's own changes to what the law pack asks for. An empty group takes the law pack's lists as they are. */
export interface BoardRecordsPack {
  /** The first day of the fiscal year, as "MM-DD". Default: "01-01". */
  yearStarts?: string;
  /** Calendar days after the end of a fiscal year, when the community's own rule is shorter or the law pack has none. */
  days?: number;
  /** Where the community's own documents say the same, or more. */
  sources?: { disclosures?: string; requests?: string };
  /** Things to add. One with a law pack item's id changes that item. */
  items?: Array<Partial<DisclosureItem> & { id: string }>;
  /** Law pack items that don't apply here. */
  leaveOut?: string[];
  /** Takes the place of the law pack's list. */
  ways?: DisclosureWay[];
}

export interface BoardPack {
  /** Shows this note, with a feedback box, at the top of every board page while the board tries it out. */
  prototype?: string;
  projects?: {
    /** In the spreadsheet's order. Without them: ID, Project, Owner, Status, Next step, Due, Documents. */
    columns?: BoardColumn[];
    /** Statuses that mean a project is paused. Others count as active. */
    waiting?: string[];
    /** Statuses that mean a project is finished. */
    done?: string[];
  };
  calendar?: {
    /** In the spreadsheet's order. Without them: Date, Item, Category, Lead, Notes, Source. */
    columns?: BoardColumn[];
    /** Categories that mean a board meeting. Default: "Meeting" and "Meetings". */
    meetings?: string[];
  };
  /** The manager's monthly reports and packet summaries (docs/reports.md). Without it those pages are off. */
  reports?: BoardReportsPack;
  minutes?: {
    /** Decisions the minutes have to record with each director's vote by name (docs/minutes.md). */
    namedVotes?: NamedVotes;
  };
  /** What owners get each year, and their requests to see records (docs/records.md). Without it those pages are off. */
  records?: BoardRecordsPack;
  /** Ideas that aren't built yet, each shown with a way to say whether it would help. */
  coming?: Array<{ id: string; title: string; text: string }>;
}

/** When a snow crew comes, by the inches on the ground. Dates are the first and last day it covers. */
export interface SnowAgreement {
  /** What people call it, such as "2027-28 agreement". */
  label: string;
  from: string;
  to: string;
  /** Inches at which walks are shoveled, streets are plowed, and it counts as an emergency. */
  shovel: number;
  plow?: number;
  emergency?: number;
}

/** The parts of the climate page a community can write its own points for. */
export const CLIMATE_SECTIONS = ['snow', 'bills', 'freeze', 'season', 'work', 'wind', 'hail', 'flood'] as const;
export type ClimateSection = (typeof CLIMATE_SECTIONS)[number];

/** weather.json: turns on weather on the board calendar and the climate page (docs/climate.md). */
export interface WeatherPack {
  /** Latitude and longitude of the community's middle. */
  at: [number, number];
  /** Miles around it whose rain and snow gauges count. Left out, it starts at 1.5 and widens where gauges are few. */
  near?: number;
  /** Show National Weather Service watches, warnings and advisories on the home page (docs/news.md). */
  alerts?: boolean;
  /**
   * Up to three weather stations near the community, the best one first, such as { "id": "KXYZ", "name": "Example airport" }.
   * The home page shows the reading of the first that has one, and draws its banner to match (docs/banner.md).
   */
  now?: Array<{ id: string; name: string }>;
  /** NOAA IDs of gauges, stations or airports to leave out. */
  skip?: string[];
  agreements?: SnowAgreement[];
  /** Days to mark on the hail chart, such as when the roofs were replaced. */
  marks?: Array<{ day: string; label: string }>;
  /** What the records mean for this board, in its own words. */
  notes?: {
    /** The day they were written, shown with them. */
    written: string;
    /** `title` replaces the heading the app writes. Points may hold **bold** and [links](https://example.org). */
    sections: Partial<Record<ClimateSection, { title?: string; points?: string[] }>>;
  };
}

/** safety.json: the county's emergency posts, the community's own line under an alert, and the emergency page (docs/safety.md). */
export interface SafetyPack {
  /** The office that posts about emergencies here. Its newest posts go on the home page by themselves. */
  official?: {
    /** What people know it by, such as "Example County Emergency Management". */
    name: string;
    /** The area it covers, to finish "This is for", such as "all of Example County". */
    covers: string;
    /** Its RSS feed. */
    feed: string;
    /** Its page for people. */
    page: string;
    /** How long a post shows, up to 72 hours. Left out, 24. */
    hours?: number;
  };
  /** A line for neighbors under an alert, by the National Weather Service's name for it, such as "Red Flag Warning". */
  alertLines?: Record<string, string>;
  /** Replaces the line under the emergency page's heading. */
  intro?: string;
  /** Who to call besides 911. `words` are other names people use for it, such as "gas leak". */
  call?: Array<{ name: string; phone: string; when: string; words?: string[] }>;
  /** What to do before anything happens: `link` is the words of the link. */
  ready?: Array<{ title: string; text: string; link: string; href: string }>;
}

/** What an owner pays the association when a home sells, as a share of the price. */
export interface SaleFee {
  name: string;
  /** Of the price, such as 0.5. */
  percent: number;
  /** The numbers of the budget lines it lands on in the manager's report. */
  lines: string[];
  /** The number of the bank account it belongs in, when the rules keep it apart. */
  fund?: string;
  /** Where the rules say so, such as "Declaration 7.4". */
  source?: string;
}

/** property.json: each home's page in the county's public record, and a monthly look for recorded sales (docs/property.md). */
export interface PropertyPack {
  /** Who keeps the record, such as "Example County". */
  county: string;
  /** Up to three of the county's pages about one home. {account} in the address stands for its account number. */
  pages?: Array<{ name: string; url: string }>;
  /** The county's account number for each home, by the home's address on the map. */
  accounts: Record<string, string>;
  /** Turns on the page of recorded sales. */
  sales?: {
    /** The county's public table of recorded deeds: the address of an ArcGIS layer, ending in its number. */
    source: string;
    /** What the table calls each of these. No other column is asked for. */
    fields: { account: string; day: string; price: string; paper: string; deed?: string };
    /** Deeds from before this day are left out, such as "2025-01-01". */
    from: string;
    /** What the county's short codes for kinds of deed mean. */
    deeds?: Record<string, string>;
    fee?: SaleFee;
  };
}

/** What a form can ask for. "part", "urgency" and "spot" fill in the request's own fields. */
export const FIELD_TYPES = ['text', 'paragraph', 'choice', 'choices', 'date', 'number', 'agree', 'files', 'part', 'urgency', 'spot'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

/** Shows a section or a question only when a choice earlier in the form has one of these answers. */
export interface OnlyWhen {
  field: string;
  is: string[];
}

export interface FormField {
  /** Lowercase letters, digits and dashes. Keep it when you reword a question. */
  id: string;
  type: FieldType;
  /** The question. For "agree", the statement the person ticks; it may hold links like [this](/library). */
  label: string;
  hint?: string;
  required?: boolean;
  /** The answers to pick from, for "choice" (one) and "choices" (any number). */
  options?: string[];
  /** The most characters (text, paragraph) or the largest number. */
  max?: number;
  only?: OnlyWhen;
  /** On a template: staff can reword this question, and its options, each time they start the form. */
  edit?: boolean;
}

export interface FormSection {
  title?: string;
  /** Shown under the title. May hold links like [this](/library). */
  text?: string;
  only?: OnlyWhen;
  fields: FormField[];
}

export type FormWho = 'anyone' | 'residents' | 'owners' | 'staff';

/** One form, or a template staff start again for each event or question (docs/forms.md). */
export interface FormDef {
  /** The last part of its address, /forms/<id>. */
  id: string;
  title: string;
  summary: string;
  /**
   * What a filled-in form becomes: a "request" with a number, a private link and a place on the
   * staff desk, or one of the "answers" staff see together, with totals.
   */
  becomes: 'request' | 'answers';
  /** For a request: which kind, such as "architectural". The form then takes that kind's place on /request. */
  kind?: string;
  /** For a request: the question whose answer finishes its title, such as "Exterior change: Fence". */
  subject?: string;
  /** For answers: who can fill it in. "residents" and "owners" sign in and answer once per home. Default "anyone". */
  who?: FormWho;
  /** Staff start it from the desk, each time with its own title, details and closing date. */
  template?: boolean;
  /** What to ask about the person. Anything left out isn't asked. */
  about?: Partial<Record<'name' | 'place' | 'email' | 'phone', 'required' | 'optional'>>;
  /** Something to know before starting. May hold links like [this](/library). */
  note?: string;
  /** Shown after the answers are in. */
  thanks?: string;
  /** The words on the button. */
  button?: string;
  /** Library documents this form stands in for, by id. Their pages point here. */
  replaces?: string[];
  sections: FormSection[];
}

export interface FormsPack {
  forms: FormDef[];
}

/** One line of a reviewer's checklist. */
export interface ReviewItem {
  id: string;
  /** What to check, as something that's true or not: "It's no taller than five feet". */
  label: string;
  hint?: string;
  /** The kinds of change it's for: answers from the request form's subject question. Leave out for every request. */
  for?: string[];
  /** The kinds of home it's for, by home type id. Leave out for all. */
  homes?: string[];
  /** Where the rule is written. */
  source?: { label: string; href?: string };
  /** A question on the request form whose answer helps with this. It's shown beside the line. */
  field?: string;
}

/** reviews.json: the review screen for architectural requests. */
export interface ReviewsPack {
  /** Who decides, as a letter names them: "the Architectural Committee". */
  reviewer: string;
  /** What a reviewer should know first. May hold links. */
  note?: string;
  /** How a decision is made: the vote it takes, and what an email vote needs. May hold links. */
  voting?: string;
  /** What a complete application has. */
  complete: ReviewItem[];
  /** What the rules ask of the change itself. */
  rules: ReviewItem[];
  /** Which kinds of change each topic in the law pack's limits is about. */
  law?: Record<string, string[]>;
  /** Paragraphs for the end of a decision letter. May hold links. */
  letter?: { approved?: string; denied?: string };
}

export interface Pack {
  community: Community;
  /** The community's forms, when the pack has a forms.json (docs/forms.md). */
  forms?: FormDef[];
  /** The architectural review screen, when the pack has a reviews.json (docs/reviews.md). */
  reviews?: ReviewsPack;
  /** The board room, when the pack has a board.json. */
  board?: BoardPack;
  /** Weather in the board room, when the pack has a weather.json. */
  weather?: WeatherPack;
  /** Emergency posts and the emergency page, when the pack has a safety.json. */
  safety?: SafetyPack;
  /** Links to the county's record of each home, and recorded sales, when the pack has a property.json. */
  property?: PropertyPack;
  theme: Theme;
  maintenance?: Maintenance;
  paint?: Paint;
  timeline?: Timeline;
  /** faq.md: the first questions and answers (docs/answers.md). */
  faq?: string;
  pages: Record<string, string>;
  /** The association's own words for the "Your privacy" page, when community.privacy names a file. */
  privacy?: string;
  law?: LawPack;
  /** What this visitor chose, when they did. Never in a built pack: src/look.ts sets it for a request. */
  look?: 'light' | 'dark';
  /** The commit of Porchlight this was built from and when it was made, shown on the Accounts page. Missing when it wasn't built from a checkout. */
  commit?: { id: string; at: string };
  /** Set when the pack has a library.json. The documents themselves live in the records database. */
  library?: { documents: number };
  /** Optional artwork from the pack folder: logo.svg (header) and hero.svg (bottom of the home page banner). */
  assets?: {
    logo?: string;
    hero?: string;
  };
  /**
   * Pictures the pack uses (theme.art, views, timeline, assistant avatar), by their path in the pack folder.
   * The build copies each one to the site's static files under /art/ with a content hash in its name.
   */
  art?: Record<string, ArtFile>;
  /** The stylesheet that names the pack's own fonts, when it has some. */
  fonts?: { css: string };
  /** The script that reads report PDFs in the browser, when the board room takes reports. */
  reader?: { js: string; worker: string };
  /** The script that turns the staff desk's boxes for formatted text into an editor (docs/editor.md). */
  editor?: { js: string };
  /** The script that makes the Copy button beside a field work (copyable in render.ts). */
  copy?: { js: string };
  /** The script that shows the helper's answer on the Ask page, in place of a page of its own (pages-ask.ts). */
  answer?: { js: string };
  /** The 3D map, when the pack has a map/map.json (docs/map.md). */
  map?: BuiltMap;
  /** The AI helper's files for people's own AI apps, when community.assistant.skill is set (skill.ts). */
  skill?: Skill;
  /** What the helper on the site knows about the community whatever the question: the pack's skill/general.md, filled in (ask.ts). */
  helperNotes?: string;
  /** How an AI agent helps with board work, when there is a board room. Only an agent someone signed in can read it (agents.ts). */
  boardGuide?: BoardGuide;
}

/** One of the pack's own fonts (docs/pack-format.md, "Fonts"). */
export interface FontFile {
  family: string;
  /** Such as "fonts/lato-400-latin.woff2". */
  file: string;
  /** Such as "400", or "400 700" for a font that holds every weight between. */
  weight: string;
  style?: 'italic';
  /** The letters it holds, as CSS's unicode-range, so a browser gets only the files a page needs. */
  range?: string;
}

export interface ArtFile {
  /** Where the site serves it, such as "/art/barn-1a2b3c4d.png". */
  src: string;
  width: number;
  height: number;
}
