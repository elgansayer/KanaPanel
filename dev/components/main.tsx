import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/700.css';
import { Plus } from 'lucide-react';
import { I18nProvider } from 'react-aria-components';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { showMenusIn, useMenuLanguage } from '../../src/i18n/menus';
import { t } from '../../src/i18n/messages';
import { Button, EmptyState, IconButton, Select, Status, Switch, Tab, TabList, TextArea, TextField } from '../../src/ui/components';
import type { ThemeId } from '../../src/types/reader';
import { ReadingPreview } from '../../src/components/ReadingPreview';
import { ReadingText } from '../../src/components/ReadingText';
import { withLetters, type Letters } from '../../src/utils/letters';
import samples from '../../src/ui/foundations/display-samples.v1.json';
import { READING_TYPOGRAPHY_DEFAULTS } from '../../src/utils/readerTypography';
import '../../src/index.css';
import './showcase.css';

const previewSettings = {
  ...READING_TYPOGRAPHY_DEFAULTS,
  showOriginalJp: true,
  showRomaji: false,
  letters: 'own',
  wordSpacing: 'original',
  wordBoundaries: 'off',
  wordTypeColours: {},
  kanaReading: 'above',
  pronunciationSize: 19,
} as const;

const themes = {
  'dark-hc': 'Dark High-Contrast',
  'yellow-black': 'Yellow on Black',
  'light-hc': 'Light High-Contrast',
  sepia: 'Sepia',
} satisfies Record<ThemeId, string>;

function Showcase() {
  const language = useMenuLanguage();
  const [theme, setTheme] = useState<ThemeId>('dark-hc');
  const [largeText, setLargeText] = useState(false);
  const [showTranslation, setShowTranslation] = useState(false);
  const [title, setTitle] = useState('');
  const [comicLanguage, setComicLanguage] = useState('en');
  const [displayTab, setDisplayTab] = useState<'reading' | 'writing'>('reading');
  const [bold, setBold] = useState(false);
  const [sampleLetters, setSampleLetters] = useState<Letters>('printed');
  const [sampleKana, setSampleKana] = useState<'above' | 'below'>('above');
  const [message, setMessage] = useState<'ready' | 'saved' | 'added'>('ready');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.fontSize = largeText ? '200%' : '';
  }, [theme, largeText]);

  const add = () => setMessage('added');
  const reset = () => {
    setTitle('');
    setComicLanguage('en');
    setShowTranslation(false);
    setMessage('ready');
  };

  return (
    <I18nProvider locale={language}>
      <main className="showcase">
        <header className="showcase-panel" lang="en" dir="ltr">
          <h1>KanaPanel component showcase</h1>
          <div className="showcase-settings">
            <Select label="Theme" value={theme} onChange={(event) => setTheme(event.target.value as ThemeId)}>
              {Object.entries(themes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </Select>
            <Select label="Menu language" value={language} onChange={(event) => void showMenusIn(event.target.value)}>
              <option value="en">English</option>
              <option value="th" lang="th">ไทย</option>
              <option value="ar" lang="ar">العربية</option>
            </Select>
            <Switch checked={largeText} onChange={setLargeText}>200% text</Switch>
          </div>
        </header>

        <section className="showcase-panel" aria-labelledby="actions-heading">
          <h2 id="actions-heading" lang="en">Actions</h2>
          <div className="showcase-actions">
            <Button variant="primary" onPress={() => setMessage('saved')}>{t('Save')}</Button>
            <Button onPress={reset}>{t('Cancel')}</Button>
            <Button disabled>{t('Done')}</Button>
            <IconButton aria-label={t('Add a comic')} onPress={add}><Plus aria-hidden="true" /></IconButton>
          </div>
          <Status tone={message === 'ready' ? 'neutral' : 'success'}>
            {message === 'ready' ? t('Reader') : message === 'saved' ? t('Saved') : t('Add a comic')}
          </Status>
          <Status tone="error">{t('Try again')}</Status>
        </section>

        <section className="showcase-panel" aria-labelledby="fields-heading">
          <h2 id="fields-heading" lang="en">Fields</h2>
          <TextField label={t('Title')} description={t('Enter a title.')} value={title} onChange={(event) => setTitle(event.target.value)} />
          <Select label={t('Language')} value={comicLanguage} onChange={(event) => setComicLanguage(event.target.value)}>
            <option value="en" lang="en">English</option>
            <option value="th" lang="th">ไทย</option>
            <option value="ar" lang="ar">العربية</option>
          </Select>
          <Switch checked={showTranslation} onChange={setShowTranslation}>{t('Reveal translation')}</Switch>
          <Switch checked={false} onChange={() => {}} disabled>{t('Word translation')}</Switch>
        </section>

        <section className="showcase-panel" aria-labelledby="typography-heading">
          <h2 id="typography-heading" lang="en">Reading text</h2>
          <TabList aria-label="Display examples" className="showcase-actions">
            <Tab className="button" id="reading-tab" selected={displayTab === 'reading'} aria-controls={displayTab === 'reading' ? 'display-panel' : undefined} onPress={() => setDisplayTab('reading')}>Reading</Tab>
            <Tab className="button" id="writing-tab" selected={displayTab === 'writing'} aria-controls={displayTab === 'writing' ? 'display-panel' : undefined} onPress={() => setDisplayTab('writing')}>Writing</Tab>
          </TabList>
          <div role="tabpanel" tabIndex={0} id="display-panel" aria-labelledby={`${displayTab}-tab`} className="space-y-2">
            {displayTab === 'reading' ? (
              <>
                <Switch checked={bold} onChange={setBold}>{t('Bold')}</Switch>
                <Select label="Example script" value={sampleLetters} onChange={(event) => setSampleLetters(event.target.value as Letters)}>
                  <option value="printed">As printed</option>
                  <option value="kana">Kana</option>
                  <option value="latin">Latin letters</option>
                  <option value="zhuyin">Zhuyin</option>
                </Select>
                <Switch checked={sampleKana === 'below'} onChange={(checked) => setSampleKana(checked ? 'below' : 'above')}>{t('Below the line')}</Switch>
                <ReadingText lang="ar" settings={previewSettings} data-testid="leading-latin">KP-42 صَبَاحٌ</ReadingText>
                <ReadingText lang="ar" settings={previewSettings} data-testid="neutral-arabic">١٢</ReadingText>
                {samples.samples.map(({ lang }) => (
                  <div key={lang} data-testid={`display-sample-${lang}`}>
                    <ReadingPreview language={lang} settings={{ ...previewSettings, ...withLetters(sampleLetters), fontWeight: bold ? 700 : 400, kanaReading: sampleKana }} />
                    <ReadingPreview language={lang} settings={{ ...previewSettings, fontWeight: bold ? 700 : 400 }} long />
                  </div>
                ))}
              </>
            ) : (
              <TextArea label="Sample text" rows={3} />
            )}
          </div>
        </section>

        <section className="showcase-panel" aria-labelledby="empty-heading">
          <h2 id="empty-heading" lang="en">Empty state</h2>
          <EmptyState title={t('No comics yet')} action={<Button onPress={add}>{t('Add a comic')}</Button>} />
        </section>
      </main>
    </I18nProvider>
  );
}

createRoot(document.getElementById('root')!).render(<Showcase />);
