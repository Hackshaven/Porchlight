// Marks a spot on a flat photo of the community, for a form's "spot" question (src/pages-spot.ts).
// The form works without this: the question stays hidden, and people say where it is in words.

import { local } from './geo.js';

/** Pixels per meter: close enough to tap within a few feet, and as close as the photo is worth. */
const CLOSE = 6;
const MOST = 14;

for (const box of document.querySelectorAll('.spot')) start(box);

function start(box) {
  const $ = (s) => box.querySelector(s);
  const [input, view, pin, details] = [$('input'), $('.spot-window'), $('.spot-pin'), $('details')];
  const sheets = [...box.querySelectorAll('.spot-sheet')].map((el) => {
    const s = JSON.parse(el.dataset.sheet);
    return { ...s, el, wide: s.to[0] - s.from[0], high: s.to[1] - s.from[1] };
  });
  let sheet = sheets[0];
  let scale = 0; // pixels per meter; 0 until the photo has been opened
  let at = null; // the pin: { sheet, x, y } in the area's meters
  let choice = 0; // counts what people do with the pin, so a slow answer about where they are can't undo it

  const say = (text) => ($('.spot-say').textContent = text);
  const covers = (s, x, y) => x >= s.from[0] && y >= s.from[1] && x <= s.to[0] && y <= s.to[1];
  /** The scale that fits the whole photo in the window. */
  const whole = () => Math.min(view.clientWidth / sheet.wide, view.clientHeight / sheet.high);
  /** The spot in the middle of the window. */
  const middle = () => {
    const [v, s] = [view.getBoundingClientRect(), sheet.el.getBoundingClientRect()];
    return [sheet.from[0] + (v.left + v.width / 2 - s.left) / scale, sheet.to[1] - (v.top + v.height / 2 - s.top) / scale];
  };

  /** Moves a street name that would be cut off at the edge of the photo back onto it. */
  function tuck() {
    const s = sheet.el.getBoundingClientRect();
    const shift = (from, to, a, b) => Math.max(0, a + 3 - from) || Math.min(0, b - 3 - to);
    for (const name of sheet.el.querySelectorAll('.spot-street')) {
      name.style.translate = '';
      const r = name.getBoundingClientRect();
      name.style.translate = `${shift(r.left, r.right, s.left, s.right)}px ${shift(r.top, r.bottom, s.top, s.bottom)}px`;
    }
  }

  /** Close to the top of the photo the pin hangs below its spot, where there is room for it. */
  const hang = () => at && pin.classList.toggle('under', (at.sheet.to[1] - at.y) * scale < 42);

  /** Draws the photo at this scale with a spot in the middle of the window. */
  function zoom(next, [x, y]) {
    scale = Math.min(MOST, Math.max(whole(), next));
    sheet.el.style.width = `${sheet.wide * scale}px`;
    tuck();
    hang();
    view.scrollTo((x - sheet.from[0]) * scale - view.clientWidth / 2, (sheet.to[1] - y) * scale - view.clientHeight / 2);
  }

  function show(next) {
    sheet = next;
    for (const s of sheets) s.el.hidden = s !== sheet;
    for (const b of box.querySelectorAll('[data-area]')) b.setAttribute('aria-pressed', b.dataset.area === sheet.id);
    zoom(0, [0, 0]);
  }

  function put(x, y) {
    choice++;
    // A little inside the edge, so rounding can't take it off the photo.
    const inside = (v, a, b) => Math.min(b - 0.1, Math.max(a + 0.1, v));
    at = { sheet, x: inside(x, sheet.from[0], sheet.to[0]), y: inside(y, sheet.from[1], sheet.to[1]) };
    input.value = `${sheet.id}:${at.x.toFixed(1)},${at.y.toFixed(1)}`;
    pin.style.left = `${((at.x - sheet.from[0]) / sheet.wide) * 100}%`;
    pin.style.top = `${((sheet.to[1] - at.y) / sheet.high) * 100}%`;
    sheet.el.append(pin);
    hang();
    pin.hidden = $('[data-do=remove]').hidden = false;
  }

  function here() {
    if (!navigator.geolocation) return say("This browser can't share your location. Tap the spot on the photo instead.");
    say('Finding where you are…');
    const mine = ++choice;
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (mine !== choice) return;
        for (const s of sheets) {
          const [x, y] = local(s, [coords.longitude, coords.latitude]);
          if (!covers(s, x, y)) continue;
          show(s);
          zoom(CLOSE, [x, y]);
          put(x, y);
          return say(`The pin is where you are, give or take ${Math.max(5, Math.round(coords.accuracy * 3.28))} feet. Tap the photo to move it.`);
        }
        say("You don't seem to be here right now. Tap the spot on the photo instead.");
      },
      () => mine === choice && say("Your location isn't available. Tap the spot on the photo instead."),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
    );
  }

  const actions = {
    here,
    in: () => zoom(scale * 1.6, middle()),
    out: () => zoom(scale / 1.6, middle()),
    remove() {
      choice++;
      at = null;
      input.value = '';
      pin.hidden = $('[data-do=remove]').hidden = true;
      say('The pin is off the photo.');
      view.focus();
    },
  };
  box.addEventListener('click', ({ target }) => {
    const button = target.closest('button');
    if (button?.dataset.do) actions[button.dataset.do]();
    if (button?.dataset.area) {
      show(sheets.find((s) => s.id === button.dataset.area));
      say(!at ? 'Tap the spot on the photo.' : at.sheet === sheet ? 'The pin is here. Tap again to move it.' : `The pin is on the photo of ${at.sheet.name}. Tap here to move it to this one.`);
    }
  });

  // A mouse drags the photo; a finger already does.
  let drag = null;
  view.addEventListener('pointerdown', (ev) => {
    drag = ev.pointerType === 'mouse' && ev.button === 0 ? { x: ev.clientX, y: ev.clientY, left: view.scrollLeft, top: view.scrollTop, moved: false } : null;
  });
  view.addEventListener('pointermove', (ev) => {
    if (!drag || !ev.buttons) return;
    const [dx, dy] = [ev.clientX - drag.x, ev.clientY - drag.y];
    drag.moved ||= Math.hypot(dx, dy) > 5;
    if (drag.moved) view.scrollTo(drag.left - dx, drag.top - dy);
  });
  view.addEventListener('click', (ev) => {
    if (drag?.moved) return;
    const s = sheet.el.getBoundingClientRect();
    const [x, y] = [sheet.from[0] + (ev.clientX - s.left) / scale, sheet.to[1] - (ev.clientY - s.top) / scale];
    if (!covers(sheet, x, y)) return;
    // From far away a fingertip covers a whole home, so the first tap also comes closer.
    const far = scale < CLOSE / 2;
    if (far) zoom(CLOSE, [x, y]);
    put(x, y);
    say(far ? 'Here it is closer up. Tap again if the pin should move.' : 'The pin is here. Tap again to move it.');
  });

  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  view.addEventListener('keydown', (ev) => {
    const way = ARROWS[ev.key];
    if (ev.ctrlKey || ev.metaKey || ev.altKey || !(way || '+-='.includes(ev.key))) return;
    ev.preventDefault();
    if (!way) return actions[ev.key === '-' ? 'out' : 'in']();
    const step = (ev.shiftKey ? 60 : 12) / scale;
    const from = at?.sheet === sheet ? [at.x + way[0] * step, at.y + way[1] * step] : middle();
    put(...from);
    zoom(scale, [at.x, at.y]);
    say('The pin moves with the arrow keys. Plus and minus zoom.');
  });

  /** The first time the photo opens it has a size, so it can be fitted, with the pin a returned form had. */
  function open() {
    if (!details.open || scale) return;
    const [, id, x, y] = /^([a-z0-9-]+):([\d.]+),([\d.]+)$/.exec(input.value) || [];
    const had = sheets.find((s) => s.id === id && covers(s, Number(x), Number(y)));
    show(had || sheet);
    if (!had) {
      $('[data-do=remove]').hidden = !input.value;
      return say(input.value ? "That pin isn't on the photo. Tap the spot, or remove the pin." : 'Tap the spot on the photo.');
    }
    zoom(CLOSE, [Number(x), Number(y)]);
    put(Number(x), Number(y));
    say('The pin is here. Tap again to move it.');
  }
  details.addEventListener('toggle', open);
  new ResizeObserver(() => scale && details.open && zoom(scale, middle())).observe(view);
  box.hidden = false;
  open();
}
