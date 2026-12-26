// Shows the helper's answer on the Ask page, above what the search found (docs/ask.md). The button there is
// an ordinary form, whose answer is a page like this one. This sends the same form, takes the answer out of
// that page and puts it here, so nobody waits at an empty page. A question asked on this site starts by itself.

const SLOW = 10_000; // when to say that it takes longer than usual
const PERSON = 5_000; // when to say that there may be a box to tick
const GIVE_UP = 60_000;
const LOOK = 200;

const found = document.getElementById('found');
const said = document.getElementById('said');
const card = found.querySelector('[data-answer]');
const title = card.querySelector('h2');
const line = card.querySelector('.sub');
const form = card.querySelector('form');
const button = form.querySelector('button');
const name = card.dataset.helper;
const cant = `${name} can't answer right now`;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let asking = false;

/** What the card says while there is no answer in it. The dots move for four seconds, then stand still, so new words leave them in place. */
function tell(heading, text, busy = false) {
  title.firstChild.data = heading;
  const dots = title.querySelector('.dots');
  if (!busy) dots?.remove();
  else if (!dots) title.insertAdjacentHTML('beforeend', '<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>');
  line.textContent = text;
  button.style.display = busy ? 'none' : '';
  said.textContent = `${heading}. ${text}`;
}

/** Waits for the check that someone is a person, on a site that has it. It works by itself, but it can ask for a tap. */
async function person() {
  if (!form.querySelector('.cf-turnstile')) return true;
  for (let waited = 0; waited < GIVE_UP; waited += LOOK) {
    if (form.querySelector('[name="cf-turnstile-response"]')?.value) return true;
    // Some browsers and add-ons don't let the check in at all.
    if (waited === PERSON * 2 && !window.turnstile) return false;
    if (waited === PERSON && window.turnstile) tell('One quick check', 'If you see a box here, tick it to show that you’re a person.', true);
    await wait(LOOK);
  }
  return false;
}

/** Puts an answer on the page. For someone who has read on past the card, a button waits until they want it. */
function show(html) {
  history.replaceState({ ...history.state, answer: html }, '');
  said.textContent = `${name} has an answer.`;
  if (card.getBoundingClientRect().bottom > 0) {
    found.innerHTML = html;
    return;
  }
  const ready = document.createElement('button');
  ready.className = 'btn ready';
  ready.type = 'button';
  ready.textContent = `See what ${name} says`;
  const open = () => {
    seen.disconnect();
    ready.remove();
    found.innerHTML = html;
  };
  const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && open());
  seen.observe(card);
  ready.addEventListener('click', () => {
    open();
    found.scrollIntoView();
    found.focus({ preventScroll: true });
  });
  document.body.append(ready);
}

async function ask() {
  if (asking) return;
  asking = true;
  tell(`${name} is reading`, 'The answer will show up here in a few seconds.', true);
  let slow;
  try {
    if (!(await person())) {
      tell(cant, "The check that you're a person didn't finish. Search still works, and here's what it found.");
      return;
    }
    tell(`${name} is reading`, 'The answer will show up here in a few seconds.', true);
    slow = setTimeout(() => tell(`${name} is still reading`, 'This is taking longer than usual. What the search found is ready below.', true), SLOW);
    const answer = await fetch(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form)), signal: AbortSignal.timeout(GIVE_UP) });
    const page = new DOMParser().parseFromString(await answer.text(), 'text/html').getElementById('found');
    // A card like this one means there's no answer yet, and says why. A page with neither is from a site whose helper was just turned off.
    const again = page?.querySelector('[data-answer]');
    if (answer.ok && page && !again) show(page.innerHTML);
    else tell(again?.querySelector('h2').textContent ?? cant, again?.querySelector('.sub').textContent ?? "Search still works, and here's what it found.");
  } catch {
    tell(cant, "Search still works, and here's what it found.");
  } finally {
    clearTimeout(slow);
    asking = false;
    button.textContent = 'Try again';
    // Each check works once.
    if (form.isConnected) window.turnstile?.reset?.();
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  ask();
});
// Someone who comes back to this page sees the answer they had.
if (history.state?.answer) found.innerHTML = history.state.answer;
else if (card.dataset.answer === 'now') ask();

export {};
