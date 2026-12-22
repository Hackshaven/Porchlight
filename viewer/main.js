// Starts the map. The app is loaded in a second step, so a browser that can't draw in 3D
// (or a file that can't be fetched) ends in a sentence and a link instead of a blank page.
import { $, base, el } from './dom.js';

try {
  const { start } = await import('./app.js');
  await start();
} catch (err) {
  console.error(err);
  $('#load').hidden = false;
  $('#load').replaceChildren('The 3D map could not load here. ', el('a', { href: `${base}/list`, textContent: 'The plain list' }), ' has the same information.');
}
