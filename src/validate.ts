import { BANNER_MOVES, CLIMATE_SECTIONS, DISCLOSURE_FROM, FIELD_TYPES, LIBRARY_KINDS, SKY_WORDS, SPOTS, TEXT_FROM, type BannerWeather, type BoardPack, type DisclosureItem, type DisclosureWay, type FieldType, type FormDef, type FormField, type HoldReason, type LibraryManifest, type OnlyWhen, type Pack, type PropertyPack, type RecordsRequestRules, type WeatherPack, type Who } from './types.ts';
import { ABOUT_KEYS, FORM_MAX, perHome } from './forms.ts';
import { readAnswerFile } from './answers.ts';
import { artReferences, pagePictures } from './art.ts';
import { contrast } from './banner.ts';
import { isDay } from './clocks.ts';
import { fontProblems } from './fonts.ts';
import { QUILT_SETS } from './quilts.ts';
import { KINDS } from './requests.ts';
import { THIS_SITE } from './privacy.ts';
import { guideProblems, skillProblems } from './skill.ts';
import { DAY_OF_YEAR } from './weather-now.ts';

const WHO: Who[] = ['association', 'owner', 'shared', 'ask'];
const HEX = /^#[0-9a-fA-F]{6}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const POS = '(?:\\d{1,3}(?:\\.\\d+)?%|left|center|right|top|bottom)';
const FOCUS = new RegExp(`^${POS}(?: ${POS})?$`);

function str(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

/** Artwork is served from the site's own address, so it must be plain drawing: no script, no outside links. */
export function svgProblems(name: string, svg: string): string[] {
  const problems: string[] = [];
  if (!/^\s*<svg[\s>]/i.test(svg)) problems.push(`${name} must start with <svg`);
  if (/<script|<foreignObject|<iframe|<embed|<object/i.test(svg)) problems.push(`${name} must not contain script or embedded content`);
  if (/\son[a-z]+\s*=/i.test(svg)) problems.push(`${name} must not contain event handlers`);
  if (/(href|src)\s*=\s*["']\s*(?!#)/i.test(svg)) problems.push(`${name} must not link to other files; use # references only`);
  if (svg.length > 200_000) problems.push(`${name} is over 200 KB`);
  return problems;
}

function linkOk(href: string): boolean {
  return /^\/(?!\/)/.test(href) || href.startsWith('https://');
}

/** Checks community.mail: the domain, and an address for each office. */
function mailProblems(mail: unknown): string[] {
  if (typeof mail !== 'object' || mail === null || Array.isArray(mail)) return ['community.mail must have a domain and offices'];
  const { domain, offices } = mail as Record<string, unknown>;
  const errors: string[] = [];
  if (!str(domain) || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) errors.push('community.mail.domain must be what comes after the @, in small letters, such as example.org');
  if (!Array.isArray(offices) || !offices.length || offices.length > 20) return [...errors, 'community.mail.offices needs 1 to 20 offices, such as { "id": "secretary", "name": "Secretary" }'];
  const seen = new Set<string>();
  for (const o of offices as Array<Record<string, unknown> | null>) {
    // A plus sign starts the part of an address that says whose answer it is, so the office can't have one.
    if (!str(o?.id) || !/^[a-z0-9](?:[a-z0-9.-]{0,28}[a-z0-9])?$/.test(o.id) || o.id.includes('..')) errors.push('community.mail.offices: each id is what comes before the @, up to 30 small letters, numbers, dots and dashes');
    else if (seen.has(o.id)) errors.push(`community.mail.offices has ${o.id} twice`);
    else seen.add(o.id);
    if (!str(o?.name) || o.name.length > 40 || /["<>@\n]/.test(o.name)) errors.push('community.mail.offices: each name is up to 40 characters, such as "Secretary"');
  }
  return errors;
}

/** Checks community.privacy, and the association's own page when it has one. */
function privacyProblems(pack: Pack): string[] {
  const p = pack.community.privacy as unknown;
  if (typeof p !== 'object' || p === null || Array.isArray(p)) return ['community.privacy must be an object, such as {}'];
  const errors: string[] = [];
  const given = p as Record<string, unknown>;
  // These finish a sentence of the page's, so a period would land in the middle of it.
  for (const k of ['readers', 'caretaker']) {
    const v = given[k];
    if (v !== undefined && (!str(v) || v.length > 160 || /[.!?]\s*$/.test(v))) errors.push(`community.privacy.${k} must be a few words with no period at the end, such as "a volunteer on the board"`);
  }
  for (const k of ['kept', 'ask']) {
    const v = given[k];
    if (v === undefined) continue;
    if (!str(v) || v.length > 400 || !/[.!?]\s*$/.test(v)) errors.push(`community.privacy.${k} must be whole sentences, 400 characters or fewer`);
    else for (const [, href] of v.matchAll(LINKS)) if (!linkOk(href) && !/^(mailto|tel):/.test(href)) errors.push(`community.privacy.${k} links to "${href}"; use an address on this site such as /request, or https`);
  }
  if (given.adopted !== undefined && !(str(given.adopted) && isDay(given.adopted))) errors.push('community.privacy.adopted must be the day the board adopted the page, such as 2027-02-10');
  if (given.file !== undefined) {
    if (!str(given.file)) errors.push('community.privacy.file must be a file path, such as pages/privacy.md');
    else if (!str(pack.privacy)) errors.push(`community.privacy.file: there is nothing in ${given.file}`);
    else {
      if (/^\s*# /.test(pack.privacy)) errors.push(`${given.file}: leave out the title. The page is always called "Your privacy"`);
      if (pack.privacy.replace(THIS_SITE, '').includes('{{')) errors.push(`${given.file} can have {{this-site}} once, on a line of its own, and nothing else in {{ }}`);
      // Those words are the site's, so with the site's words left out nobody would see these.
      if (!THIS_SITE.test(pack.privacy)) for (const k of ['readers', 'caretaker', 'kept', 'ask']) if (given[k] !== undefined) errors.push(`community.privacy.${k} shows only where ${given.file} has a line that says {{this-site}}`);
    }
  }
  return errors;
}

const DARK_COLORS = ['brand', 'onBrand', 'surface', 'raised', 'ink', 'inkMuted', 'accent', 'line', 'tint', 'warmTint'] as const;

/** The dark colors are checked for contrast too, since few people look at every page in both. */
function darkProblems(pack: Pack): string[] {
  const colors = pack.theme.dark?.colors as Partial<Record<string, unknown>> | undefined;
  if (typeof colors !== 'object' || colors === null) return ['theme.dark needs colors, the same ten as theme.colors'];
  const errors: string[] = [];
  for (const k of DARK_COLORS) if (!HEX.test(String(colors[k]))) errors.push(`theme.dark.colors.${k} must be a #rrggbb color`);
  for (const [k, v] of Object.entries(colors)) {
    if (k === 'highlight' ? !HEX.test(String(v)) : !(DARK_COLORS as readonly string[]).includes(k)) errors.push(k === 'highlight' ? 'theme.dark.colors.highlight must be a #rrggbb color' : `theme.dark.colors.${k} isn't a color the dark can change`);
  }
  const art = pack.theme.dark?.art;
  const known = new Set(artReferences(pack).filter((r) => r.where !== 'theme.dark.art').map((r) => r.file));
  if (art !== undefined && (typeof art !== 'object' || art === null || Array.isArray(art))) errors.push('theme.dark.art must be an object, such as { "art/view.png": "art/view-dark.png" }');
  else for (const file of Object.keys(art || {})) if (!known.has(file)) errors.push(`theme.dark.art: "${file}" isn't a picture this pack uses`);
  if (errors.length) return errors;
  const c = colors as Record<(typeof DARK_COLORS)[number], string>;
  const pairs = [
    ...(['ink', 'inkMuted', 'brand', 'accent'] as const).flatMap((text) => (['surface', 'raised', 'tint', 'warmTint'] as const).map((on) => [text, on] as const)),
    ...(['brand', 'accent'] as const).map((on) => ['onBrand', on] as const),
  ];
  for (const [text, on] of pairs) {
    const ratio = contrast(c[text], c[on]);
    if (ratio < 4.5) errors.push(`theme.dark.colors.${text} on ${on} is ${ratio.toFixed(1)} to 1; text needs 4.5 to 1`);
  }
  if (contrast(c.surface, '#ffffff') < contrast(c.surface, '#000000')) errors.push('theme.dark.colors.surface must be a dark color');
  return errors;
}

/** Checks a built pack and returns a list of problems. An empty list means the pack is usable. */
export function validatePack(pack: Pack): string[] {
  const errors: string[] = [];
  const c = pack.community as Pack['community'] | undefined;
  if (!c) return ['community.json is missing'];

  for (const key of ['id', 'name', 'shortName', 'place', 'disclaimer'] as const) {
    if (!str(c[key])) errors.push(`community.${key} is required`);
  }
  if (c.lawPack !== undefined && (typeof c.lawPack !== 'string' || !SLUG.test(c.lawPack))) errors.push('community.lawPack must be the name of a folder in packs/law, such as us-co, or left out');
  if (str(c.id) && !SLUG.test(c.id)) errors.push('community.id must be lower case letters, digits and dashes');
  if (!Array.isArray(c.homeTypes) || c.homeTypes.length === 0) errors.push('community.homeTypes needs at least one home type');
  if (!c.contacts || !str(c.contacts.emergency)) errors.push('community.contacts.emergency is required');
  if (c.timeZone !== undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: c.timeZone });
    } catch {
      errors.push(`community.timeZone "${c.timeZone}" is not a time zone name such as America/Denver`);
    }
  }

  if (c.assistant !== undefined) {
    if (!str(c.assistant.name) || c.assistant.name.length > 30) errors.push('community.assistant.name is required and must be 30 characters or fewer');
    if (c.assistant.intro !== undefined && (!str(c.assistant.intro) || c.assistant.intro.length > 400)) errors.push('community.assistant.intro must be 400 characters or fewer');
    if (c.assistant.skill !== undefined) errors.push(...(pack.skill ? skillProblems(pack.skill) : ['community.assistant.skill must be an object with a version, such as { "version": "2027-01-15" }']));
  }
  if (c.signIn !== undefined) {
    if (typeof c.signIn !== 'object' || c.signIn === null) errors.push('community.signIn must be an object, such as {}');
    else if (c.signIn.intro !== undefined && (!str(c.signIn.intro) || c.signIn.intro.length > 400)) errors.push('community.signIn.intro must be 400 characters or fewer');
  }

  if (c.calendar !== undefined) {
    if (typeof c.calendar !== 'object' || c.calendar === null) errors.push('community.calendar must be an object, such as {}');
    else if (c.calendar.intro !== undefined) {
      if (!str(c.calendar.intro) || c.calendar.intro.length > 400) errors.push('community.calendar.intro must be 400 characters or fewer');
      else for (const [, href] of c.calendar.intro.matchAll(LINKS)) if (!linkOk(href) && !/^(mailto|tel):/.test(href)) errors.push(`community.calendar.intro links to "${href}"; use an address on this site such as /library, or https`);
    }
  }

  if (c.privacy !== undefined) errors.push(...privacyProblems(pack));

  if (c.neighbors !== undefined && c.neighborsTrial !== undefined) errors.push('community.json can have neighbors or neighborsTrial, not both');
  for (const key of ['neighbors', 'neighborsTrial'] as const) {
    const n = c[key];
    if (n === undefined) continue;
    if (typeof n !== 'object' || n === null) {
      errors.push(`community.${key} must be an object, such as {}`);
      continue;
    }
    if (!c.signIn) errors.push(`community.${key} is for people linked to a home, so community.json needs signIn`);
    const { intro, quilts } = n;
    if (intro !== undefined && (!str(intro) || intro.length > 200)) errors.push(`community.${key}.intro must be 200 characters or fewer`);
    if (quilts !== undefined) {
      if (!Array.isArray(quilts) || quilts.length !== QUILT_SETS) errors.push(`community.${key}.quilts must have ${QUILT_SETS} sets of colors`);
      else for (const q of quilts) if (!str(q?.name) || q.name.length > 20 || ![q.main, q.center, q.accent, q.ground].every((v) => HEX.test(String(v)))) errors.push(`community.${key}.quilts entries need a name of 20 characters or fewer, and main, center, accent and ground as #rrggbb colors`);
    }
  }

  if (c.visits !== undefined && (typeof c.visits !== 'object' || c.visits === null)) errors.push('community.visits must be an object, such as {}');

  if (c.mail !== undefined) errors.push(...mailProblems(c.mail));

  const homeTypeIds = new Set((c.homeTypes || []).map((h) => h.id));

  for (const link of c.porch?.quickLinks || []) {
    if (!str(link.label) || !str(link.href)) errors.push('community.porch.quickLinks entries need a label and an href');
    else if (!linkOk(link.href)) errors.push(`quick link "${link.label}" must be a path like /faq?q=bins or an https address`);
  }

  const t = pack.theme as Pack['theme'] | undefined;
  if (!t) {
    errors.push('theme.json is missing');
  } else {
    for (const [k, v] of Object.entries(t.colors || {})) {
      if (!HEX.test(String(v))) errors.push(`theme.colors.${k} must be a #rrggbb color`);
    }
    if (t.dark !== undefined) errors.push(...darkProblems(pack));
    if (!t.fonts || !str(t.fonts.display) || !str(t.fonts.body)) errors.push('theme.fonts.display and theme.fonts.body are required');
    if (t.fonts?.googleFontsCss && !t.fonts.googleFontsCss.startsWith('https://fonts.googleapis.com/')) {
      errors.push('theme.fonts.googleFontsCss must be a fonts.googleapis.com address');
    }
    if (t.fonts?.files !== undefined) errors.push(...fontProblems(t.fonts.files));
    if (t.fonts?.files && t.fonts.googleFontsCss) errors.push('theme.fonts has both files and googleFontsCss; keep files, and the site asks Google for nothing');
    if (t.divider !== undefined && t.divider !== 'rails' && t.divider !== 'row') errors.push('theme.divider must be "rails", "row" or left out');
    const rise = t.art?.homeBanner?.rise;
    if (rise !== undefined && !(typeof rise === 'number' && rise >= 1 && rise <= 40)) errors.push('theme.art.homeBanner.rise must be a number from 1 to 40');
    if (t.art?.homeBanner?.weather !== undefined) errors.push(...bannerProblems(t.art.homeBanner.weather, pack.art));
    for (const [key, banner] of Object.entries(t.art || {})) {
      if (!['logoLarge', 'homeBanner', 'pageBanner', 'footer', 'icon'].includes(key)) errors.push(`theme.art.${key} isn't a known picture; use logoLarge, homeBanner, pageBanner, footer or icon`);
      if (!banner || !str(banner.file)) errors.push(`theme.art.${key} needs a file`);
      const focus = (banner as { focus?: unknown })?.focus;
      if (focus !== undefined && !FOCUS.test(String(focus))) errors.push(`theme.art.${key}.focus must look like "25% 40%" or "center"`);
      const alt = (banner as { alt?: unknown })?.alt;
      if (alt !== undefined && (typeof alt !== 'string' || alt.length > 200)) errors.push(`theme.art.${key}.alt must be text of 200 characters or fewer`);
    }
  }

  const icon = t?.art?.icon?.file;
  const drawn = icon ? pack.art?.[icon] : undefined;
  if (icon && (!/\.png$/i.test(icon) || (drawn && (drawn.width !== drawn.height || drawn.width < 180)))) errors.push('theme.art.icon must be a square PNG of 180 px or more');

  if (pack.faq !== undefined && Array.isArray(c.homeTypes)) errors.push(...readAnswerFile(pack.faq, c.homeTypes).problems.map((p) => `faq.md: ${p}`));

  if (pack.maintenance) {
    const seen = new Set<string>();
    for (const p of pack.maintenance.parts || []) {
      if (!str(p.id) || !SLUG.test(p.id)) errors.push(`maintenance part "${p.id}" needs a slug id`);
      if (seen.has(p.id)) errors.push(`maintenance part "${p.id}" is listed twice`);
      if (p.words !== undefined && !(Array.isArray(p.words) && p.words.length <= 20 && p.words.every((w) => str(w) && w.length <= 40))) errors.push(`maintenance part "${p.id}" needs words as a list of up to 20 short names`);
      seen.add(p.id);
      if (p.spot !== undefined && !(SPOTS as readonly string[]).includes(p.spot)) {
        errors.push(`maintenance part "${p.id}" has spot "${p.spot}"; use one of ${SPOTS.join(', ')}`);
      }
      for (const [type, rule] of Object.entries(p.byHomeType || {})) {
        if (!homeTypeIds.has(type)) errors.push(`maintenance part "${p.id}" names unknown home type "${type}"`);
        if (!WHO.includes(rule.who)) errors.push(`maintenance part "${p.id}" (${type}) has who "${rule.who}"; use ${WHO.join(', ')}`);
        if (!str(rule.what) || !str(rule.approval)) errors.push(`maintenance part "${p.id}" (${type}) needs what and approval`);
      }
    }
  }

  const partIds = new Set((pack.maintenance?.parts || []).map((p) => p.id));
  const viewIds = new Set<string>();
  for (const v of pack.maintenance?.views || []) {
    const name = `maintenance view "${v?.id}"`;
    if (!str(v?.id) || !SLUG.test(v.id)) {
      errors.push(`${name} needs an id of lower case letters, digits and dashes`);
      continue;
    }
    if (viewIds.has(v.id)) errors.push(`${name} is listed twice`);
    viewIds.add(v.id);
    if (!str(v.label) || v.label.length > 40) errors.push(`${name} needs a label of 40 characters or fewer`);
    if (!homeTypeIds.has(v.homeType)) errors.push(`${name} names unknown home type "${v.homeType}"`);
    if (!str(v.file)) errors.push(`${name} needs a file`);
    if (!str(v.alt) || v.alt.length > 300) errors.push(`${name} needs alt text (what the picture shows) of 300 characters or fewer`);
    if (v.caption !== undefined && (!str(v.caption) || v.caption.length > 300)) errors.push(`${name}: caption must be 300 characters or fewer`);
    const pins = Object.entries(v.pins || {});
    if (pins.length === 0 || pins.length > 20) errors.push(`${name} needs between 1 and 20 pins`);
    for (const [part, at] of pins) {
      if (!partIds.has(part)) errors.push(`${name} pins unknown part "${part}"`);
      if (!Array.isArray(at) || at.length !== 2 || !at.every((n) => typeof n === 'number' && n >= 0 && n <= 100)) {
        errors.push(`${name}: the pin for "${part}" must be [left, top] in percent, each 0 to 100`);
      }
    }
  }

  for (const [type, look] of Object.entries(pack.maintenance?.look || {})) {
    if (!homeTypeIds.has(type)) errors.push(`maintenance.look names unknown home type "${type}"`);
    for (const [k, v] of Object.entries(look)) {
      if (!HEX.test(String(v))) errors.push(`maintenance.look.${type}.${k} must be a #rrggbb color`);
    }
  }

  if (pack.paint) {
    const codes = new Set((pack.paint.colors || []).map((x) => x.name));
    for (const g of pack.paint.groups || []) {
      for (const [part, color] of Object.entries(g.parts || {})) {
        if (!codes.has(color) && !/confirm/i.test(color)) errors.push(`paint group ${g.id}: ${part} uses "${color}", which is not in paint.colors`);
      }
    }
    const typeIds = new Set((c.homeTypes || []).map((h) => h.id));
    for (const c of pack.paint.colors || []) {
      if (c.hex !== undefined && !/^#[0-9A-Fa-f]{6}$/.test(String(c.hex))) errors.push(`paint color "${c.name}": hex must look like #6B8460`);
    }
    if (pack.paint.chipNote !== undefined && (!str(pack.paint.chipNote) || pack.paint.chipNote.length > 400)) errors.push('paint.chipNote must be text of 400 characters or fewer');
    for (const [type, note] of Object.entries(pack.paint.typeNotes || {})) {
      if (!typeIds.has(type)) errors.push(`paint.typeNotes: "${type}" is not a home type id`);
      if (!str(note) || note.length > 400) errors.push(`paint.typeNotes.${type} must be text of 400 characters or fewer`);
    }
  }

  for (const key of ['picture', 'panorama'] as const) {
    const pic = pack.timeline?.[key];
    if (pic === undefined) continue;
    if (!str(pic.file)) errors.push(`timeline.${key} needs a file`);
    if (pic.alt !== undefined && (typeof pic.alt !== 'string' || pic.alt.length > 300)) errors.push(`timeline.${key}.alt must be 300 characters or fewer`);
    if (pic.caption !== undefined && (!str(pic.caption) || pic.caption.length > 300)) errors.push(`timeline.${key}.caption must be 300 characters or fewer`);
  }
  if (c.assistant?.avatar !== undefined && !str(c.assistant.avatar)) errors.push('community.assistant.avatar must be a file path, such as art/helper.png');

  for (const ref of c.pages || []) {
    if (!SLUG.test(ref.slug)) errors.push(`page "${ref.slug}" needs a slug`);
    if (!(ref.slug in pack.pages)) errors.push(`page "${ref.slug}" has no file ${ref.file}`);
    if (ref.intro !== undefined && (!str(ref.intro) || ref.intro.length > 300)) errors.push(`page "${ref.slug}" intro must be 300 characters or fewer`);
    if (ref.footer !== undefined && typeof ref.footer !== 'boolean') errors.push(`page "${ref.slug}" footer must be true or false`);
    for (const pic of pagePictures(pack.pages[ref.slug] ?? '')) {
      if (!str(pic.alt)) errors.push(`page "${ref.slug}" needs alt text for ${pic.file}`);
    }
  }

  for (const [name, svg] of Object.entries(pack.assets || {})) {
    if (typeof svg === 'string') errors.push(...svgProblems(`${name}.svg`, svg));
  }

  if (pack.board) errors.push(...boardProblems(pack.board));
  if (pack.boardGuide) errors.push(...guideProblems(pack.boardGuide));
  if (pack.board?.records !== undefined) errors.push(...recordsProblems(pack));
  if (pack.weather) {
    errors.push(...weatherProblems(pack.weather));
    if (!pack.board) errors.push('weather.json shows in the board room, so the pack needs a board.json too');
  }
  if (pack.safety !== undefined) errors.push(...safetyProblems(pack));
  if (pack.property) {
    errors.push(...propertyProblems(pack.property, pack.map && pack.map.manifest.areas.flatMap((a) => a.addresses.map((h) => h.name))));
    if (pack.property.sales && !pack.board?.reports) errors.push('property.sales shows with the money pages, so board.json needs reports too');
  }
  if (pack.forms !== undefined) errors.push(...formProblems(pack));

  if (pack.reviews !== undefined) errors.push(...reviewProblems(pack));

  if (pack.law) {
    for (const l of pack.law.limits || []) {
      if (!str(l?.topic) || !str(l.label) || !str(l.text) || !str(l.citation) || !/^https:\/\//.test(String(l.url))) errors.push(`law limit "${l?.label}" needs a topic, a label, text, a citation and an https url`);
    }
    for (const clock of pack.law.clocks || []) {
      if (!(clock.days > 0) || !str(clock.citation)) errors.push(`law clock "${clock.id}" needs days and a citation`);
    }
    const { disclosures, requests } = pack.law;
    if (disclosures) {
      if (!wholeDays(disclosures.days) || !str(disclosures.citation)) errors.push('the law pack\'s disclosures need days and a citation');
      if (disclosures.about !== undefined && !str(disclosures.about)) errors.push('law disclosures: about must be text');
      errors.push(...itemProblems('law disclosures', disclosures.items, []), ...wayProblems('law disclosures', disclosures.ways));
    }
    if (requests) errors.push(...requestProblems(requests));
    for (const link of [disclosures?.link, requests?.link]) if (link !== undefined && !/^https:\/\//.test(String(link))) errors.push(`law link "${link}" must start with https://`);
  }
  return errors;
}

const wholeDays = (n: unknown): boolean => Number.isInteger(n) && Number(n) > 0 && Number(n) <= 366;

/** Checks a list of things owners get each year. One whose id is in `known` changes that item, so it can leave things out. */
function itemProblems(where: string, items: unknown, known: string[]): string[] {
  if (!Array.isArray(items) || items.length > 80) return [`${where}: items must be a list of up to 80`];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const i of items as Array<Partial<DisclosureItem> | null>) {
    if (!i || !str(i.id) || !SLUG.test(i.id)) {
      errors.push(`${where}: "${i?.id}" needs an id of lower case letters, digits and dashes`);
      continue;
    }
    const bad = (text: string) => errors.push(`${where}: "${i.id}" ${text}`);
    if (seen.has(i.id)) bad('is listed twice');
    seen.add(i.id);
    for (const [key, max] of [['label', 160], ['group', 60]] as const) {
      if (i[key] === undefined && known.includes(i.id)) continue;
      if (!str(i[key]) || i[key].length > max) bad(`needs a ${key} of ${max} characters or fewer`);
    }
    for (const [, word] of String(i.label || '').matchAll(/\{([^}]*)\}/g)) if (word !== 'this' && word !== 'last') bad(`has {${word}} in its label. Only {this} and {last} turn into years`);
    if (i.about !== undefined && (!str(i.about) || i.about.length > 400)) bad('needs an about of 400 characters or fewer, or none');
    if (i.citation !== undefined && (!str(i.citation) || i.citation.length > 160)) bad('needs a citation of 160 characters or fewer, or none');
    if (i.link !== undefined && !/^https:\/\//.test(String(i.link))) bad('link must start with https://');
    if (i.standing !== undefined && typeof i.standing !== 'boolean') bad('standing must be true or false');
    if (i.from !== undefined && !DISCLOSURE_FROM.includes(i.from)) bad(`from must be ${DISCLOSURE_FROM.join(', ')}`);
    if (i.library !== undefined && (!Array.isArray(i.library) || !i.library.every(str))) bad('library must be a list of document ids');
  }
  return errors;
}

function wayProblems(where: string, ways: unknown): string[] {
  if (!Array.isArray(ways) || ways.length > 8) return [`${where}: ways must be a list of up to 8`];
  const errors = (ways as Array<DisclosureWay | null>).filter((w) => !w || !str(w.id) || !SLUG.test(w.id) || !str(w.label) || w.label.length > 120 || (w.about !== undefined && !str(w.about))).map((w) => `${where}: way "${w?.id}" needs an id and a label of 120 characters or fewer`);
  for (const w of ways as Array<DisclosureWay | null>) if (w?.tell !== undefined && typeof w.tell !== 'boolean') errors.push(`${where}: way "${w.id}" tell must be true or false`);
  if (new Set((ways as DisclosureWay[]).map((w) => w?.id)).size < ways.length) errors.push(`${where}: two ways have the same id`);
  return errors;
}

/** Checks a law pack's rules for answering records requests. */
function requestProblems(r: RecordsRequestRules): string[] {
  const errors: string[] = [];
  if (!str(r.citation)) errors.push("the law pack's rules for records requests need a citation");
  if (r.rules !== undefined && (!Array.isArray(r.rules) || !r.rules.every(str))) errors.push('law records requests: rules must be a list of sentences');
  if (r.certified !== undefined && (!isGroup(r.certified) || !wholeDays(r.certified.days) || !str(r.certified.text))) errors.push('law records requests: certified needs days and a text');
  const seen = new Set<string>();
  for (const key of ['may', 'must'] as const) {
    const reasons: unknown = r[key] ?? [];
    if (!Array.isArray(reasons)) errors.push(`law records requests: ${key} must be a list of reasons`);
    else for (const x of reasons as Array<Partial<HoldReason> | null>) {
      if (!x || !str(x.id) || !SLUG.test(x.id) || !str(x.label) || [x.short, x.citation].some((t) => t !== undefined && !str(t))) errors.push(`law records request reason "${x?.id}" needs an id and a label, and any short label or citation has to be text`);
      else if (seen.has(x.id)) errors.push(`law records request reason "${x.id}" is listed twice`);
      else seen.add(x.id);
    }
  }
  return errors;
}

/** Checks board.records against the law pack's lists. */
export function recordsProblems(pack: Pack): string[] {
  const own = pack.board!.records!;
  if (!isGroup(own)) return ['board.records must be a group of settings, such as {}'];
  const errors: string[] = [];
  const law = pack.law?.disclosures;
  // A mistake in the law pack's own list is named where that list is checked.
  const known = (Array.isArray(law?.items) ? law.items : []).map((i) => i?.id).filter(str);
  if (own.yearStarts !== undefined && !isDay(`2027-${own.yearStarts}`)) errors.push('board.records.yearStarts must be a month and day such as "07-01"');
  if (own.days !== undefined && !wholeDays(own.days)) errors.push('board.records.days must be a number of days');
  if (own.sources !== undefined && (!isGroup(own.sources) || !Object.entries(own.sources).every(([k, v]) => (k === 'disclosures' || k === 'requests') && str(v) && v.length <= 160))) errors.push('board.records.sources can have "disclosures" and "requests", each 160 characters or fewer');
  if (own.items !== undefined) errors.push(...itemProblems('board.records', own.items, known));
  if (own.ways !== undefined) errors.push(...wayProblems('board.records', own.ways));
  if (own.leaveOut !== undefined) {
    if (!Array.isArray(own.leaveOut)) errors.push('board.records.leaveOut must be a list of ids');
    else for (const id of own.leaveOut) if (!known.includes(id)) errors.push(`board.records.leaveOut: "${id}" isn't in the law pack's list`);
  }
  if (own.items?.length && !own.days && !law) errors.push('board.records needs days, the time after a fiscal year ends to give these to owners');
  return errors;
}

const COLUMN_KEY = /^[a-z][a-z0-9_]{0,29}$/;
/** A heading as imports compare it: case and extra spaces ignored. */
const heading = (label: string) => label.replace(/\s+/g, ' ').trim().toLowerCase();

/** Checks board.json. */
export function boardProblems(board: BoardPack): string[] {
  const errors: string[] = [];
  if (board.prototype !== undefined && (!str(board.prototype) || board.prototype.length > 400)) errors.push('board.prototype must be a note of 400 characters or fewer');
  for (const [part, kind] of [['projects', 'project'], ['calendar', 'date']] as const) {
    const cols = board[part]?.columns;
    if (cols === undefined) continue;
    if (!Array.isArray(cols) || cols.length > 30) {
      errors.push(`board.${part}.columns must be a list of up to 30 columns`);
      continue;
    }
    const keys = new Set<string>();
    const labels = new Set<string>();
    for (const col of cols) {
      if (!col || !str(col.key) || !COLUMN_KEY.test(col.key)) errors.push(`board.${part}.columns: "${col?.key}" needs a key of lowercase letters, digits and _`);
      else if (keys.has(col.key)) errors.push(`board.${part}.columns has "${col.key}" twice`);
      if (!col || !str(col.label) || col.label.length > 80) errors.push(`board.${part}.columns: "${col?.key}" needs a label of 80 characters or fewer`);
      else if (labels.has(heading(col.label))) errors.push(`board.${part}.columns has the label "${col.label}" twice`);
      if (col?.choices !== undefined) {
        const value = (c: unknown) => (typeof c === 'string' ? c : (c as { value?: unknown } | null)?.value);
        const label = (c: unknown) => (typeof c === 'string' ? c : (c as { label?: unknown } | null)?.label);
        const list = Array.isArray(col.choices) ? col.choices : null;
        if (!list || list.length > 60 || !list.every((c) => str(value(c)) && str(label(c)) && String(value(c)).length <= 400)) errors.push(`board.${part}.columns: "${col.key}" choices must be a list of up to 60 words, or of { "value", "label" }`);
        else if (new Set(list.map((c) => String(value(c)).toLowerCase())).size < list.length) errors.push(`board.${part}.columns: "${col.key}" has the same choice twice`);
        if (col.long || ['id', 'title', 'date', 'time', 'due', 'links'].includes(col.key)) errors.push(`board.${part}.columns: "${col.key}" can't be a menu`);
      }
      if (col?.more && ['id', 'title', 'date'].includes(col.key)) errors.push(`board.${part}.columns: "${col.key}" can't be under More details`);
      if (col?.key) keys.add(col.key);
      if (str(col?.label)) labels.add(heading(col.label));
    }
    for (const need of kind === 'project' ? ['title'] : ['date', 'title']) {
      if (!cols.some((c) => c?.key === need && !c.skip)) errors.push(`board.${part}.columns needs a "${need}" column`);
    }
    if (kind === 'project' && cols.some((c) => c?.key === 'date')) errors.push('board.projects.columns: use "due" for a project\'s date');
  }
  for (const list of [board.projects?.waiting, board.projects?.done, board.calendar?.meetings]) {
    if (list !== undefined && (!Array.isArray(list) || !list.every(str))) errors.push('board status and meeting lists must be lists of words');
  }
  const reports = board.reports;
  if (reports !== undefined) {
    if (!reports || typeof reports !== 'object' || Array.isArray(reports)) return [...errors, 'board.reports must be a group of settings, such as {}'];
    for (const kind of ['financials', 'management'] as const) {
      const s = reports[kind];
      if (s === undefined) continue;
      if (!s || !Number.isInteger(s.due) || s.due < 1 || s.due > 28) errors.push(`board.reports.${kind}.due must be a day of the month from 1 to 28`);
      if (s?.from !== undefined && !(str(s.from) && /^\d{4}-(0[1-9]|1[0-2])$/.test(s.from))) errors.push(`board.reports.${kind}.from must be a month such as "2027-01"`);
    }
    if (reports.reviewer !== undefined && (!str(reports.reviewer) || reports.reviewer.length > 60)) errors.push('board.reports.reviewer must be 60 characters or fewer, such as "the Treasurer"');
    if (reports.known !== undefined && (!Array.isArray(reports.known) || !reports.known.every(str))) errors.push('board.reports.known must be a list of names');
    if (reports.insuredLimit !== undefined && !(Number(reports.insuredLimit) > 0)) errors.push('board.reports.insuredLimit must be an amount in dollars');
  }
  const named = board.minutes?.namedVotes;
  if (board.minutes !== undefined && (!board.minutes || typeof board.minutes !== 'object' || Array.isArray(board.minutes))) errors.push('board.minutes must be a group of settings, such as {}');
  if (named !== undefined) {
    if (!Array.isArray(named?.words) || !named.words.length || named.words.length > 30 || !named.words.every((w) => str(w) && w.trim().length > 2 && w.length <= 60)) errors.push('board.minutes.namedVotes.words must be a list of 1 to 30 words or phrases, each of 3 to 60 characters');
    if (!str(named?.source) || named.source.length > 160 || /[[\]\n]/.test(named.source)) errors.push('board.minutes.namedVotes.source must name the rule in 160 characters or fewer, without square brackets');
  }
  if (board.coming !== undefined && !Array.isArray(board.coming)) {
    errors.push('board.coming must be a list of ideas');
    return errors;
  }
  const ids = new Set<string>();
  for (const idea of board.coming || []) {
    if (!idea || !str(idea.id) || !SLUG.test(idea.id) || !str(idea.title) || !str(idea.text)) errors.push('board.coming: each idea needs an id, a title and a text');
    else if (ids.has(idea.id)) errors.push(`board.coming has "${idea.id}" twice`);
    else ids.add(idea.id);
  }
  return errors;
}

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const isGroup = (v: unknown): boolean => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Checks the layers that let the home page's banner show the weather. */
export function bannerProblems(b: BannerWeather, art?: Pack['art']): string[] {
  const errors: string[] = [];
  const at = 'theme.art.homeBanner.weather';
  if (!isGroup(b)) return [`${at} must be a group of settings`];
  const percent = (v: unknown, low: number, high: number) => typeof v === 'number' && v >= low && v <= high;
  if (!str(b.land)) errors.push(`${at}.land must be the banner with a clear sky, such as "art/banner-land.svg"`);
  if (!percent(b.horizon, 5, 95)) errors.push(`${at}.horizon must be a number from 5 to 95`);
  if (b.sun !== undefined && !(isGroup(b.sun) && (b.sun.left === undefined || percent(b.sun.left, 0, 100)) && (b.sun.size === undefined || percent(b.sun.size, 1, 30)))) errors.push(`${at}.sun takes left (0 to 100) and size (1 to 30)`);
  if (b.moon !== undefined && !(isGroup(b.moon) && (b.moon.left === undefined || percent(b.moon.left, 0, 100)))) errors.push(`${at}.moon takes left (0 to 100)`);
  const daysOk = (days: unknown) => Array.isArray(days) && days.length > 0 && days.every((d) => d === 'thanksgiving-week' || (str(d) && d.split('/').length <= 2 && d.split('/').every((p) => DAY_OF_YEAR.test(p))));
  const DAYS = 'days such as "07-04", "10-25/10-31" or "thanksgiving-week"';
  if (b.fireworks !== undefined && !daysOk(b.fireworks)) errors.push(`${at}.fireworks must be a list of ${DAYS}`);
  if (b.extras !== undefined && (!Array.isArray(b.extras) || b.extras.length > 40)) errors.push(`${at}.extras must be a list of up to 40 pictures`);
  const extras = Array.isArray(b.extras) ? b.extras : [];
  for (const x of extras) {
    const name = `${at}.extras: "${x?.file}"`;
    if (!str(x?.file)) errors.push(`${at}.extras: each needs a file`);
    if (x?.days !== undefined && !daysOk(x.days)) errors.push(`${name} needs ${DAYS}`);
    if (x?.when !== undefined && !(Array.isArray(x.when) && x.when.every((w) => (SKY_WORDS as readonly string[]).includes(w)))) errors.push(`${name}: when takes ${SKY_WORDS.join(', ')}`);
    if (x?.move !== undefined && !(BANNER_MOVES as readonly string[]).includes(x.move)) errors.push(`${name}: move takes ${BANNER_MOVES.join(', ')}`);
    if (x?.group !== undefined && !str(x.group)) errors.push(`${name}: group must be a name`);
  }
  // The layers lie on each other, so one of another shape would be out of place.
  const land = art?.[b.land];
  for (const file of [b.snow, b.lights, ...extras.map((x) => x?.file)]) {
    const layer = file ? art?.[file] : undefined;
    if (land && layer && (land.width !== layer.width || land.height !== layer.height)) errors.push(`${at}: "${file}" is ${layer.width} by ${layer.height}; it must be the size of the land, ${land.width} by ${land.height}`);
  }
  return errors;
}

/** Checks weather.json. */
export function weatherProblems(weather: WeatherPack): string[] {
  const errors: string[] = [];
  if (!weather || typeof weather !== 'object' || Array.isArray(weather)) return ['weather.json must be a group of settings'];
  const at = weather.at;
  if (!Array.isArray(at) || at.length !== 2 || !at.every((n) => typeof n === 'number' && Number.isFinite(n)) || Math.abs(at[0]) > 90 || Math.abs(at[1]) > 180) errors.push('weather.at must be the latitude and longitude of the community, such as [39.0, -104.5]');
  if (weather.near !== undefined && !(typeof weather.near === 'number' && weather.near > 0 && weather.near <= 30)) errors.push('weather.near must be a number of miles, up to 30');
  if (weather.alerts !== undefined && typeof weather.alerts !== 'boolean') errors.push('weather.alerts must be true or false');
  if (weather.now !== undefined && (!Array.isArray(weather.now) || !weather.now.length || weather.now.length > 3 || !weather.now.every((s) => /^[A-Z0-9]{3,8}$/.test(String(s?.id)) && str(s.name) && s.name.length <= 40))) errors.push('weather.now must be a list of 1 to 3 weather stations, each with an id such as "KXYZ" and a name of 40 characters or fewer');
  if (weather.skip !== undefined && (!Array.isArray(weather.skip) || !weather.skip.every(str))) errors.push('weather.skip must be a list of NOAA IDs');
  if (weather.agreements !== undefined && !Array.isArray(weather.agreements)) errors.push('weather.agreements must be a list');
  for (const a of Array.isArray(weather.agreements) ? weather.agreements : []) {
    const name = `weather.agreements: "${a?.label}"`;
    if (!str(a?.label) || a.label.length > 60) errors.push(`${name} needs a label of 60 characters or fewer`);
    if (!DAY.test(String(a?.from)) || !DAY.test(String(a?.to)) || a.from > a.to) errors.push(`${name} needs from and to days, such as "2027-10-15"`);
    const depths = [a?.shovel, a?.plow, a?.emergency].filter((d) => d !== undefined);
    if (a?.shovel === undefined || !depths.every((d) => typeof d === 'number' && d > 0 && d <= 60)) errors.push(`${name} needs a shovel depth in inches, and any plow and emergency depths in inches too`);
    else if (depths.some((d, i) => i > 0 && d! < depths[i - 1]!)) errors.push(`${name}: the plow depth can't be less than the shovel depth, or the emergency depth less than either`);
  }
  if (weather.marks !== undefined && (!Array.isArray(weather.marks) || weather.marks.length > 4 || !weather.marks.every((m) => DAY.test(String(m?.day)) && str(m.label) && m.label.length <= 40))) errors.push('weather.marks must be up to 4 days, each with a label of 40 characters or fewer');
  const notes = weather.notes;
  if (notes !== undefined) {
    if (!notes || !DAY.test(String(notes.written))) errors.push('weather.notes needs the day they were written, such as "2027-01-15"');
    const sections: unknown = notes?.sections;
    if (!isGroup(sections)) errors.push('weather.notes needs sections, a group with the notes for each part of the page');
    for (const [id, s] of Object.entries(isGroup(sections) ? notes.sections : {})) {
      if (!isGroup(s)) errors.push(`weather.notes.${id} must be a group with a title, points or both`);
      if (!(CLIMATE_SECTIONS as readonly string[]).includes(id)) errors.push(`weather.notes: "${id}" isn't a section. Use ${CLIMATE_SECTIONS.join(', ')}`);
      if (s?.title !== undefined && (!str(s.title) || s.title.length > 120)) errors.push(`weather.notes.${id}: the title must be 120 characters or fewer`);
      if (s?.points !== undefined && (!Array.isArray(s.points) || s.points.length > 8 || !s.points.every((p) => str(p) && p.length <= 700))) errors.push(`weather.notes.${id}: points must be a list of up to 8, each 700 characters or fewer`);
      for (const p of Array.isArray(s?.points) ? s.points : []) for (const [, href] of String(p).matchAll(LINKS)) if (!/^(https:\/\/|\/)/.test(href)) errors.push(`weather.notes.${id}: "${href}" must be an https link or a page here`);
    }
  }
  return errors;
}

/** Checks safety.json. */
export function safetyProblems(pack: Pack): string[] {
  const s = pack.safety!;
  if (!isGroup(s)) return ['safety.json must be a group of settings'];
  const errors: string[] = [];
  const words = (name: string, value: unknown, max: number) => {
    if (!str(value) || value.length > max) return void errors.push(`${name} must be text of ${max} characters or fewer`);
    for (const [, href] of value.matchAll(LINKS)) if (!linkOk(href) && !/^(mailto|tel):/.test(href)) errors.push(`${name} links to "${href}"; use an address on this site such as /library, or https`);
  };
  const known = ['official', 'alertLines', 'intro', 'call', 'ready'];
  for (const key of Object.keys(s)) if (!known.includes(key)) errors.push(`safety.json: "${key}" isn't a setting. Use ${known.join(', ')}`);
  const o = s.official;
  if (o !== undefined && !isGroup(o)) errors.push('safety.official must be a group of settings');
  else if (o !== undefined) {
    words('safety.official.name', o.name, 60);
    words('safety.official.covers', o.covers, 60);
    for (const key of ['feed', 'page'] as const) if (!str(o[key]) || !o[key].startsWith('https://') || !URL.canParse(o[key])) errors.push(`safety.official.${key} must be an https address`);
    if (o.hours !== undefined && !(Number.isInteger(o.hours) && o.hours >= 1 && o.hours <= 72)) errors.push('safety.official.hours must be a whole number from 1 to 72');
  }
  if (s.alertLines !== undefined && !isGroup(s.alertLines)) errors.push('safety.alertLines must be a group, with a line for each alert name');
  else if (s.alertLines !== undefined) {
    for (const [event, line] of Object.entries(s.alertLines)) words(`safety.alertLines: "${event}"`, line, 240);
    if (!pack.weather?.alerts) errors.push('safety.alertLines go under weather alerts, so weather.json needs "alerts": true');
  }
  if (s.intro !== undefined) words('safety.intro', s.intro, 300);
  for (const [name, list] of [['call', s.call], ['ready', s.ready]] as const) if (list !== undefined && (!Array.isArray(list) || list.length > 10 || !list.every(isGroup))) return [...errors, `safety.${name} must be a list of up to 10`];
  for (const c of s.call || []) {
    words('safety.call: each name', c.name, 80);
    words(`safety.call: "${c.name}": when`, c.when, 200);
    if (c.words !== undefined && (!Array.isArray(c.words) || c.words.length > 20 || !c.words.every((w) => str(w) && w.length <= 40))) errors.push(`safety.call: "${c.name}" needs words as a list of up to 20 short names`);
    if (!str(c.phone) || !/^[\d() .+-]{3,24}$/.test(c.phone) || c.phone.replace(/\D/g, '').length < 3) errors.push(`safety.call: "${c.name}" needs a phone number such as 555-0100`);
  }
  for (const r of s.ready || []) {
    words('safety.ready: each title', r.title, 80);
    words(`safety.ready: "${r.title}": text`, r.text, 400);
    words(`safety.ready: "${r.title}": link`, r.link, 60);
    if (!str(r.href) || !linkOk(r.href)) errors.push(`safety.ready: "${r.title}" needs an href: an address on this site such as /library, or https`);
  }
  return errors;
}

const ACCOUNT = /^[A-Za-z0-9][A-Za-z0-9-]{0,29}$/;
const COLUMN = /^[A-Za-z_][A-Za-z0-9_.]{0,63}$/;
/** Columns about people. The app never asks the county who owns or sold a home. */
const ABOUT_PEOPLE = /name|owner|grant|buyer|seller|taxpayer|mail|phone/i;

/** Checks property.json. `homes` are the addresses on the map, when the pack has one. */
export function propertyProblems(property: PropertyPack, homes?: string[]): string[] {
  if (!isGroup(property)) return ['property.json must be a group of settings'];
  const errors: string[] = [];
  if (!str(property.county) || property.county.length > 60) errors.push('property.county must say who keeps the record, in 60 characters or fewer');
  const pages = property.pages;
  if (pages !== undefined && (!Array.isArray(pages) || !pages.length || pages.length > 3)) errors.push('property.pages must be a list of 1 to 3 pages');
  for (const p of Array.isArray(pages) ? pages : []) {
    if (!str(p?.name) || p.name.length > 40) errors.push('property.pages: each page needs a name of 40 characters or fewer');
    if (!/^https:\/\/[^\s"<>]+$/.test(String(p?.url)) || String(p?.url).split('{account}').length !== 2) errors.push(`property.pages: "${p?.name}" needs an https url with {account} in it once`);
  }
  const accounts = Object.entries(isGroup(property.accounts) ? property.accounts : {});
  if (!accounts.length) errors.push('property.accounts must list the county\'s account number for each home, by its address');
  const seen = new Map<string, string>();
  for (const [home, account] of accounts) {
    if (typeof account !== 'string' || !ACCOUNT.test(account)) errors.push(`property.accounts: "${home}" needs an account number of letters, digits and dashes, in quotes`);
    else if (seen.has(account)) errors.push(`property.accounts: "${home}" and "${seen.get(account)}" have the same account number`);
    seen.set(account, home);
    if (homes && !homes.includes(home)) errors.push(`property.accounts: "${home}" isn't an address on the map`);
  }
  const sales = property.sales;
  if (sales === undefined) return errors;
  if (!isGroup(sales)) return [...errors, 'property.sales must be a group of settings'];
  if (!/^https:\/\/[^\s"<>?#]+\/\d+$/.test(String(sales.source))) errors.push('property.sales.source must be the https address of one ArcGIS layer or table, ending in its number');
  const fields: Partial<Record<string, unknown>> = isGroup(sales.fields) ? sales.fields : {};
  for (const [key, column] of Object.entries(fields)) {
    if (!['account', 'day', 'price', 'paper', 'deed'].includes(key)) errors.push(`property.sales.fields: "${key}" isn't used. Take it out`);
    if (!COLUMN.test(String(column))) errors.push(`property.sales.fields.${key} must be the name of a column`);
    else if (ABOUT_PEOPLE.test(String(column))) errors.push(`property.sales.fields.${key}: "${column}" looks like a column about people. This never reads who owns, buys or sells a home`);
  }
  for (const key of ['account', 'day', 'price', 'paper']) if (fields[key] === undefined) errors.push(`property.sales.fields needs ${key}`);
  if (!isDay(String(sales.from))) errors.push('property.sales.from must be a day, such as "2025-01-01"');
  if (sales.deeds !== undefined && (!isGroup(sales.deeds) || !Object.values(sales.deeds).every((d) => str(d) && d.length <= 60))) errors.push('property.sales.deeds must give each code a meaning of 60 characters or fewer');
  const fee = sales.fee;
  if (fee === undefined) return errors;
  if (!isGroup(fee)) return [...errors, 'property.sales.fee must be a group of settings'];
  if (!str(fee.name) || fee.name.length > 60) errors.push('property.sales.fee needs a name of 60 characters or fewer');
  if (!(typeof fee.percent === 'number' && fee.percent > 0 && fee.percent <= 10)) errors.push('property.sales.fee.percent must be a share of the price, such as 0.5');
  if (!Array.isArray(fee.lines) || !fee.lines.length || !fee.lines.every(str)) errors.push('property.sales.fee.lines must list the numbers of the budget lines the fee lands on');
  if (fee.fund !== undefined && !str(fee.fund)) errors.push('property.sales.fee.fund must be the number of a bank account in the report');
  if (fee.source !== undefined && (!str(fee.source) || fee.source.length > 120)) errors.push('property.sales.fee.source must be 120 characters or fewer');
  return errors;
}

const FORM_WHO = ['anyone', 'residents', 'owners', 'staff'];
/** Inline links in a form's own words: to this site or an https page. */
const LINKS = /\]\(([^)\s]*)\)/g;

/** Checks forms.json. */
export function formProblems(pack: Pack): string[] {
  const errors: string[] = [];
  if (!Array.isArray(pack.forms) || !pack.forms.length) return ['forms.json needs a "forms" list'];
  const seen = new Set<string>();
  const kinds = new Set<string>();
  for (const f of pack.forms) {
    if (!str(f?.id) || !SLUG.test(f.id) || f.id === 'new') {
      errors.push(`form "${f?.id}" needs an id of lower case letters, digits and dashes, other than "new"`);
      continue;
    }
    const bad = (text: string) => errors.push(`form "${f.id}" ${text}`);
    if (seen.has(f.id)) bad('is listed twice');
    seen.add(f.id);
    if (!str(f.title) || f.title.length > FORM_MAX.title) bad(`needs a title of ${FORM_MAX.title} characters or fewer`);
    if (!str(f.summary) || f.summary.length > 300) bad('needs a summary of 300 characters or fewer');
    const words: Array<[string, unknown]> = [['note', f.note], ['thanks', f.thanks], ['button', f.button]];
    for (const [i, s] of (Array.isArray(f.sections) ? f.sections : []).entries()) {
      words.push([`section ${i + 1} title`, s?.title], [`section ${i + 1} text`, s?.text]);
      for (const q of Array.isArray(s?.fields) ? s.fields : []) words.push([`question "${q?.id}" label`, q?.label], [`question "${q?.id}" hint`, q?.hint]);
    }
    for (const [name, value] of words) {
      if (value === undefined) continue;
      if (!str(value)) bad(`${name} must be words`);
      else for (const [, href] of value.matchAll(LINKS)) if (!linkOk(href) && !/^(mailto|tel):/.test(href)) bad(`links to "${href}"; use an address on this site such as /library, or https`);
    }
    if (f.replaces !== undefined && (!Array.isArray(f.replaces) || !f.replaces.every(str))) bad('has "replaces", which must be a list of document ids from library.json');
    if (f.who !== undefined && !FORM_WHO.includes(f.who)) bad(`has who "${f.who}"; use one of ${FORM_WHO.join(', ')}`);
    if (f.becomes === 'request') {
      if (!str(f.kind) || !Object.hasOwn(KINDS, f.kind)) bad(`needs a kind: one of ${Object.keys(KINDS).join(', ')}`);
      else if (kinds.has(f.kind)) bad(`has the same kind as another form, "${f.kind}"`);
      else kinds.add(f.kind);
      if (f.template) bad('is a request, so it is always open and can\'t be a template');
      if (f.who !== undefined && f.who !== 'anyone') bad('is a request, which anyone can send, so leave "who" out');
    } else if (f.becomes === 'answers') {
      if (f.kind !== undefined || f.subject !== undefined) bad('has a kind or a subject, which only requests use');
    } else bad('needs "becomes": "request" or "answers"');
    if (perHome(f) && !pack.community.signIn) bad('is for owners or residents, so community.json needs signIn');
    for (const [key, value] of Object.entries(f.about || {})) {
      if (!(ABOUT_KEYS as string[]).includes(key) || !['required', 'optional'].includes(value)) bad(`has about.${key} "${value}"; use ${ABOUT_KEYS.join(', ')} with "required" or "optional"`);
      else if (key === 'place' && perHome(f)) bad('takes one answer per home, so it already knows the address; leave about.place out');
    }
    if (f.replaces?.length && (f.template || f.who === 'staff')) bad('stands in for a document, so it must be open to people all the time');
    if (!Array.isArray(f.sections) || !f.sections.length || !f.sections.every((s) => s && Array.isArray(s.fields))) {
      bad('needs sections, each with a list of fields');
      continue;
    }
    fieldProblems(f, bad, { parts: Boolean(pack.maintenance?.parts?.length), photos: Boolean(pack.map?.manifest.flat) });
  }
  return errors;
}

/** Checks reviews.json. */
export function reviewProblems(pack: Pack): string[] {
  const r = pack.reviews!;
  if (!isGroup(r)) return ['reviews.json must be a group of settings'];
  const errors: string[] = [];
  const words = (name: string, value: unknown, max: number, required = false) => {
    if (value === undefined && !required) return;
    if (!str(value) || value.length > max) return void errors.push(`${name} must be words, ${max} characters or fewer`);
    for (const [, href] of value.matchAll(LINKS)) if (!linkOk(href) && !/^(mailto|tel):/.test(href)) errors.push(`${name} links to "${href}"; use an address on this site such as /library, or https`);
  };
  words('reviews.reviewer', r.reviewer, 80, true);
  words('reviews.note', r.note, 600);
  words('reviews.voting', r.voting, 600);
  words('reviews.letter.approved', r.letter?.approved, 1500);
  words('reviews.letter.denied', r.letter?.denied, 1500);
  const form = (Array.isArray(pack.forms) ? pack.forms : []).find((f) => f?.kind === 'architectural' && f.becomes === 'request');
  const questions = (Array.isArray(form?.sections) ? form.sections : []).flatMap((s) => (Array.isArray(s?.fields) ? s.fields : []));
  const changes = questions.find((q) => q.id === form?.subject)?.options;
  const types = (pack.community.homeTypes || []).map((t) => t.id);
  const kinds = (name: string, list: unknown) => {
    if (!Array.isArray(list) || !list.length || !list.every(str)) errors.push(`${name} must be a list of kinds of change`);
    else if (!changes) errors.push(`${name} names kinds of change, so forms.json needs an architectural request form whose subject is a choice question`);
    else for (const c of list) if (!changes.includes(c)) errors.push(`${name} has "${c}", which isn't an answer to "${form!.subject}" on the "${form!.id}" form`);
  };
  const seen = new Set<string>();
  for (const which of ['complete', 'rules'] as const) {
    const items = r[which];
    if (!Array.isArray(items) || !items.length) {
      errors.push(`reviews.${which} must be a list with at least one line`);
      continue;
    }
    for (const i of items) {
      const name = `reviews.${which} "${i?.id}"`;
      if (!str(i?.id) || !SLUG.test(i.id)) {
        errors.push(`${name} needs an id of lower case letters, digits and dashes`);
        continue;
      }
      if (seen.has(i.id)) errors.push(`${name} is listed twice`);
      seen.add(i.id);
      words(`${name} label`, i.label, 300, true);
      words(`${name} hint`, i.hint, 400);
      if (i.for !== undefined) kinds(`${name} "for"`, i.for);
      if (i.homes !== undefined && (!Array.isArray(i.homes) || !i.homes.length || !i.homes.every((h) => types.includes(h)))) errors.push(`${name} "homes" must be ids from community.homeTypes`);
      if (i.source !== undefined && (!str(i.source?.label) || i.source.label.length > 80 || (i.source.href !== undefined && !linkOk(String(i.source.href))))) errors.push(`${name} "source" needs a label of 80 characters or fewer, and any href must be an address on this site or https`);
      if (i.field !== undefined && !questions.some((q) => q.id === i.field)) errors.push(`${name} has field "${i.field}", which isn't a question on the architectural request form`);
    }
  }
  if (r.law !== undefined && !isGroup(r.law)) errors.push('reviews.law must be a group: a topic from the law pack, and the kinds of change it is about');
  const topics = new Set((pack.law?.limits || []).map((l) => l.topic));
  for (const [topic, list] of Object.entries(isGroup(r.law) ? r.law! : {})) {
    if (topic === 'any' || !topics.has(topic)) errors.push(`reviews.law has "${topic}", which isn't a topic in the law pack's limits${topic === 'any' ? '; those show on every request' : ''}`);
    else kinds(`reviews.law.${topic}`, list);
  }
  return errors;
}

/** What a request has one of: a list of files, a part of the house, an urgency and a spot. */
const ONE_EACH: FieldType[] = ['files', 'part', 'urgency', 'spot'];

function fieldProblems(form: FormDef, bad: (text: string) => void, has: { parts: boolean; photos: boolean }): void {
  const before = new Map<string, FormField>();
  const all = new Set<string>();
  const used = new Set<FieldType>();
  const checkOnly = (only: OnlyWhen | undefined, name: string) => {
    if (only === undefined) return;
    const on = before.get(only?.field);
    if (!on?.options) bad(`${name} has "only", which must name a choice question earlier in the form that is always shown`);
    else if (!Array.isArray(only.is) || !only.is.length || !only.is.every((v) => on.options!.includes(v))) bad(`${name}: "only" lists an answer that "${on.id}" doesn't have`);
  };
  for (const section of form.sections) {
    checkOnly(section.only, `section "${section.title || ''}"`);
    for (const q of section.fields) {
      const name = `question "${q?.id}"`;
      if (!str(q?.id) || !SLUG.test(q.id)) {
        bad(`${name} needs an id of lower case letters, digits and dashes`);
        continue;
      }
      if (all.has(q.id)) bad(`has ${name} twice`);
      all.add(q.id);
      if (!FIELD_TYPES.includes(q.type)) bad(`${name} has type "${q.type}"; use one of ${FIELD_TYPES.join(', ')}`);
      if (!str(q.label) || q.label.length > FORM_MAX.label) bad(`${name} needs a label of ${FORM_MAX.label} characters or fewer`);
      if (q.type === 'choice' || q.type === 'choices') {
        const o = q.options;
        if (!Array.isArray(o) || o.length < 2 || o.length > FORM_MAX.options || new Set(o).size !== o.length || !o.every((x) => str(x) && x === x.trim() && x.length <= FORM_MAX.option)) {
          bad(`${name} needs 2 to ${FORM_MAX.options} different options of ${FORM_MAX.option} characters or fewer`);
        }
      } else if (q.options !== undefined) bad(`${name} has options, which only choice and choices use`);
      if (q.max !== undefined && !(Number.isInteger(q.max) && q.max > 0 && q.max <= (q.type === 'number' ? 999_999 : 5000))) bad(`${name} needs a max that is a whole number, up to 5,000 characters`);
      if (q.edit && (!form.template || section.only || q.only)) bad(`${name} has "edit", which works only on a template's questions that are always shown`);
      if (q.type === 'files') {
        if (form.becomes !== 'request') bad(`${name} takes files, which only request forms can`);
        else if (q.required || q.only || section.only) bad(`${name} takes files, so it can't be required or have "only"`);
      }
      if (['part', 'urgency', 'spot'].includes(q.type) && form.becomes !== 'request') bad(`${name} has type "${q.type}", which only request forms can use`);
      if (q.type === 'part' && !has.parts) bad(`${name} lists the parts of the house, so the pack needs maintenance.json`);
      if (q.type === 'spot' && !has.photos) bad(`${name} shows a photo from above, so the pack needs "flat" in map/map.json`);
      if (q.type === 'spot' && q.required) bad(`${name} needs a script to answer, so it can't be required; ask for the place in words too`);
      if (ONE_EACH.includes(q.type)) {
        if (used.has(q.type)) bad(`can have one question of type "${q.type}"`);
        used.add(q.type);
      }
      checkOnly(q.only, name);
      // Another question can depend on this one only if it's always shown.
      if (!section.only && !q.only && !q.edit) before.set(q.id, q);
    }
  }
  if (form.subject !== undefined && !all.has(form.subject)) bad(`has subject "${form.subject}", which isn't one of its questions`);
  if (!all.size) bad('needs at least one question');
}

/**
 * Checks library.json. `hasFile` says whether a path inside the pack folder exists.
 * Returns a list of problems; an empty list means the library can be loaded.
 */
export function validateLibrary(manifest: LibraryManifest, hasFile: (path: string) => boolean): string[] {
  const errors: string[] = [];
  if (!manifest || !Array.isArray(manifest.documents)) return ['library.json needs a "documents" list'];
  const folder = manifest.folder;
  if (folder !== undefined && !(/^https:\/\/drive\.google\.com\/drive\/(u\/\d+\/)?folders\/[\w-]{10,}/.test(folder?.url) && (folder.ignore === undefined || (Array.isArray(folder.ignore) && folder.ignore.every(str))))) {
    errors.push('library.json: folder needs the url of a Google Drive folder, and ignore is a list of file ids');
  }
  const seen = new Set<string>();
  for (const d of manifest.documents) {
    const name = `library document "${d?.id}"`;
    if (!str(d?.id) || !SLUG.test(d.id)) {
      errors.push(`${name} needs an id of lower case letters, digits and dashes`);
      continue;
    }
    if (seen.has(d.id)) errors.push(`${name} is listed twice`);
    seen.add(d.id);
    if (!str(d.title)) errors.push(`${name} needs a title`);
    if (!(LIBRARY_KINDS as readonly string[]).includes(d.kind)) errors.push(`${name} has kind "${d.kind}"; use one of ${LIBRARY_KINDS.join(', ')}`);
    if (!(TEXT_FROM as readonly string[]).includes(d.textFrom)) errors.push(`${name} has textFrom "${d.textFrom}"; use one of ${TEXT_FROM.join(', ')}`);
    if (!str(d.file) || d.file.startsWith('/') || d.file.split(/[\\/]/).includes('..')) errors.push(`${name} needs a file path inside the pack folder`);
    else if (!hasFile(d.file)) errors.push(`${name}: ${d.file} is missing`);
    else if ((d.textFrom === 'markdown') !== d.file.endsWith('.md')) errors.push(`${name}: use textFrom "markdown" exactly when the file ends in .md`);
    if (d.source?.url !== undefined && !/^https:\/\/[^\s]+$/.test(d.source.url)) errors.push(`${name}: source.url must be an https address`);
    if (d.source?.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(d.source.sha256)) errors.push(`${name}: source.sha256 must be 64 characters, 0-9 and a-f`);
    for (const part of d.parts || []) {
      if (!(Number.isInteger(part.from) && Number.isInteger(part.to) && part.from >= 1 && part.to >= part.from) || !str(part.label)) {
        errors.push(`${name}: each part needs whole page numbers from <= to and a label`);
      }
    }
  }
  return errors;
}
