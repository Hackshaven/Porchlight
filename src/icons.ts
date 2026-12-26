// Small line icons for the home page tiles and the map's buttons. Drawn here so the site needs no icon font.
// Each is a 24 x 24 path set, stroked in the current text color.

const PATHS = {
  house: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6',
  question: 'M4 5h16v11H9l-5 4zM10 9a2 2 0 1 1 3 1.7c-.6.4-1 .8-1 1.5M12 14.5v.01',
  brush: 'M14 4l6 6-7 7-6-6zM7 11l-3 3a2.5 2.5 0 0 0 0 3.5L6.5 20a2.5 2.5 0 0 0 3.5 0l3-3',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7',
  form: 'M6 4h12v17H6zM9 2.5h6v3H9zM9 10h6M9 13.5h6M9 17h3',
  key: 'M14 10a4 4 0 1 0-1.2 2.8L20 20M16.5 16.5l2-2M18.5 18.5l2-2',
  send: 'M4 12 20 4l-4 16-4-6zM12 14l8-10',
  chat: 'M4 5h16v11H9l-5 4zM8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  up: 'M12 20V4M5 11l7-7 7 7',
  down: 'M12 4v16M5 13l7 7 7-7',
  turnLeft: 'M4 4v5h5M4.6 9A8.2 8.2 0 1 1 4 14',
  turnRight: 'M20 4v5h-5M19.4 9A8.2 8.2 0 1 0 20 14',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  close: 'M6 6l12 12M18 6 6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  calendar: 'M4 6h16v14H4zM4 10.5h16M8 3.5V8M16 3.5V8',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  pause: 'M7.5 5.5h2v13h-2zM14.5 5.5h2v13h-2z',
  play: 'M8 5l11 7-11 7z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0M12 5V3',
  map: 'M9 4 3 6.5v13L9 17l6 3 6-2.5v-13L15 7zM9 4v13M15 7v13',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName, size = 28): string {
  // Bigger icons get a thinner line so they look the same weight.
  const stroke = size > 40 ? 1.4 : 1.8;
  return `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="${PATHS[name]}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
