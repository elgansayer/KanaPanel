// The sample comic on the landing page. Without this script the page still shows its first panel.
import { PANELS } from './panels.js';

/** The languages that this comic is drawn in. The Japanese one is in `panels.js`, where each word has its meaning. */
const COMICS = ['ar', 'bn', 'zh-Hans', 'en', 'fr', 'hi', 'ja', 'ko', 'es', 'th'];

// The service worker of 26 December 2026 showed this page at /app. Without it, the reader opens again.
if (/^\/app\/?$/.test(location.pathname)) {
  navigator.serviceWorker
    ?.getRegistrations()
    .then((workers) => Promise.all(workers.map((worker) => worker.unregister())))
    .then((removed) => removed.includes(true) && location.reload());
}

const $ = (id) => document.getElementById(id);
/** The texts of this page in its language, by their English. English has none. */
const texts = JSON.parse($('texts').textContent);
const t = (text, values = {}) => (texts[text] ?? text).replace(/\{(\w+)\}/g, (_, name) => values[name]);
let at = 0;
let language = 'ja';
/** What the comic shows in `language`. A word is [as printed, as shown, its sound, its meaning]. */
let panels = PANELS.map((panel, i) => ({ ...panel, picture: `/site/panels/${i + 1}.webp` }));

const voiceNow = () => window.speechSynthesis?.getVoices().find((v) => v.lang.split(/[-_]/)[0] === language.split('-')[0]);
function say(text) {
  const voice = voiceNow();
  if (!voice) return;
  speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(text);
  Object.assign(speech, { voice, lang: voice.lang.replace('_', '-'), rate: 0.8 });
  speechSynthesis.speak(speech);
}
const offerVoice = () => ($('listen').hidden = !voiceNow());
window.speechSynthesis?.addEventListener?.('voiceschanged', offerVoice);

function show(index) {
  at = index;
  const { alt, english, words, picture } = panels[at];
  Object.assign($('picture'), { src: picture, alt: t(alt) });
  Object.assign($('line'), { lang: language, dir: language === 'ar' ? 'rtl' : 'ltr' });
  $('line').replaceChildren(
    ...words.flatMap(([written, kana, romaji, meaning], i) => {
      if (!kana) return [written];
      const word = document.createElement('button');
      word.type = 'button';
      word.textContent = kana;
      word.addEventListener('click', () => {
        for (const other of $('line').children) other.removeAttribute('aria-current');
        word.setAttribute('aria-current', 'true');
        $('meaning').textContent = !romaji
          ? t(english)
          : written === kana
            ? `${romaji}: ${t(meaning ?? english)}`
            : t('{sound}: {meaning}, written {word}', { sound: romaji, meaning: t(meaning), word: written });
        say(written);
      });
      return i ? [' ', word] : [word];
    })
  );
  $('meaning').textContent = t(english);
  $('count').textContent = t('{n} of {total}', { n: at + 1, total: panels.length });
  $('back').disabled = at === 0;
  $('next').textContent = at === panels.length - 1 ? t('Start again') : t('Next');
}

$('next').addEventListener('click', () => show((at + 1) % panels.length));
$('back').addEventListener('click', () => show(Math.max(0, at - 1)));
$('listen').addEventListener('click', () => say(panels[at].original));

/** The same comic in another language, as the reader has it. */
async function load(code) {
  if (code === 'ja') return PANELS.map((panel, i) => ({ ...panel, picture: `/site/panels/${i + 1}.webp` }));
  const answer = await fetch(`/gallery/free-rainy-day-cat-${code.toLowerCase()}/chapter.json`);
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  const chapter = await answer.json();
  return chapter.panels.map(({ alt, image_url, dialogues: [line] }) => {
    const sounds = line.romaji.split(' ').map((sound) => sound.replace(/[.,!?…]+$/, ''));
    const words = line.spaced_kana.split(' ').map((word, i) => [word, word, sounds[i]]);
    return { alt, picture: image_url, original: line.original_jp, english: line.translation_en, words };
  });
}
/** A language in the language of this page, and as its speakers call it. */
function languageLabel(code) {
  const nameIn = (locale) => new Intl.DisplayNames([locale], { type: 'language' }).of(code);
  const [name, own] = [nameIn(document.documentElement.lang), nameIn(code)];
  return name === own ? name : `${name} (${own})`;
}
$('comic').append(...COMICS.map((code) => new Option(languageLabel(code), code, code === 'ja', code === 'ja')));
$('comic').addEventListener('change', async () => {
  const chosen = $('comic').value;
  try {
    const loaded = await load(chosen);
    if (chosen !== $('comic').value) return; // Another one was chosen in the meantime
    [panels, language] = [loaded, chosen];
  } catch {
    $('comic').value = language;
    return;
  }
  offerVoice();
  show(0);
});
offerVoice();
show(0);
document.querySelector('.bar').hidden = false;

// The reader opens in the language of this page, also when that is not the one of the browser
for (const link of document.querySelectorAll('a[href="/app"]')) {
  link.addEventListener('click', () => {
    try {
      localStorage.setItem('kanapanel_language', document.documentElement.lang.replace(/^en-.*/, 'en'));
    } catch {
      // Without storage the reader uses the language of the browser
    }
  });
}

$('fit').hidden = false;
for (const choice of document.getElementsByName('theme')) {
  choice.addEventListener('change', () => (document.documentElement.dataset.theme = choice.value));
}
$('size').addEventListener('input', () => {
  document.documentElement.style.setProperty('--grow', $('size').value / 100);
  $('size-now').textContent = `${$('size').value}%`;
});
