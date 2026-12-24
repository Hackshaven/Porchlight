// What staff add to the map: pins, the condition of a fence section, and where a request is.
// Only the desk's map has any of this. The server checks and keeps it (src/map-notes.ts);
// this file shows it, asks for a spot on the map, and opens the small forms in the card.
import * as T from 'three';
import { $, base, el, get, since } from './dom.js';
import { card, nearest, pickOut, section, shut, spotAt } from './details.js';
import { local, lonlat, startsIn } from './geo.js';
import { middle, pin, points } from './labels.js';
import { stop } from './measure.js';
import { flagOf, refresh } from './layers.js';
import { goTo, items, panel, say, turnOn, visit, visitPoint } from './panel.js';
import { aim, canvas, cardBelow, ctl, distance, draw, fly, height } from './scene.js';
import { added, area, layerOf, layers, now, setAdded } from './state.js';

const box = $('#map');
/** 'edit' or 'view' on the desk's map, and nothing on the public one. */
const mode = box.dataset.added;
/** Changing anything needs what is already there, so nobody writes over what they haven't seen. */
export const canEdit = () => mode === 'edit' && Boolean(added);

// ---------- loading and saving

const tell = (text) => ($('#added-note').textContent = text);

/** Resolves to what staff have added, or null. The rest of the map works without it. */
export async function fetchAdded() {
  if (!mode) return null;
  try {
    return await get('added.json');
  } catch (err) {
    console.error(err);
    tell('What the board added could not load, so it is not shown. Reload the page to try again.');
    $('#add-pin')?.remove();
    return null;
  }
}

/** Puts what staff added in front of the pack's own layers, or brings it up to date. */
export function take(data) {
  if (!data) return;
  const { layers: fresh, flags, unplaced, kinds } = data;
  setAdded({ flags, unplaced, kinds });
  fresh.forEach((l, i) => {
    const old = layers.find((q) => q.id === l.id);
    if (old) old.geo = l.geo;
    else layers.splice(i, 0, l);
  });
}

const FAILED = 'Nothing was saved. Check the connection and try again. If that doesn’t help, your sign-in may have run out: open this page in a new tab to sign in, then save here.';

/** Sends one change. Resolves to the answer, or to { problem } in words for the person. */
async function send(fields) {
  let data;
  try {
    const res = await fetch(`${base}/save`, { method: 'POST', body: new URLSearchParams(fields) });
    if (res.status === 429) return { problem: 'Nothing was saved, because the site is busy. Wait a minute, then save again.' };
    data = await res.json();
    if (!data.layers) throw new Error(`save ${res.status}`);
  } catch (err) {
    console.error(err);
    return { problem: FAILED };
  }
  take(data);
  if (!data.problem) tell('');
  // It is saved by now, so a layer that can't be drawn must not say otherwise.
  await refresh().then(panel).catch((err) => console.error(err));
  return data;
}

// ---------- choosing a spot

/** What a tap on the map does now, when it is not to open what was tapped. */
let taken = null;
/** The pin being placed or moved: its spot, its color, and its id if it is saved already. */
let draft = null;
/** What is open: a new object each time a card, a form or a question for a spot opens or closes. */
let open = {};
/** What was open when the change that is on its way was sent. */
let sending = null;
/** The last change, so they are sent one at a time and an older answer can't replace a newer one. */
let last = Promise.resolve();

/**
 * Saves one change for what is open. Resolves to the answer, or to null when there is nothing left
 * to do with it: a second tap while the first is on its way, or something else is open by now.
 */
async function save(fields) {
  const mine = open;
  if (sending === mine) return null;
  sending = mine;
  const go = () => send(fields);
  last = last.then(go, go);
  const result = await last;
  if (sending === mine) sending = null;
  if (open === mine) return result;
  if (result.problem) tell(result.problem);
  return null;
}

/** Whether a form is open or a spot is being chosen. Then a tap on the map belongs to that. */
export const busy = () => Boolean(taken);
/** Whether the map is waiting for a spot, with no card open yet. */
export const asking = () => busy() && !$('#placing').hidden;

const redraw = () => {
  points();
  draw();
};

/** Uses a tap, if something is waiting for one. */
export function tapped(e) {
  if (!taken) return false;
  const spot = spotAt(e);
  if (spot && sending !== open) taken(spot);
  return true;
}

/** Ends choosing a spot or filling in a form, without saving. Whatever opens or closes a card calls this first. */
export function leave() {
  open = {};
  if (!taken) return;
  taken = draft = null;
  $('#placing').hidden = true;
  box.classList.remove('placing');
  redraw();
}

function begin(onSpot) {
  stop();
  taken = onSpot;
  box.classList.add('placing');
  redraw();
}

/** Closes the card and goes back to the picture. */
function dismiss() {
  shut();
  canvas.focus({ preventScroll: true });
}

/** What "Cancel" does while a spot is being chosen. */
let back = dismiss;

/**
 * Asks for a spot: a tap, or the middle of the picture for anyone who would rather not tap.
 * `onSpot` resolves to false if the spot was not taken after all.
 */
function ask(what, onSpot, onCancel = dismiss) {
  shut();
  back = onCancel;
  $('#placing-what').textContent = what;
  $('#placing').hidden = false;
  begin(onSpot);
}

/** The spot on the ground in the middle of the picture. */
export const target = new T.Vector3();
const center = () => target.set(ctl.target.x, ctl.target.y, height(now, ctl.target.x, ctl.target.y));
ctl.addEventListener('change', () => now && center());
/** The mark that stays over that spot while one is being chosen. */
export function cross() {
  const mark = el('div', { className: 'cross' });
  mark.at = center();
  return mark;
}

/** Picks the spot under the mark in the middle of the picture. */
export async function useMiddle() {
  if (!asking() || sending === open) return;
  if ((await taken([target.x, target.y])) !== false) ($('#card-body select') || $('#card-title')).focus({ preventScroll: true });
}

/** Whether a saved pin is hidden because it is being moved. */
export const moving = (l, f) => l.added === 'pins' && draft?.id === f.properties.id;

/** The pin being placed, or the mark in the middle. Drawn again whenever the pins are. */
export function drawDraft() {
  if (draft) {
    const [x, y] = draft.spot;
    pin(new T.Vector3(x, y, height(now, x, y) + 14), x, y, { color: draft.color, text: draft.id ?? '+', label: 'The pin you are placing', open: () => {} }).classList.add('sel');
  } else if (asking()) {
    $('#marks').append(cross());
  }
}

// ---------- the card's buttons and forms

const button = (text, onclick, className = 'btn outline') => el('button', { type: 'button', className, textContent: text, onclick });
const row = (...nodes) => el('div', { className: 'inline-form' }, ...nodes);

function problem(text) {
  const p = el('p', { className: 'problems', textContent: text });
  p.setAttribute('role', 'alert');
  $('#card-body').querySelector('.problems')?.remove();
  $('#card-body').prepend(p);
  $('#card').scrollTop = 0;
}

/** Saves something that needs no form, then calls `done`. If it fails, the card says so and stays. */
async function press(fields, done) {
  const result = await save(fields);
  if (!result) return;
  if (result.problem) return problem(result.problem);
  done(result.saved);
  $('#card-title').focus({ preventScroll: true });
}

/** Opens a form in the card about a spot. It stays open, with what was typed, until the save has worked. */
function openForm(kind, title, fields, { spot, hint, more = [], send, done, cancel }) {
  const go = el('button', { type: 'submit', className: 'btn', textContent: 'Save' });
  const stop = button('Cancel', () => {
    cancel();
    $('#card-title').focus({ preventScroll: true });
  });
  const form = el(
    'form',
    { className: 'stack' },
    ...fields.map(([label, control]) => el('div', {}, el('label', { htmlFor: (control.id = `note-${control.name}`), textContent: label }), control)),
    ...(hint ? [hint] : []),
    row(go, ...more, stop),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    press({ ...Object.fromEntries(new FormData(form)), ...send() }, done);
  };
  aim(new T.Vector3(...spot, height(now, ...spot) + 14));
  card(kind, title, [], form);
  if (cardBelow() && !ctl.free) fly(...spot, distance()); // the picture gets smaller there, so keep the spot in it
  $('#card').scrollIntoView({ block: 'nearest' });
}

const choice = (name, options, picked) => el('select', { name, required: true }, ...options.map(({ value, label }) => el('option', { value, textContent: label, selected: value === picked })));
const longText = (value) => el('textarea', { name: 'note', maxLength: 1000, value: value || '' });
const by = (actor, at) => at && `${actor}, ${since(at)}`;
const where = (f) => nearest(...local(area, f.geometry.coordinates))?.name;
const spotIn = ([x, y]) => {
  const [lon, lat] = lonlat(area, [x, y]);
  return { lon, lat };
};

/** A saved item as it is now: every save brings a fresh copy. */
const find = (which, id) => {
  const l = layers.find((q) => q.added === which);
  return [l, l?.geo.features.find((f) => String(f.properties.id) === String(id))];
};

function openItem(which, id) {
  const [l, f] = find(which, id);
  if (!f) return shut();
  if (!startsIn(area, f)) return visitPoint(l, f);
  if (!l.on) {
    turnOn(l);
    refresh().then(panel);
  }
  const [x, y] = local(area, f.geometry.coordinates);
  aim(new T.Vector3(x, y, height(now, x, y) + 14), { x, y, r: 6, h: 0 });
  addedCard(l, f);
  [...$('#marks').children].find((m) => m.f === f)?.classList.add('sel');
}

/** The card for something staff added. */
export const addedCard = (l, f) => (l.added === 'pins' ? pinCard(f) : requestCard(f));

// ---------- pins

export const addPin = () => ask('Tap the map where the pin goes.', (spot) => pinForm(spot));

/** The form for a new pin, or for `f`. `typed` is what was filled in before another spot was picked. */
function pinForm(spot, f, typed) {
  const p = { ...f?.properties, ...typed };
  const colors = find('pins')[0].colors;
  const kind = choice('kind', added.kinds, p.value);
  const title = el('input', { type: 'text', name: 'title', maxLength: 120, required: true, value: p.title || '', autocomplete: 'off' });
  const note = longText(p.note);
  const elsewhere = button('Move it', () => {
    const kept = { value: kind.value, title: title.value, note: note.value };
    const was = pointAt(Object.values(spotIn(draft.spot)));
    if (!ctl.free) fly(...draft.spot, distance());
    ask('Tap the map where the pin goes.', (next) => pinForm(next, f, kept), async () => {
      const here = await goTo(was); // someone may have looked in the other area meanwhile
      if (here) pinForm(here, f, kept);
    });
    canvas.focus({ preventScroll: true });
  });
  openForm('Pin', f ? 'Change this pin' : 'New pin', [['Kind', kind], ['Name', title], ['Note (optional)', note]], {
    spot,
    hint: el('p', { className: 'hint', textContent: 'Tap the map to move the pin.' }),
    more: [elsewhere],
    send: () => ({ do: 'pin', id: p.id ?? '', seen: p.updated_at ?? '', ...spotIn(draft.spot) }),
    done: ({ id }) => openItem('pins', id),
    cancel: () => (f ? openItem('pins', p.id) : dismiss()),
  });
  const paint = () => {
    draft.color = colors[kind.selectedOptions[0].textContent];
    redraw();
  };
  draft = { spot, id: p.id };
  begin((next) => {
    draft.spot = next;
    redraw();
  });
  kind.onchange = paint;
  paint();
}

function pinCard(f) {
  const p = f.properties;
  const { id, updated_at: seen } = p;
  const tools = canEdit() && row(
    button('Change or move', () => pinForm(local(area, f.geometry.coordinates), f)),
    button('Remove', () => press({ do: 'pin-remove', id, seen }, () => {
      card('Pin', 'Pin removed', [], `“${p.title}” is off the map.`, row(button('Put it back', () => press({ do: 'pin-restore', id }, () => openItem('pins', id)))));
    })),
  );
  card('Pin', p.title, [['Kind', p.kind], ['Note', p.note], ['Near', where(f)], ['Added by', by(p.created_by, p.created_at)], ['Changed by', p.updated_at === p.created_at ? '' : by(p.updated_by, p.updated_at)]], tools);
}

// ---------- requests

function requestCard(f) {
  const p = f.properties;
  const link = el('a', { className: 'btn', href: `/desk/r/${p.id}`, textContent: 'Open the request' });
  card('Open request', p.title, [['Number', p.id], ['About', p.about], ['Status', p.status], ['Urgency', p.urgency], ['Where', p.where], ['Near', where(f)], ['Sent', since(p.sent)]], row(
    link,
    ...(canEdit() ? [button('Move', () => placeRequest(p)), button('Take off the map', () => press({ do: 'unplace', request: p.id }, shut))] : []),
  ));
}

function placeRequest(r) {
  const what = `Tap the map where this is: ${r.title} (${r.id}${r.where ? `, “${r.where}”` : ''}).`;
  ask(what, async (spot) => {
    $('#placing-what').textContent = 'Saving…';
    const result = await save({ do: 'place', request: r.id, ...spotIn(spot) });
    if (!result) return false;
    if (result.problem) {
      $('#placing-what').textContent = `${result.problem} ${what}`;
      return false;
    }
    await openItem('requests', r.id);
  });
}

const pointAt = (coordinates) => ({ type: 'Feature', geometry: { type: 'Point', coordinates }, properties: {} });

/** Goes to the address the request names, if the map has it, and asks for the spot. */
async function startPlacing(r) {
  if (r.at) {
    const spot = await goTo(pointAt(r.at));
    if (!spot) return;
    fly(...spot, 90);
  }
  placeRequest(r);
}

/** The open requests that have no spot yet, for the list of layers. */
export function waiting() {
  const list = added?.unplaced || [];
  if (!list.length) return [];
  const words = (r) => el('span', {}, r.title, el('small', { textContent: [r.id, r.where].filter(Boolean).join(', ') }));
  return [
    say(`${list.length} open ${list.length === 1 ? 'request is' : 'requests are'} not on the map yet.${canEdit() ? ' Choose one to place it:' : ''}`),
    items(list.map((r) => (canEdit() ? el('button', { type: 'button', onclick: () => startPlacing(r) }, words(r)) : el('div', {}, words(r))))),
  ];
}

// ---------- fence sections

/** The button under a fence section, if staff can set its condition. */
export function sectionTools(f) {
  const l = layers.find((q) => q.flags);
  return canEdit() && l && f.properties.id ? row(button('Set the condition', () => flagForm(l, f))) : null;
}

function flagForm(l, f) {
  const p = f.properties;
  const set = flagOf(l, f);
  const states = Object.keys(l.colors).map((s) => ({ value: s, label: s }));
  openForm(layerOf('fence')?.name || 'Fence', p.title, [['Condition', choice('state', states, set?.state ?? p[l.by] ?? l.quiet)], ['What you saw (optional)', longText(set?.note)]], {
    spot: middle(f),
    send: () => ({ do: 'flag', layer: l.id, section: p.id, seen: set?.id ?? 0 }),
    done: async () => {
      turnOn(l);
      section(f);
      await refresh();
      panel();
    },
    cancel: () => section(f),
  });
  pickOut(f);
  begin(() => {}); // a stray tap must not throw away what was typed
}

// ---------- links to one thing on the map

/** What the page's address asks for, as { f, go }: ?pin=1, ?request=M-0001, ?place=M-0001 or ?section=F1. */
export function linked() {
  if (!added) return null;
  const q = new URLSearchParams(location.search);
  const saved = (which, id) => {
    const [l, f] = id ? find(which, id) : [];
    return f && { f, go: () => visitPoint(l, f) };
  };
  const toPlace = canEdit() && q.get('place');
  const placed = saved('requests', toPlace);
  if (placed) return { f: placed.f, go: () => placed.go().then(() => placeRequest(placed.f.properties)) };
  const unplaced = toPlace && added.unplaced.find((r) => r.id === toPlace);
  if (unplaced) return { f: unplaced.at && pointAt(unplaced.at), go: () => startPlacing(unplaced) };
  const one = saved('pins', q.get('pin')) || saved('requests', q.get('request') || q.get('place'));
  if (one) return one;
  const id = q.get('section');
  const flags = id && layers.find((l) => l.flags);
  if (flags) {
    turnOn(flags);
    const f = () => flags.geo?.features.find((s) => s.properties.id === id);
    return { go: () => f() && visit(f()) };
  }
  if (q.get('pin') || q.get('request') || q.get('place')) tell('What that link points to is no longer on the map.');
  return null;
}

/** Connects the buttons that are in the page already. */
export function connectAdded() {
  if (!canEdit()) return;
  $('#add-pin').onclick = addPin;
  $('#placing-here').onclick = useMiddle;
  $('#placing-stop').onclick = () => back();
}
