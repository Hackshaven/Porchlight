// The home page's banner when it shows the weather: a sky the app draws behind the pack's land, with the
// sun or the moon, clouds, rain, snow, fog, wind and the pack's own pictures for some days (docs/banner.md).
// All of it is HTML and CSS, without a script. Everything that moves can be paused, and nothing moves for
// people who asked their device for less motion.

import type { BannerExtra, Pack } from './types.ts';
import type { WeatherAlert } from './alerts.ts';
import { forecastHref } from './alerts.ts';
import { clockWords } from './board.ts';
import { today } from './clocks.ts';
import { escapeHtml as e } from './markdown.ts';
import { icon } from './icons.ts';
import { timeZoneOf } from './requests.ts';
import { onDay, skyWords, wordsOf, type Hour, type Scene, type Sky, type WeatherNow } from './weather-now.ts';

/** The pieces of the home page's top part that the weather fills in. */
export interface LiveBanner {
  /** Styles for this scene only. */
  css: string;
  /** Behind the text, and between it and the tasks. Both are decoration. */
  back: string;
  front: string;
  /** What it's like outside, in words. */
  now: string;
}

// ---- colors

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
export function mix(a: string, b: string, share: number): string {
  const [x, y] = [channels(a), channels(b)];
  return hexOf(x.map((v, i) => v + (y[i] - v) * share));
}
function light(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** A sky color moved toward the header's until every text color can be read on it. */
export function readable(sky: string, header: string, texts: string[]): string {
  for (let share = 0; share < 1; share += 0.05) {
    const color = mix(sky, header, share);
    if (texts.every((t) => contrast(color, t) >= 4.6)) return color;
  }
  return header;
}

/** The sky behind the text, halfway down, and where it meets the land. */
type Colors = [string, string, string];
const CLEAR: Record<Hour, Colors> = {
  dawn: ['#44557c', '#a58aa6', '#f2c3a4'],
  day: ['#35698f', '#6ca3c4', '#b5d8e4'],
  dusk: ['#4b4668', '#b0687a', '#f0a765'],
  night: ['#14233a', '#1d3350', '#35557a'],
};
const GRAY: Record<Hour, Colors> = {
  dawn: ['#4b5669', '#7f8494', '#c3b3b2'],
  day: ['#50666f', '#8499a1', '#b9c6c9'],
  dusk: ['#474a5e', '#7b7284', '#c39c8d'],
  night: ['#1c2733', '#2a3846', '#41525f'],
};
const STORM: Record<Hour, Colors> = {
  dawn: ['#3d4557', '#5d6476', '#8f8c98'],
  day: ['#3c4a57', '#5b6b78', '#8b9aa0'],
  dusk: ['#383a4e', '#5b566a', '#8d7a82'],
  night: ['#161e2a', '#212c39', '#33424f'],
};
const SMOKE: Record<Hour, Colors> = {
  dawn: ['#5c5048', '#a88468', '#d9a878'],
  day: ['#66594a', '#b39572', '#dcbd92'],
  dusk: ['#5a4440', '#a96f50', '#dd9257'],
  night: ['#292522', '#3c342e', '#55483d'],
};

function skyColors(hour: Hour, sky: Sky): Colors {
  if (sky.haze === 'smoke') return SMOKE[hour];
  if (sky.thunder || (sky.falling === 'rain' && sky.amount === 3)) return STORM[hour];
  if (sky.cover === 'cloudy') return GRAY[hour];
  const clear = CLEAR[hour];
  return sky.cover === 'partly' ? (clear.map((c, i) => mix(c, GRAY[hour][i], 0.25)) as Colors) : clear;
}

// ---- shapes

/** A drawing that repeats, as a CSS background. */
const tile = (width: number, height: number, body: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`)}")`;
const drawn = (box: string, body: string) => `<svg viewBox="${box}">${body}</svg>`;

const CLOUD = 'M24 64a20 20 0 0 1 2-40 32 32 0 0 1 58-9 24 24 0 0 1 40 11 27 27 0 0 1 52 4 17 17 0 0 1 4 34z';

/** Dots or streaks, spread the same way on every visit. */
function scatter(count: number, seed: number, draw: (a: number, b: number, c: number) => string): string {
  let s = seed;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: count }, () => draw(next(), next(), next())).join('');
}
const n1 = (v: number) => String(Math.round(v * 10) / 10);

/** The lit part of the moon's face, one unit wide on each side of the middle. */
export function moonPath(lit: number, growing: boolean): string {
  const side = growing ? 1 : 0;
  // The edge of the shadow is half an ellipse: it bulges into the dark side once more than half is lit.
  return `M0-1A1 1 0 0 ${side} 0 1A${Math.abs(1 - 2 * lit).toFixed(3)} 1 0 0 ${lit > 0.5 ? side : 1 - side} 0-1z`;
}

// ---- the parts of a scene: each has its own markup and styles, and only what a scene uses is sent

interface Bits {
  css: string[];
  /** Styles for people who take motion. Only what people can see move: anything here brings the pause button with it. */
  motion: string[];
  back: string[];
  front: string[];
}

/** Clouds that cross slowly: [from the left in %, height over the hills in px, size, seconds to cross]. The high ones need a wide window. */
const LOW: Array<[number, number, number, number]> = [[8, 30, 0.62, 190], [57, 58, 0.95, 240], [86, 12, 0.7, 170]];
const HIGH: Array<[number, number, number, number]> = [[66, 180, 1.25, 260], [90, 270, 0.9, 210]];

function fewClouds(bits: Bits, colors: Colors, { dark, sky, hour }: Scene): void {
  const color = dark ? mix(colors[2], '#ffffff', 0.1) : mix(colors[2], '#ffffff', hour === 'day' ? 0.75 : 0.4);
  const cloud = (high: boolean) => ([x, up, size, secs]: (typeof LOW)[number]) => {
    const time = Math.round(secs * (sky.windy ? 0.3 : 1));
    // Each starts where it stands when nothing moves: that far into a trip from -25% to 110% of the width.
    return `<i class="wx-cloud${high ? ' high' : ''}" style="left:${x}%;--up:${up}px;--w:${Math.round(210 * size)}px;--from:${-(x + 25)}vw;--to:${110 - x}vw;--t:${time}s;--d:-${Math.round((time * (x + 25)) / 135)}s">${drawn('0 0 200 66', `<path d="${CLOUD}" fill="${color}"/>`)}</i>`;
  };
  bits.css.push(`.wx-cloud{position:absolute;bottom:calc(var(--hz) + var(--up));width:var(--w)}.wx-cloud.high{display:none}
@media (max-width:820px){.wx-cloud{bottom:calc(var(--hz) + var(--up)*.8);width:calc(var(--w)*.5)}}
@media (min-width:1100px){.wx-cloud.high{display:block}}`);
  // On a phone the same trip is a third as long, so it takes half the time: any slower and nobody would see it.
  bits.motion.push('.wx-cloud{animation:wx-drift var(--t) linear var(--d) infinite}@keyframes wx-drift{from{transform:translateX(var(--from))}to{transform:translateX(var(--to))}}@media (max-width:820px){.wx-cloud{animation-duration:calc(var(--t)/2);animation-delay:calc(var(--d)/2)}}');
  bits.back.push(`<div class="wx-aside">${HIGH.map(cloud(true)).join('')}</div>${LOW.map(cloud(false)).join('')}`);
}

/**
 * A gray day: three decks of cloud, the lowest at the back. The page's text lies on them, so their colors
 * stay between the header's and the sky's, and the text can be read on both.
 */
function manyClouds(bits: Bits, colors: Colors, { sky }: Scene, header: string): void {
  const decks = [{ share: 1, up: -30, secs: 150 }, { share: 0.62, up: 84, secs: 110 }, { share: 0.3, up: 205, secs: 190 }];
  bits.css.push(`.wx-deck{position:absolute;top:0;left:0;right:0;bottom:calc(var(--te) + var(--up));background:var(--c)}.wx-deck i{position:absolute;left:-480px;right:0;top:calc(100% - 1px);height:60px;background:var(--edge)}
@media (max-width:820px){.wx-deck i{left:-240px;height:30px;background-size:240px 30px}}`);
  // Without wind they'd move too slowly to see, so they stay where they are.
  if (sky.windy) bits.motion.push('.wx-deck i{animation:wx-deck var(--t) linear infinite}@keyframes wx-deck{to{transform:translateX(480px)}}@media (max-width:820px){.wx-deck i{animation-name:wx-deck-s}}@keyframes wx-deck-s{to{transform:translateX(240px)}}');
  for (const d of decks) {
    const c = mix(header, colors[0], d.share);
    const edge = tile(480, 60, `<path d="M0 0H480V26a46 30 0 0 1-84 10 62 38 0 0 1-112 2 54 34 0 0 1-98 0 66 40 0 0 1-118-4A44 28 0 0 1 0 26z" fill="${c}"/>`);
    bits.back.push(`<div class="wx-deck" style="--up:${d.up}px;--c:${c};--t:${Math.round(d.secs * (sky.windy ? 0.35 : 1))}s;--edge:${e(edge)}"><i></i></div>`);
  }
}

function stars(bits: Bits): void {
  const some = (seed: number, count: number) => tile(420, 300, scatter(count, seed, (x, y, r) => `<circle cx="${n1(x * 420)}" cy="${n1(y * 300)}" r="${n1(0.5 + r * r * 1.3)}" fill="#fff"/>`));
  bits.css.push(`.wx-stars{position:absolute;inset:0 0 var(--hz);opacity:.9}.wx-stars i{position:absolute;inset:0}`);
  bits.motion.push('.wx-stars i+i{animation:wx-shine 2.2s ease-in-out infinite alternate}@keyframes wx-shine{from{opacity:.1}}');
  bits.back.push(`<div class="wx-stars wx-aside"><i style="background:${e(some(11, 34))}"></i><i style="background:${e(some(77, 18))}"></i></div>`);
}

/** One falls every twelve seconds on a clear night, low in the sky where no text is. */
function shootingStar(bits: Bits): void {
  bits.css.push('.wx-shoot{position:absolute;left:70%;bottom:calc(var(--hz) + var(--range)*.5);width:clamp(70px,9vw,130px);height:2px;border-radius:2px;background:linear-gradient(to right,#fff,rgba(255,255,255,0));opacity:0}');
  bits.motion.push('.wx-shoot{animation:wx-shoot 12s ease-in -9.5s infinite}@keyframes wx-shoot{0%{opacity:0;transform:rotate(-16deg)}2%{opacity:1}7%{opacity:1}10%,100%{opacity:0;transform:rotate(-16deg) translateX(max(-32vw,-420px))}}');
  bits.back.push('<i class="wx-shoot"></i>');
}

function sunOrMoon(bits: Bits, { hour, dark, sun, moon, sky }: Scene): void {
  if (sky.cover === 'cloudy') return;
  // The sun goes down in the picture and doesn't come up in it: at dawn there is only the light.
  if (!dark && hour !== 'dawn') {
    const color = sky.haze === 'smoke' ? '#ee7a45' : hour === 'day' ? '#ffdf86' : '#ffb95e';
    bits.css.push(`.wx-sun{position:absolute;left:var(--x);bottom:calc(var(--hz) + ${sun.toFixed(2)}*var(--range));width:var(--size);aspect-ratio:1;margin:0 0 calc(var(--size)/-2) calc(var(--size)/-2);border-radius:50%;background:${color}}
.wx-sun::before,.wx-sun::after{content:"";position:absolute;inset:max(-22%,-34px);border-radius:50%;background:${color};opacity:.28;z-index:-1}.wx-sun::after{inset:max(-52%,-80px);opacity:.15}`);
    bits.back.push('<i class="wx-sun"></i>');
  }
  if (dark && moon) {
    bits.css.push(`.wx-moon{position:absolute;left:var(--mx);bottom:calc(var(--hz) + ${(0.12 + moon.height * 0.88).toFixed(2)}*var(--range));width:var(--moon);margin-left:calc(var(--moon)/-2)}`);
    bits.back.push(`<i class="wx-moon">${drawn('-1.5 -1.5 3 3', `<circle r="1.45" fill="#f6efd6" opacity="${(0.12 * moon.lit).toFixed(2)}"/><circle r="1" fill="#f6efd6" opacity=".1"/><path d="${moonPath(moon.lit, moon.growing)}" fill="#f6efd6"/>`)}</i>`);
  }
}

function falling(bits: Bits, { sky, dark }: Scene): void {
  if (!sky.falling) return;
  const amount = sky.amount ?? 2;
  const snow = sky.falling === 'snow';
  const lean = snow ? (sky.windy ? 34 : 4) : sky.windy ? 26 : 9;
  // Each layer repeats its tile and moves down by one of them, so it never seems to start over.
  const layers = snow
    ? [[200, 15, 0.8, 0.9, 15], [310, 13, 1.7, 1.2, 12], [430, 9, 2.8, 1.5, 10]].map(([size, count, r, more, secs], i) => ({ size, secs: secs / (sky.windy ? 2.2 : 1), body: scatter(count * (amount > 2 ? 2 : 1), 31 + i, (x, y, z) => `<circle cx="${n1(8 + x * (size - 16))}" cy="${n1(8 + y * (size - 16))}" r="${n1(r + z * more)}" fill="#fff"/>`) }))
    : [[170, 9, 13, 0.9], [230, 9, 20, 0.75], [290, 10, 27, 0.62]].map(([size, count, long, secs], i) => ({ size, secs, body: `<g stroke="${dark ? '#9fb6c6' : '#dbe7ec'}" stroke-width="${1 + i * 0.3}" stroke-linecap="round" opacity=".${5 + i}">${scatter(count, 53 + i, (x, y, z) => { const at = n1(4 + y * (size - long * 1.4 - 8)); return `<path d="M${n1(4 + x * (size - 8))} ${at}v${n1(long * (0.8 + z * 0.6))}"/>`; })}</g>` }));
  bits.css.push(`.wx-fall{position:absolute;inset:-25% -25%;transform:rotate(${lean}deg)}.wx-fall i{position:absolute;inset:calc(var(--s)*-1) 0 0;background:var(--b)}`);
  bits.motion.push('.wx-fall i{animation:wx-fall var(--t) linear infinite}@keyframes wx-fall{to{transform:translateY(var(--s))}}');
  bits.front.push(`<div class="wx-aside"><div class="wx-fall">${layers.slice(0, snow ? amount + 1 : amount).map((l) => `<i style="--s:${l.size}px;--t:${n1(l.secs)}s;--b:${e(tile(l.size, l.size, l.body))}"></i>`).join('')}</div></div>`);
}

function thunder(bits: Bits): void {
  // One flash, then nine quiet seconds: far below what can trouble people who are sensitive to flashing.
  bits.css.push('.wx-bolt{position:absolute;left:62%;bottom:calc(var(--hz) - 14px);width:clamp(34px,5vw,70px);opacity:.85}');
  bits.motion.push('.wx-bolt{animation:wx-bolt 9s linear infinite}@keyframes wx-bolt{0%,4%,100%{opacity:0}1%{opacity:1}3%{opacity:.7}}');
  bits.back.push(`<i class="wx-bolt">${drawn('0 0 50 100', '<path d="M30 0L8 48h15L12 100 44 38H27L40 0z" fill="#ffeeb0"/>')}</i>`);
}

function haze(bits: Bits, { sky, dark }: Scene): void {
  const color = sky.haze === 'smoke' ? (dark ? '110,88,70' : '206,160,110') : dark ? '120,138,150' : '226,232,230';
  bits.css.push(`.wx-haze{position:absolute;inset:auto 0 0;height:calc(var(--te) + 10px);background:linear-gradient(rgba(${color},0),rgba(${color},.42) 45%,rgba(${color},.16))}.wx-haze i{position:absolute;left:-12%;right:-12%;height:26%;border-radius:50%;background:radial-gradient(closest-side,rgba(${color},.8),rgba(${color},0))}.wx-haze i:nth-child(1){top:22%}.wx-haze i:nth-child(2){top:44%;margin-left:-30%}.wx-haze i:nth-child(3){top:64%;margin-left:22%}`);
  bits.front.push('<div class="wx-haze"><i></i><i></i><i></i></div>');
}

function wind(bits: Bits): void {
  const gust = (left: number, up: string, width: number, late: number) => `<i class="wx-gust" style="left:${left}%;bottom:${up};width:${width}px;--d:${late}s">${drawn('0 0 260 60', '<path pathLength="100" d="M4 40H170c34 0 38-32 14-34-18-1-22 18-8 22M40 52H214c26 0 30-22 12-24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>')}</i>`;
  bits.css.push('.wx-gust{position:absolute;opacity:.55}@media (max-width:820px){.wx-gust{transform:scale(.55);transform-origin:0 100%}}');
  bits.motion.push('.wx-gust path{stroke-dasharray:38 162;animation:wx-gust 4.6s ease-in var(--d) infinite}@keyframes wx-gust{0%{stroke-dashoffset:39}70%,100%{stroke-dashoffset:-101}}');
  bits.front.push(gust(16, 'calc(var(--hz) - 8px)', 250, 0) + gust(52, 'calc(var(--hz) + 34px)', 300, -1.7) + gust(74, 'calc(var(--land)*.34)', 230, -3.1));
}

const BURSTS: Array<[number, number, number, string]> = [[73, 0.5, 1, '#ffd27a'], [87, 0.8, 1.3, '#f08a6c'], [79, 1, 0.8, '#a9d5e8'], [95, 0.35, 0.7, '#f3ecd2']];
function fireworks(bits: Bits): void {
  bits.css.push('.wx-burst{position:absolute;bottom:calc(var(--hz) + var(--up)*var(--range));--side:calc(var(--w)*clamp(90px,15vw,220px));width:var(--side);margin:0 0 calc(var(--side)/-2) calc(var(--side)/-2)}');
  bits.motion.push('.wx-burst{animation:wx-burst 4.4s ease-out var(--d) infinite both}@keyframes wx-burst{0%{transform:scale(.04);opacity:0}8%{opacity:1}45%{transform:scale(1);opacity:1}75%,100%{transform:scale(1.06) translateY(5%);opacity:0}}');
  bits.back.push(BURSTS.map(([left, up, w, color], i) => {
    const rays = Array.from({ length: 16 }, (_, k) => {
      const [x, y] = [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)];
      const far = k % 2 ? 40 : 47;
      return `<path d="M${n1(x * 16)} ${n1(y * 16)}L${n1(x * (far - 7))} ${n1(y * (far - 7))}"/><circle cx="${n1(x * far)}" cy="${n1(y * far)}" r="1"/>`;
    }).join('');
    return `<i class="wx-burst" style="left:${left}%;--up:${up};--w:${w};--d:${-1.1 * i}s">${drawn('-50 -50 100 100', `<g stroke="${color}" stroke-width="1.6" stroke-linecap="round" fill="${color}">${rays}</g>`)}</i>`;
  }).join(''));
}

// ---- the land, and the pack's pictures on it

/** How the light falls on the land. A filter, so a pack needs no night picture. */
function lightOn({ hour, dark, sky }: Scene): string {
  if (hour === 'night') return 'brightness(.52) saturate(.3) sepia(.62) hue-rotate(166deg) saturate(1.15)';
  if (dark) return 'brightness(.66) saturate(.7) sepia(.2)';
  if (sky.haze === 'smoke') return 'brightness(.86) saturate(.8) sepia(.3)';
  if (hour === 'dusk') return 'brightness(.86) sepia(.2)';
  if (hour === 'dawn') return 'brightness(.88) saturate(.85) sepia(.1)';
  if (sky.haze) return 'brightness(.98) saturate(.6)';
  if (sky.thunder) return 'brightness(.74) saturate(.75)';
  if (sky.falling === 'rain') return 'brightness(.84) saturate(.8)';
  if (sky.cover === 'cloudy' && !sky.falling) return 'brightness(.92) saturate(.85)';
  return '';
}

const MOVES: Record<NonNullable<BannerExtra['move']>, string> = {
  // Each picture shines for a second and is dim for one, so two of them take turns.
  twinkle: '.wx-twinkle{animation:wx-twinkle 2.4s ease-in-out infinite}.wx-twinkle~.wx-twinkle{animation-delay:-1.2s}@keyframes wx-twinkle{0%,38%,100%{opacity:1}50%,88%{opacity:.2}}',
  // A small step to the side and back, in terms of the picture's height, so it's as big as the animal is.
  bob: '.wx-bob{animation:wx-bob 2.4s ease-in-out infinite}@keyframes wx-bob{0%,100%{transform:none}25%,75%{transform:translate(calc(var(--land)*.012),calc(var(--land)*-.018))}50%{transform:translateX(calc(var(--land)*.024))}}',
  cross: '.wx-cross{animation:wx-cross 44s linear -14s infinite}@keyframes wx-cross{from{transform:translateX(-105%)}to{transform:translateX(105%)}}',
  blow: '.wx-blow{animation:wx-blow 11s linear -3s infinite}.wx-blow~.wx-blow{animation-duration:16s;animation-delay:-6s}@keyframes wx-blow{from{transform:translateX(-105%)}20%{transform:translate(-63%,-1.5%)}40%{transform:translate(-21%,1%)}60%{transform:translate(21%,-2%)}80%{transform:translate(63%,.5%)}to{transform:translateX(105%)}}',
};

/** The pack's extra pictures that fit this day and this weather, in the pack's order. */
export function extrasFor(extras: BannerExtra[], scene: Scene): BannerExtra[] {
  const words = wordsOf(scene);
  const taken = new Set<string>();
  return extras.filter((x) => {
    if ((x.days && !onDay(x.days, scene.day)) || !(x.when ?? []).every((w) => words.has(w)) || (x.group && taken.has(x.group))) return false;
    if (x.group) taken.add(x.group);
    return true;
  });
}

function land(pack: Pack, bits: Bits, scene: Scene, playful: boolean): string {
  const banner = pack.theme.art!.homeBanner!;
  const layers = banner.weather!;
  const img = (file: string | undefined, cls = '') => {
    const art = file ? pack.art?.[file] : undefined;
    return art ? `<img src="${e(art.src)}" alt="" width="${art.width}" height="${art.height}"${cls ? ` class="${cls}"` : ''}>` : '';
  };
  const filter = lightOn(scene);
  if (filter) bits.css.push(`.wx-lit{filter:${filter}}`);
  if (scene.dark) bits.css.push('.wx-dim{filter:brightness(.78) saturate(.85)}');
  const extras = playful ? extrasFor(layers.extras ?? [], scene) : [];
  for (const move of new Set(extras.map((x) => x.move))) if (move) bits.motion.push(MOVES[move]);
  return [
    // Without a picture of the land under snow, it snows on the usual one.
    img((scene.sky.falling === 'snow' && layers.snow) || layers.land, filter ? 'wx-lit' : ''),
    scene.dark ? img(layers.lights) : '',
    // After dark a picture is dim too, unless it's one that shines.
    ...extras.map((x) => img(x.file, [x.move ? `wx-${x.move}` : '', scene.dark && x.move !== 'twinkle' && !x.when?.includes('night') ? 'wx-dim' : ''].filter(Boolean).join(' '))),
  ].join('');
}

/** Sizes and places, in terms of the picture: how tall it is, where its hills end, and where the text over it ends. */
function frame(pack: Pack, colors: Colors): string {
  const banner = pack.theme.art!.homeBanner!;
  const layers = banner.weather!;
  const { width, height } = pack.art![layers.land];
  const tall = height / width;
  const rise = banner.rise ? Math.min(banner.rise, Math.floor(tall * 100)) : 0;
  const size = layers.sun?.size ?? 4.4;
  // Text only on the left in a wide window; in a narrow one it's everywhere above the picture.
  const thin = 'rgba(0,0,0,.3)';
  const mask = (value: string) => `-webkit-mask-image:${value};mask-image:${value}`;
  return `.hero.wx{--x:${layers.sun?.left ?? 78}%;--mx:${layers.moon?.left ?? layers.sun?.left ?? 78}%;--size:max(36px,${size}vw);--moon:max(30px,${n1(Math.min(size, 7) * 0.8)}vw);--range:230px;--land:${n1(tall * 100)}vw;--gap:${rise ? `min(${rise}vw,440px)*-1` : '24px'};--te:calc(var(--land) + var(--gap));--hz:calc(var(--land)*${layers.horizon / 100});background:linear-gradient(var(--header),${colors[0]} min(46%,calc(100% - var(--te))),${colors[0]} calc(100% - var(--te)),${colors[1]} calc(100% - (var(--te) + var(--hz))/2),${colors[2]} calc(100% - var(--hz)))}
.wx-back,.wx-front{position:absolute;inset:0;z-index:0;overflow:hidden;pointer-events:none}.wx i{display:block}.wx i svg{display:block;width:100%;overflow:visible}
.wx-aside{position:absolute;inset:0;overflow:hidden;${mask(`linear-gradient(to right,${thin} 58%,#000 68%),linear-gradient(to top,#000 calc(var(--te) - 30px),transparent calc(var(--te) + 30px))`)}}
.wx-land{position:relative;margin-top:calc(var(--gap));overflow:hidden;${banner.focus ? `--focus:${banner.focus}` : ''}}
.wx-land img{display:block;width:100%;height:var(--land);object-fit:cover;object-position:var(--focus,center)}.wx-land img+img{position:absolute;inset:0}
@media (max-width:999.98px){.hero.wx{--gap:${rise ? '-8px' : '24px'}}}
@media (max-width:820px){.hero.wx{--land:${rise ? `max(240px,${n1(tall * 100)}vw)` : '190px'};--gap:${rise ? '-8px' : '60px'};--range:${rise ? 120 : 84}px}.wx-aside{${mask(`linear-gradient(to top,#000 calc(var(--te) - 20px),${thin} calc(var(--te) + 40px))`)}}}
`;
}

// ---- in words

const NOW_STYLE = `.now{margin:28px 0 0;padding:12px 18px 6px;width:fit-content;max-width:100%;border:1px solid rgba(255,255,255,.3);border-radius:10px;background:var(--header);font-size:15px}
.hero .now p{color:var(--on-brand);margin:0 0 2px}.now b{font-family:var(--display);font-size:30px;line-height:1.1;margin-right:8px}
.now a{color:var(--on-brand)}.now .row{display:flex;flex-wrap:wrap;gap:0 20px}.now .row>*{display:inline-flex;align-items:center;gap:8px;min-height:44px}
.now .warn a{display:inline-flex;align-items:center;min-height:44px;font-weight:700}
@media (min-width:1100px){.now{position:absolute;top:0;right:24px;margin:0;max-width:330px}}
`;

/**
 * The small button in the banner's corner that stops everything that moves, and starts it again. Anything
 * that moves on its own for more than five seconds needs one (WCAG 2.2.2). It's a checkbox, so it takes no script.
 */
const STILL = `<label class="wx-still" title="Pause or play the animation"><input type="checkbox" id="wx-still" aria-label="Pause the animation">${icon('pause', 22)}${icon('play', 22)}</label>`;
const STILL_STYLE = `.wx-still{position:absolute;right:16px;bottom:14px;z-index:2;display:grid;place-items:center;width:44px;height:44px;border:1px solid rgba(255,255,255,.45);border-radius:50%;background:var(--header);color:var(--on-brand);cursor:pointer}.wx-still:hover{border-color:var(--on-brand)}
.wx-still>*{grid-area:1/1}.wx-still input{width:44px;height:44px;margin:0;opacity:0;cursor:pointer}.wx-still:has(:focus-visible){outline:3px solid var(--highlight);outline-offset:2px}.wx-still svg{pointer-events:none}.wx-still path{fill:currentColor}
.wx-still input:not(:checked)~svg:last-child,.wx-still input:checked~svg:nth-child(2){display:none}
@media (prefers-reduced-motion:reduce){.wx-still{display:none}}
`;

/** "5:15 PM", in the community's time zone. */
function clock(pack: Pack, iso: string): string {
  const [h, m] = new Intl.DateTimeFormat('en-US', { timeZone: timeZoneOf(pack), hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(iso)).filter((p) => p.type !== 'literal').map((p) => Number(p.value));
  return clockWords(h * 60 + m);
}

function windWords({ windMph, gustMph, windFrom }: WeatherNow): string {
  if (windMph === undefined) return '';
  if (windMph < 3 && !gustMph) return 'Calm';
  return `Wind ${windFrom ? `from the ${windFrom} ` : ''}at ${windMph} mph${gustMph ? `, gusts to ${gustMph}` : ''}`;
}

export interface BannerAsk {
  scene: Scene;
  /** The station's reading, or null for a preview. */
  reading: WeatherNow | null;
  alerts: WeatherAlert[];
}

/** The home page's top part for this weather. The pack's `land` is needed to draw it; without one there are only the words. */
export function liveBanner(pack: Pack, { scene, reading, alerts }: BannerAsk): LiveBanner {
  const layers = pack.theme.art?.homeBanner?.weather;
  const draws = Boolean(layers && pack.art?.[layers.land]);
  const serious = alerts.filter((a) => a.serious);
  const bits: Bits = { css: [], motion: [], back: [], front: [] };
  let ground = '';
  if (draws) {
    const { sky, dark } = scene;
    const c = pack.theme.colors;
    const header = c.header || c.brand;
    const [top, ...rest] = skyColors(scene.hour, sky);
    const colors: Colors = [readable(top, header, [c.tint, c.onBrand]), rest[0], rest[1]];
    bits.css.push(frame(pack, colors));
    if (dark && sky.cover !== 'cloudy') stars(bits);
    if (dark && sky.cover === 'clear' && !sky.haze && !serious.length) shootingStar(bits);
    sunOrMoon(bits, scene);
    if (dark && !serious.length && layers!.fireworks && onDay(layers!.fireworks, scene.day)) fireworks(bits);
    if (sky.cover === 'cloudy') manyClouds(bits, colors, scene, header);
    else if (sky.cover === 'partly') fewClouds(bits, colors, scene);
    if (sky.thunder) thunder(bits);
    // A bad storm is no time for jokes.
    ground = `<div class="wx-land">${land(pack, bits, scene, !serious.length)}</div>`;
    if (sky.haze) haze(bits, scene);
    falling(bits, scene);
    if (sky.windy) wind(bits);
  }
  const moves = bits.motion.length > 0;
  // In high contrast mode the sky goes away, so nothing is drawn behind the text.
  if (draws) bits.css.push('@media (forced-colors:active){.wx-back{display:none}}');
  const words = skyWords(scene.sky, scene.hour !== 'day');
  const wind_ = reading ? windWords(reading) : '';
  const now = `<section class="now" aria-label="Weather now">
${serious.map((a) => `<p class="warn"><a href="#alerts">${e(a.event)}</a></p>`).join('')}
${reading ? `<p><b>${reading.tempF}°F</b>${e(words)}</p>${wind_ ? `<p>${e(wind_)}</p>` : ''}<p>${e(reading.station)}, ${e(clock(pack, reading.at))}</p>` : `<p><strong>Preview:</strong> ${e(words.toLowerCase())}${scene.hour === 'day' ? '' : ` at ${scene.hour}`}</p><p>This isn’t the weather now.</p>`}
<div class="row">${reading ? `<a href="${e(forecastHref(pack.weather!.at))}">Forecast</a>` : '<a href="/">Real weather</a>'}</div>
</section>`;
  if (moves) {
    bits.css.push(`${STILL_STYLE}@media (prefers-reduced-motion:no-preference){${bits.motion.join('')}.wx:has(#wx-still:checked) :is(.wx-back,.wx-land,.wx-front) *{animation-play-state:paused!important}}`);
  }
  return {
    css: NOW_STYLE + bits.css.join('\n'),
    back: draws ? `<div class="wx-back" aria-hidden="true">${bits.back.join('')}</div>` : '',
    front: draws ? `${ground}<div class="wx-front" aria-hidden="true">${bits.front.join('')}</div>${moves ? STILL : ''}` : '',
    now,
  };
}

/** The day in the community, for the days in a pack's list. */
export const dayHere = (pack: Pack, now: Date) => today(timeZoneOf(pack), now);
