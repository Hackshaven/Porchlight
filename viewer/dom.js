// Small helpers for the page. Text always goes in as textContent, never as HTML,
// so nothing in a map file can add markup.

export const $ = (selector) => document.querySelector(selector);

export const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export const day = (iso) => iso && new Date(iso + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
/** The day of a moment, on the visitor's own calendar. */
export const since = (iso) => iso && new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
export const money = (n) => '$' + Number(n).toLocaleString('en-US');
export const feet = (meters) => Math.round(meters * 3.28084);
export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Where this page lives: /map for everyone, /desk/map for staff. The files sit under it. */
export const base = $('#map').dataset.base;

export async function get(path, as = 'json') {
  const res = await fetch(`${base}/${path}`);
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res[as]();
}
export const file = (name) => get('files/' + name);
/** Fetched rather than put in an <img>, so the page may read its pixels. */
export const picture = async (name) => createImageBitmap(await get('files/' + name, 'blob'));
