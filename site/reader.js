// The sample comic on the landing page. Without this script the page still shows its first panel.
import { PANELS } from './panels.js';

// The service worker of 26 December 2026 showed this page at /app. Without it, the reader opens again.
if (/^\/app\/?$/.test(location.pathname)) {
  const workers = (await navigator.serviceWorker?.getRegistrations()) ?? [];
  const removed = await Promise.all(workers.map((worker) => worker.unregister()));
  if (removed.includes(true)) location.reload();
}

const $ = (id) => document.getElementById(id);
let at = 0;

const japanese = () => window.speechSynthesis?.getVoices().find((v) => v.lang.replace('_', '-').startsWith('ja'));
function say(text) {
  const voice = japanese();
  if (!voice) return;
  speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(text);
  Object.assign(speech, { voice, lang: 'ja-JP', rate: 0.8 });
  speechSynthesis.speak(speech);
}
const offerVoice = () => ($('listen').hidden = !japanese());
window.speechSynthesis?.addEventListener?.('voiceschanged', offerVoice);

function show(index) {
  at = index;
  const { alt, english, words } = PANELS[at];
  Object.assign($('picture'), { src: `/site/panels/${at + 1}.webp`, alt });
  $('line').replaceChildren(
    ...words.flatMap(([written, kana, romaji, meaning], i) => {
      if (!kana) return [written];
      const word = document.createElement('button');
      word.type = 'button';
      word.textContent = kana;
      word.addEventListener('click', () => {
        for (const other of $('line').children) other.removeAttribute('aria-current');
        word.setAttribute('aria-current', 'true');
        $('meaning').textContent = `${romaji}: ${meaning}${written === kana ? '' : `, written ${written}`}`;
        say(written);
      });
      return i ? [' ', word] : [word];
    })
  );
  $('meaning').textContent = english;
  $('count').textContent = `${at + 1} of ${PANELS.length}`;
  $('back').disabled = at === 0;
  $('next').textContent = at === PANELS.length - 1 ? 'Start again' : 'Next';
}

$('next').addEventListener('click', () => show((at + 1) % PANELS.length));
$('back').addEventListener('click', () => show(Math.max(0, at - 1)));
$('listen').addEventListener('click', () => say(PANELS[at].original));
offerVoice();
show(0);
document.querySelector('.bar').hidden = false;

$('fit').hidden = false;
for (const choice of document.getElementsByName('theme')) {
  choice.addEventListener('change', () => (document.documentElement.dataset.theme = choice.value));
}
$('size').addEventListener('input', () => {
  document.documentElement.style.setProperty('--grow', $('size').value / 100);
  $('size-now').textContent = `${$('size').value}%`;
});
