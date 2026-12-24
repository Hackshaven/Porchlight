// Fingers and mouse on the picture. The map works like the ones people already have on their
// phones: one finger drags the ground, two fingers zoom and turn it, and a double tap goes to a spot.
// While walking, a drag looks around instead (walk.js).
import { calm, canvas, ctl, distance, drag, groundUnder, hold, pivot, shift, stage, turnAt, zoomAt } from './scene.js';
import { now } from './state.js';

/** How far a finger may slip and still be tapping, in pixels. */
const SLIP = 8;
/** Radians per pixel, when a mouse or two fingers turn the map. */
const TURN = 0.006;

/** Fingers (or the mouse) that are down, by pointer id. */
const down = new Map();
/** What the gesture is doing: null until it has moved enough to tell. */
let act = null;
/** Whether this touch can still be a tap: one finger that has hardly moved. */
let still = false;
/** Whether it has moved, so that a pin under the finger isn't opened by letting go. */
let slipped = false;
/** The spot of ground that is being dragged. */
let held = null;
/** Two fingers as they were a moment ago, and how far they have come since they went down. */
let pair = null;
/** The last few places of a drag, to let the map coast a little when it is let go. */
let trail = [];
let last = null;

const between = () => {
  const [a, b] = [...down.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), angle: Math.atan2(b.y - a.y, b.x - a.x) };
};
/** The shortest way from one angle to another. */
const swing = (from, to) => ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

/**
 * `on` has tap(e), double(e), and `walker`: null, or { look(dx, dy), stride(meters) } while someone is walking.
 */
export function listen(on) {
  const begin = () => {
    act = null;
    trail = [];
    if (down.size === 2) pair = { ...between(), from: between(), turning: false };
    else if (down.size === 1) {
      const [p] = down.values();
      held = on.walker ? null : groundUnder(p.x, p.y);
    }
  };

  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  // The pins are buttons on top of the picture. A drag may start on one, but a tap on one is the pin's own.
  stage.addEventListener('pointerdown', (e) => {
    if (!now || ctl.landing) return; // still loading, or on the way down to a walk
    hold();
    slipped = false;
    const pin = Boolean(e.target.closest('button'));
    if (!pin) canvas.setPointerCapture(e.pointerId);
    down.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, pin, turns: e.button === 2 || e.ctrlKey || e.shiftKey || e.metaKey });
    still = down.size === 1;
    begin();
  });

  stage.addEventListener('click', (e) => {
    if (slipped && e.detail) e.stopPropagation(); // a key press has no detail
  }, { capture: true });

  stage.addEventListener('pointermove', (e) => {
    const p = down.get(e.pointerId);
    if (!p) return;
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    p.x = e.clientX;
    p.y = e.clientY;
    if (still && Math.hypot(p.x - p.x0, p.y - p.y0) < SLIP) return;
    still = false;
    if (p.pin && !slipped) canvas.setPointerCapture(e.pointerId);
    slipped = true;
    if (on.walker) return void (down.keys().next().value === e.pointerId && on.walker.look(dx, dy));
    if (down.size === 2) return void (paired ||= requestAnimationFrame(two)); // once both fingers have reported where they are
    if (down.size > 2) return;
    if (p.turns) return turnAt(pivot(held), -dx * TURN, dy * TURN);
    drag(held, p.x, p.y);
    trail = [...trail.slice(-5), { x: p.x, y: p.y, t: e.timeStamp }];
  });

  const up = (e) => {
    const p = down.get(e.pointerId);
    if (!down.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && still && !p.turns && !p.pin) {
      const twice = last && e.timeStamp - last.t < 380 && Math.hypot(p.x - last.x, p.y - last.y) < 34;
      last = twice ? null : { x: p.x, y: p.y, t: e.timeStamp };
      if (twice) on.double(e);
      else on.tap(e);
    } else if (!down.size && !p.turns && !on.walker) coast(e.timeStamp);
    still = false;
    begin();
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!now || ctl.landing) return;
    hold();
    const lines = e.deltaMode === 1 ? 30 : 1;
    const by = Math.max(-240, Math.min(240, e.deltaY * lines)) * (e.ctrlKey ? 0.01 : 0.0018); // a pinch on a trackpad arrives as a wheel with Ctrl
    if (on.walker) on.walker.stride(-by * 10);
    else zoomAt(groundUnder(e.clientX, e.clientY), Math.exp(by));
  }, { passive: false });
}

/** The next look at two fingers that have moved. */
let paired = 0;
/** Two fingers: spreading zooms, twisting turns, and moving both up or down side by side tips the map. */
function two() {
  paired = 0;
  if (down.size !== 2) return;
  const at = between();
  const { from } = pair;
  const [spread, twist, across, along] = [at.gap - from.gap, swing(from.angle, at.angle), at.x - from.x, at.y - from.y];
  if (!act) {
    const beside = Math.abs(Math.sin(from.angle)) < 0.7;
    if (Math.max(Math.abs(spread), Math.abs(twist) * at.gap, Math.hypot(across, along)) < 14) return;
    act = beside && Math.abs(along) > 2 * Math.abs(across) && Math.abs(along) > 1.5 * Math.abs(spread) && Math.abs(twist) < 0.15 ? 'tip' : 'grab';
  }
  if (act === 'tip') turnAt(pivot(), 0, (at.y - pair.y) * TURN);
  else {
    const spot = groundUnder(pair.x, pair.y);
    drag(spot, at.x, at.y);
    zoomAt(spot, pair.gap / at.gap);
    // fingers always twist a little while they pinch, so turning starts only once they mean it
    if (pair.turning) turnAt(pivot(spot), swing(pair.angle, at.angle));
    else pair.turning = Math.abs(twist) > 0.16;
  }
  Object.assign(pair, at);
}

/** Lets a drag run on for a moment after the finger is lifted. */
function coast(t) {
  const recent = trail.filter((p) => t - p.t < 90);
  if (calm.matches || recent.length < 2) return;
  const [a, b] = [recent[0], recent.at(-1)];
  const ms = Math.max(16, b.t - a.t);
  const from = groundUnder(a.x, a.y);
  const to = groundUnder(b.x, b.y);
  let [vx, vy] = [(from.x - to.x) / ms, (from.y - to.y) / ms];
  const most = distance() / 500;
  const speed = Math.hypot(vx, vy);
  if (speed < distance() / 6000) return;
  if (speed > most) [vx, vy] = [(vx * most) / speed, (vy * most) / speed];
  let before = performance.now();
  run((time) => {
    const dt = Math.min(50, time - before);
    before = time;
    shift(vx * dt, vy * dt);
    const slow = Math.exp(-dt / 160);
    vx *= slow;
    vy *= slow;
    return Math.hypot(vx, vy) > distance() / 20000;
  });
}

let running = 0;
/** Calls `step(time)` on every frame until it returns false or a finger comes down. */
function run(step) {
  cancelAnimationFrame(running);
  const go = (t) => (running = !down.size && step(t) ? requestAnimationFrame(go) : 0);
  running = requestAnimationFrame(go);
}

/** Buttons that keep going while they are held down, and take one step when they are tapped or pressed with a key. */
export function holdable(button, step, each) {
  let timer;
  let ran = false;
  const stop = () => {
    clearTimeout(timer);
    timer = 0;
  };
  button.addEventListener('pointerdown', () => {
    ran = false;
    hold();
    timer = setTimeout(() => {
      ran = true;
      let before = performance.now();
      const go = (t) => {
        if (!timer) return;
        each(Math.min(0.05, Math.max(0, t - before) / 1000));
        before = t;
        requestAnimationFrame(go);
      };
      requestAnimationFrame(go);
    }, 220);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, stop);
  button.addEventListener('click', (e) => {
    stop();
    if (!ran || !e.detail) step(); // a key press has no detail
    ran = false;
  });
}
