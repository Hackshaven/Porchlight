// The community pack: everything that makes one deployment about one neighborhood.
// The app reads only this shape, so the same code serves any community.
// docs/pack-format.md explains each field.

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
}

export interface QuickLink {
  label: string;
  href: string;
}

export interface Community {
  id: string;
  name: string;
  shortName: string;
  place: string;
  lawPack: string;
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
  };
  /**
   * Resident sign-in by emailed code. Leave it out and there is no sign-in or "Your home" page.
   * Needs the records database, an email binding and EMAIL_FROM (docs/signin.md).
   */
  signIn?: {
    /** A sentence or two at the top of the sign-in page: who can sign in and what they'll see. */
    intro?: string;
  };
  porch?: {
    /** Small line above the home page heading, e.g. "A lakeside neighborhood". Defaults to place. */
    tagline?: string;
    /** Common questions shown as chips under the search box. Relative paths or https links. */
    quickLinks?: QuickLink[];
  };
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
  };
  fonts: {
    display: string;
    body: string;
    googleFontsCss?: string;
  };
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

export interface Maintenance {
  source: string;
  parts: Part[];
  look?: Record<string, HouseLook>;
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
  source?: { label?: string; url?: string };
  /** Labels for page ranges in a file that bundles several documents. */
  parts?: Array<{ from: number; to: number; label: string }>;
}

export interface LibraryManifest {
  documents: LibraryEntry[];
}

export interface Pack {
  community: Community;
  theme: Theme;
  maintenance?: Maintenance;
  paint?: Paint;
  timeline?: Timeline;
  faq?: string;
  pages: Record<string, string>;
  law?: LawPack;
  /** Set when the pack has a library.json. The documents themselves live in the records database. */
  library?: { documents: number };
  /** Optional artwork from the pack folder: logo.svg (header) and hero.svg (bottom of the home page banner). */
  assets?: {
    logo?: string;
    hero?: string;
  };
}
