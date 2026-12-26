// Makes the Copy button beside a field work (copyable in src/render.ts). The button is hidden until this
// script is here, because without it people pick the words and copy them as they would anywhere.

const SHOWN = 2500;

for (const button of document.querySelectorAll('button[data-copy]')) {
  const field = document.getElementById(button.dataset.copy);
  const word = button.firstChild;
  const status = button.nextElementSibling;
  const said = word.textContent;
  let back;
  button.style.display = '';
  button.addEventListener('click', async () => {
    // When the browser won't copy, the words are left picked so that the person can.
    const now = (await copied(field)) ? 'Copied' : 'Selected';
    word.textContent = status.textContent = now;
    clearTimeout(back);
    back = setTimeout(() => {
      word.textContent = said;
      status.textContent = '';
    }, SHOWN);
  });
}

async function copied(field) {
  try {
    await navigator.clipboard.writeText(field.value);
    return true;
  } catch {
    // An older browser, or one that asked the person and heard no.
    field.focus();
    field.setSelectionRange(0, field.value.length);
    return document.execCommand('copy');
  }
}

export {};
