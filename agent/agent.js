// This illustration only changes the example on the page.
const desktop = document.querySelector('.desktop');
const buttons = [...document.querySelectorAll('.steps button')];
const examples = [
  ['Save as PDF', 'Save this as a PDF.', 'The agent saves the document to Downloads.'],
  ['Research.pdf', 'Now open this PDF.', 'It opens the same file without asking for its name.'],
  ['Downloads', 'Okay, close PDF.', 'Preview closes the window. The file stays in Downloads.']
];
function preview(index) {
  const [title, request, result] = examples[index];
  desktop.dataset.view = index;
  desktop.querySelector('[data-title]').textContent = title;
  desktop.querySelector('[data-request]').textContent = request;
  document.getElementById('result').textContent = result;
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', i === index));
}
buttons.forEach((button, i) => {
  button.addEventListener('click', () => preview(i));
  button.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const next = (i + (event.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length;
    buttons[next].focus();
    preview(next);
  });
});

const player = document.getElementById('player');
const video = player.querySelector('video');
if (typeof player.showModal === 'function' && video.canPlayType('video/mp4; codecs="avc1.640028"')) {
  let start = 0;
  video.addEventListener('loadedmetadata', () => {
    if (player.open) video.currentTime = start;
  });
  video.addEventListener('error', () => {
    player.querySelector('.fallback').hidden = false;
  });
  document.querySelectorAll('[data-start]').forEach(link => {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      start = Number(link.dataset.start);
      player.showModal();
      if (video.readyState >= 1) video.currentTime = start;
      // Leave native controls available if the browser requires an explicit play gesture.
      video.play().catch(() => {});
    });
  });
  player.querySelector('.close').addEventListener('click', () => player.close());
  player.addEventListener('click', event => {
    if (event.target !== player) return;
    const rect = player.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) player.close();
  });
  player.addEventListener('close', () => video.pause());
}
