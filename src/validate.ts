import type { Pack, Who } from './types.ts';

const WHO: Who[] = ['association', 'owner', 'shared', 'ask'];
const HEX = /^#[0-9a-fA-F]{6}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

function str(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

/** Checks a built pack and returns a list of problems. An empty list means the pack is usable. */
export function validatePack(pack: Pack): string[] {
  const errors: string[] = [];
  const c = pack.community as Pack['community'] | undefined;
  if (!c) return ['community.json is missing'];

  for (const key of ['id', 'name', 'shortName', 'place', 'lawPack', 'disclaimer'] as const) {
    if (!str(c[key])) errors.push(`community.${key} is required`);
  }
  if (str(c.id) && !SLUG.test(c.id)) errors.push('community.id must be lower case letters, digits and dashes');
  if (!Array.isArray(c.homeTypes) || c.homeTypes.length === 0) errors.push('community.homeTypes needs at least one home type');
  if (!c.contacts || !str(c.contacts.emergency)) errors.push('community.contacts.emergency is required');

  const homeTypeIds = new Set((c.homeTypes || []).map((h) => h.id));

  const t = pack.theme as Pack['theme'] | undefined;
  if (!t) {
    errors.push('theme.json is missing');
  } else {
    for (const [k, v] of Object.entries(t.colors || {})) {
      if (!HEX.test(String(v))) errors.push(`theme.colors.${k} must be a #rrggbb color`);
    }
    if (!t.fonts || !str(t.fonts.display) || !str(t.fonts.body)) errors.push('theme.fonts.display and theme.fonts.body are required');
    if (t.fonts?.googleFontsCss && !t.fonts.googleFontsCss.startsWith('https://fonts.googleapis.com/')) {
      errors.push('theme.fonts.googleFontsCss must be a fonts.googleapis.com address');
    }
  }

  if (pack.maintenance) {
    const seen = new Set<string>();
    for (const p of pack.maintenance.parts || []) {
      if (!str(p.id) || !SLUG.test(p.id)) errors.push(`maintenance part "${p.id}" needs a slug id`);
      if (seen.has(p.id)) errors.push(`maintenance part "${p.id}" is listed twice`);
      seen.add(p.id);
      for (const [type, rule] of Object.entries(p.byHomeType || {})) {
        if (!homeTypeIds.has(type)) errors.push(`maintenance part "${p.id}" names unknown home type "${type}"`);
        if (!WHO.includes(rule.who)) errors.push(`maintenance part "${p.id}" (${type}) has who "${rule.who}"; use ${WHO.join(', ')}`);
        if (!str(rule.what) || !str(rule.approval)) errors.push(`maintenance part "${p.id}" (${type}) needs what and approval`);
      }
    }
  }

  if (pack.paint) {
    const codes = new Set((pack.paint.colors || []).map((x) => x.name));
    for (const g of pack.paint.groups || []) {
      for (const [part, color] of Object.entries(g.parts || {})) {
        if (!codes.has(color) && !/confirm/i.test(color)) errors.push(`paint group ${g.id}: ${part} uses "${color}", which is not in paint.colors`);
      }
    }
  }

  for (const ref of c.pages || []) {
    if (!SLUG.test(ref.slug)) errors.push(`page "${ref.slug}" needs a slug`);
    if (!(ref.slug in pack.pages)) errors.push(`page "${ref.slug}" has no file ${ref.file}`);
  }

  if (pack.law) {
    for (const clock of pack.law.clocks || []) {
      if (!(clock.days > 0) || !str(clock.citation)) errors.push(`law clock "${clock.id}" needs days and a citation`);
    }
  }
  return errors;
}
