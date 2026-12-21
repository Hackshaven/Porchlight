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

export interface Pack {
  community: Community;
  theme: Theme;
  maintenance?: Maintenance;
  paint?: Paint;
  timeline?: Timeline;
  faq?: string;
  pages: Record<string, string>;
  law?: LawPack;
  /** Optional artwork from the pack folder: logo.svg (header) and hero.svg (bottom of the home page banner). */
  assets?: {
    logo?: string;
    hero?: string;
  };
}
