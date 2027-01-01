import React, { useId, useMemo, useState } from 'react';
import { BookOpen, Download, Eye, EyeOff, Loader2, Search, Square, Trash2, Volume2 } from 'lucide-react';
import { count } from '../utils/improve';
import { DictionarySource } from './DictionaryDetails';
import type { LanguageIslandItem, ReaderSettings } from '../types/reader';
import { isNativeApp, shareTextFile } from '../native/platform';
import { Sheet } from './Sheet';
import { exportLanguageIslandCsv } from '../utils/japaneseLanguage';
import { stringifyIslandPack, toAnki, toIslandPacks } from '../utils/islandPack';
import { comicName } from '../utils/gallery';
import { ENGLISH, inLatinLetters, JAPANESE, readingDirection, titleLanguage } from '../utils/languages';
import { languageLabel } from '../i18n/languageNames';
import { getFontCssFamily, scalePx } from '../utils/readerState';
import { LanguageFilter } from './LanguageFilter';
import { chapterName, t } from '../i18n/messages';
import { Button, IconButton, Tab, TabList, TextField } from '../ui/components';

interface LanguageIslandViewProps {
  items: LanguageIslandItem[];
  settings: ReaderSettings;
  speakingId: string | null;
  loadingSpeechId: string | null;
  serverCounts?: { all: number; word: number; sentence: number } | null;
  activeFilter?: FilterMode;
  onFilterChange?: (mode: FilterMode) => void;
  loadingItems?: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onSpeakText: (params: {
    id: string;
    kana: string;
    originalJp?: string;
    lang?: string;
    kind: 'word' | 'sentence';
  }) => void;
  onRemoveItem: (id: string) => void;
  onOpenSource?: (item: LanguageIslandItem) => void;
  onBackToReader: () => void;
}

export type FilterMode = 'all' | 'word' | 'sentence';

export const LanguageIslandView: React.FC<LanguageIslandViewProps> = ({
  items,
  settings,
  speakingId,
  loadingSpeechId,
  serverCounts = null,
  activeFilter,
  onFilterChange,
  loadingItems = false,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onSpeakText,
  onRemoveItem,
  onOpenSource,
  onBackToReader,
}) => {
  const tabsId = useId();
  const [localFilter, setLocalFilter] = useState<FilterMode>('all');
  const filter = activeFilter ?? localFilter;
  const setFilter = (next: FilterMode) => {
    setLocalFilter(next);
    onFilterChange?.(next);
  };
  const [query, setQuery] = useState('');
  const [language, setLanguage] = useState('');
  const languages = useMemo(() => [...new Set(items.map((item) => item.lang ?? JAPANESE))], [items]);
  const [quizMode, setQuizMode] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const counts = useMemo(() => {
    if (serverCounts) {
      return serverCounts;
    }
    let words = 0;
    let sentences = 0;
    for (const item of items) {
      if (item.kind === 'word') words += 1;
      else sentences += 1;
    }
    return { all: items.length, words, sentences };
  }, [items, serverCounts]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.kind !== filter) return false;
      if (language && (item.lang ?? JAPANESE) !== language) return false;
      if (!q) return true;
      return (
        item.kana.toLowerCase().includes(q) ||
        item.originalJp.toLowerCase().includes(q) ||
        item.romaji.toLowerCase().includes(q) ||
        item.translation.toLowerCase().includes(q) ||
        comicName(item.seriesTitle).toLowerCase().includes(q)
      );
    });
  }, [items, filter, language, query]);

  const downloadFile = (fileName: string, type: string, content: string) => {
    if (isNativeApp) {
      void shareTextFile(fileName, content).catch(() => setExportError(t('The export could not be shared.')));
      return;
    }
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    if (items.length === 0) return;
    count('feature used', { feature: 'export' });
    downloadFile('kanapanel-language-island.csv', 'text/csv;charset=utf-8', exportLanguageIslandCsv(items));
  };

  // Island pack and Anki file: the shared format read by Shima Sanpo and the Renshuu Islands website.
  const handleExportPack = (format: 'pack' | 'anki') => {
    if (items.length === 0) return;
    count('feature used', { feature: 'export' });
    try {
      // A pack has one language. The phone shares one file at a time, so then the chosen language is the one.
      const packs = toIslandPacks(language ? items.filter((item) => (item.lang ?? JAPANESE) === language) : items, new Date().toISOString());
      setExportError(null);
      if (format === 'anki') downloadFile('kanapanel.anki.txt', 'text/plain;charset=utf-8', toAnki(...packs));
      else if (isNativeApp && packs.length > 1) setExportError(t('An island pack has one language. Choose a language first.'));
      else {
        for (const pack of packs) {
          const name = pack.language === JAPANESE ? 'kanapanel' : `kanapanel-${pack.language}`;
          downloadFile(`${name}.island-pack.json`, 'application/json', stringifyIslandPack(pack));
        }
      }
    } catch (error) {
      setExportError(error instanceof Error ? error.message : t('The export could not be made.'));
    }
  };

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const rowStyle = {
    borderColor: 'var(--reader-border)',
    backgroundColor: 'var(--reader-surface)',
    color: 'var(--reader-text)',
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold ltr:tracking-tight">{t('Language Island')}</h1>
        <Button variant="unstyled"
          type="button"
          onClick={() => {
            if (!quizMode) count('feature used', { feature: 'quiz' });
            setQuizMode((v) => !v);
            setRevealedIds({});
          }}
          aria-pressed={quizMode}
          className={`button shrink-0 ${quizMode ? 'button-main' : ''}`}
        >
          {quizMode ? (
            <EyeOff className="w-5 h-5 shrink-0" aria-hidden="true" />
          ) : (
            <Eye className="w-5 h-5 shrink-0" aria-hidden="true" />
          )}
          {t('Quiz')}
        </Button>
      </div>

      {exportError && (
        <p role="alert" className="text-sm font-semibold" style={{ color: 'var(--reader-text)' }}>
          {t(exportError)}
        </p>
      )}

      {/* Filter Tabs + Search */}
      <div className="flex flex-col sm:flex-row gap-3">
        <TabList
          aria-label={t('Filter Language Island items')}
          className="flex flex-wrap gap-2 sm:shrink-0"
        >
          {(
            [
              { id: 'all', label: t('All ({count})', { count: counts.all }) },
              { id: 'word', label: t('Words ({count})', { count: 'word' in counts ? counts.word : counts.words }) },
              { id: 'sentence', label: t('Sentences ({count})', { count: 'sentence' in counts ? counts.sentence : counts.sentences }) },
            ] as { id: FilterMode; label: string }[]
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <Tab
                key={tab.id}
                type="button"
                selected={active}
                id={`${tabsId}-${tab.id}`}
                aria-controls={active ? `${tabsId}-content` : undefined}
                onClick={() => setFilter(tab.id)}
                className="flex-1 min-h-[48px] px-4 rounded-xl border text-base font-bold en:whitespace-nowrap tabular-nums"
                style={{
                  borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                  backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface)',
                  color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                }}
              >
                {tab.label}
              </Tab>
            );
          })}
        </TabList>

        <label className="relative flex-1 block">
          <span className="sr-only">{t('Search Language Island')}</span>
          <Search
            className="w-5 h-5 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--reader-text-muted)' }}
            aria-hidden="true"
          />
          <TextField
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search')}
            className="w-full min-h-[48px] ps-11 pe-4 rounded-xl border text-base"
            style={{
              backgroundColor: 'var(--reader-surface)',
              borderColor: 'var(--reader-text-muted)',
              color: 'var(--reader-text)',
            }}
          />
        </label>
        {items.length > 0 && (
          <Button
            type="button"
            data-testid="island-export-btn"
            aria-haspopup="dialog"
            onPress={() => setExporting(true)}
            className="self-start shrink-0"
          >
            <Download className="w-5 h-5 shrink-0" aria-hidden="true" />
            {t('Export')}
          </Button>
        )}
      </div>

      {languages.length > 1 && (
        <LanguageFilter id="island-language" languages={languages} value={language} onChange={setLanguage} />
      )}

      {exporting && (
        <Sheet bar label={t('Export')} testId="island-export" onClose={() => setExporting(false)}>
          {(
            [
              ['Anki', t('Cards for the Anki app'), () => handleExportPack('anki')],
              ['CSV', t('For Excel or Google Sheets'), handleExportCsv],
              [t('Island pack'), t('For Shima Sanpo and Renshuu Islands'), () => handleExportPack('pack')],
            ] as const
          ).map(([name, detail, run]) => (
            <Button variant="unstyled"
              key={name}
              type="button"
              onClick={() => {
                run();
                setExporting(false);
              }}
              className="w-full min-h-[60px] px-4 py-2 rounded-xl border text-start"
              style={rowStyle}
            >
              <span className="block text-base font-bold">{name}</span>
              <span className="block text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                {detail}
              </span>
            </Button>
          ))}
        </Sheet>
      )}

      <div role="tabpanel" tabIndex={0} id={`${tabsId}-content`} aria-labelledby={`${tabsId}-${filter}`}>
        {/* Empty State or Saved Cards */}
        {loadingItems && items.length === 0 ? (
          <div
            role="status"
            className="rounded-2xl border p-8 sm:p-10 text-center space-y-2"
            style={{
              backgroundColor: 'var(--reader-surface)',
              borderColor: 'var(--reader-border)',
              color: 'var(--reader-text-muted)',
            }}
          >
            <p className="text-base font-semibold">{t('Loading your Language Island...')}</p>
          </div>
        ) : items.length === 0 && (serverCounts ? serverCounts.all === 0 : true) ? (
          <div
            className="rounded-2xl border p-8 sm:p-10 text-center space-y-4"
            style={{
              backgroundColor: 'var(--reader-surface)',
              borderColor: 'var(--reader-border)',
            }}
          >
            <p className="text-xl font-bold">{t('Your Language Island is empty')}</p>
            <p className="text-base max-w-md mx-auto" style={{ color: 'var(--reader-text-muted)' }}>
              {t('Tap a word or a sentence in a comic, then choose Save.')}
            </p>
            <Button
              type="button"
              onClick={onBackToReader}
              variant="primary"
            >
              <BookOpen className="w-5 h-5" aria-hidden="true" />
              <span>{t('Read')}</span>
            </Button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div
            className="rounded-2xl border p-8 text-center"
            style={{
              backgroundColor: 'var(--reader-surface)',
              borderColor: 'var(--reader-border)',
              color: 'var(--reader-text-muted)',
            }}
          >
            {t('Nothing matches.')}
          </div>
        ) : (
          <div data-testid="island-list" className="grid gap-4 lg:grid-cols-2 items-start">
            {filteredItems.map((item) => {
              const hideAnswer = quizMode && !revealedIds[item.id];
              const lang = item.lang ?? JAPANESE;
              const answerLang = item.translationLang ?? ENGLISH;
              return (
                <article
                  key={item.id}
                  className="rounded-2xl border p-5 space-y-3"
                  style={{
                    backgroundColor: 'var(--reader-surface)',
                    borderColor: 'var(--reader-border)',
                  }}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div
                      className="text-sm font-bold flex flex-wrap items-center gap-2"
                      style={{ color: 'var(--reader-text-muted)' }}
                    >
                      <span>{item.kind === 'word' ? t('Word') : t('Sentence')}</span>
                      {languages.length > 1 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{languageLabel(lang)}</span>
                        </>
                      )}
                      {item.seriesTitle && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{comicName(item.seriesTitle)}</span>
                        </>
                      )}
                      {item.chapterTitle && (
                        <>
                          <span aria-hidden="true">·</span>
                          <bdi lang={titleLanguage(item.chapterTitle, lang)}>{chapterName(item.chapterTitle)}</bdi>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {onOpenSource && item.sourceSeriesSlug && item.sourceChapterId && item.sourcePanelId && (
                        <Button variant="unstyled"
                          type="button"
                          onClick={() => onOpenSource(item)}
                          data-testid={`island-source-btn-${item.id}`}
                          className="min-h-[48px] px-3 rounded-xl border text-sm font-semibold hover:opacity-80"
                          style={rowStyle}
                        >
                          {t('Go there')}
                        </Button>
                      )}
                      {(() => {
                        const speechKey = `island-${item.id}`;
                        const isPlayingHere = speakingId === speechKey;
                        const isLoadingHere = loadingSpeechId === speechKey;
                        return (
                          <Button variant="unstyled"
                            type="button"
                            onClick={() =>
                              onSpeakText({
                                id: speechKey,
                                kana: item.kana,
                                originalJp: item.originalJp,
                                lang: item.lang,
                                kind: item.kind,
                              })
                            }
                            aria-label={isPlayingHere ? t('Stop') : t('Listen')}
                            data-testid={`island-listen-btn-${item.id}`}
                            className="min-h-[48px] min-w-[48px] rounded-xl border inline-flex items-center justify-center shrink-0"
                            style={
                              isPlayingHere || isLoadingHere
                                ? {
                                    borderColor: 'var(--reader-accent)',
                                    backgroundColor: 'var(--reader-accent)',
                                    color: 'var(--reader-accent-fg)',
                                  }
                                : rowStyle
                            }
                          >
                            {isLoadingHere ? (
                              <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                            ) : isPlayingHere ? (
                              <Square className="w-5 h-5 fill-current" aria-hidden="true" />
                            ) : (
                              <Volume2 className="w-5 h-5" aria-hidden="true" />
                            )}
                          </Button>
                        );
                      })()}

                      <IconButton variant="unstyled"
                        type="button"
                        onClick={() => onRemoveItem(item.id)}
                        aria-label={t('Remove {kana}', { kana: item.kana })}
                        className="min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center shrink-0 hover:opacity-80"
                        style={{
                          borderColor: 'var(--reader-border)',
                          color: 'var(--reader-text)',
                        }}
                      >
                        <Trash2 className="w-5 h-5" aria-hidden="true" />
                      </IconButton>
                    </div>
                  </div>

                  <p
                    lang={lang}
                    dir={readingDirection(lang, item.kana)}
                    className="reader-dialogue font-bold leading-relaxed"
                    style={{
                      fontFamily: getFontCssFamily(settings.fontFamily, lang),
                      fontSize: `${scalePx(item.kind === 'word' ? 26 : 21, settings.translationScale, 18, 52)}px`,
                    }}
                  >
                    {item.kana}
                  </p>

                  {item.originalJp && item.originalJp !== item.kana && (
                    <p
                      lang={lang}
                      dir={readingDirection(lang, item.originalJp)}
                      className="reader-dialogue"
                      style={{
                        color: 'var(--reader-text-muted)',
                        fontFamily: getFontCssFamily(settings.fontFamily, lang),
                        fontSize: `${scalePx(16, settings.translationScale, 13, 34)}px`,
                      }}
                    >
                      {item.originalJp}
                    </p>
                  )}

                  {hideAnswer ? (
                    <Button
                      type="button"
                      onPress={() => toggleReveal(item.id)}
                    >
                      {t('Show answer')}
                    </Button>
                  ) : (
                    <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--reader-border)' }}>
                      {item.romaji && (
                        <p
                          lang={inLatinLetters(lang)}
                          dir="ltr"
                          className="reader-dialogue font-semibold"
                          style={{
                            color: 'var(--reader-text-muted)',
                            fontSize: `${scalePx(15, settings.translationScale, 13, 32)}px`,
                          }}
                        >
                          {item.romaji}
                        </p>
                      )}
                      <p
                        lang={answerLang}
                        dir={readingDirection(answerLang, item.translation)}
                        className="reader-dialogue font-semibold leading-snug"
                        style={{
                          fontSize: `${scalePx(19, settings.translationScale, 15, 42)}px`,
                        }}
                      >
                        {item.translation}
                      </p>
                      {item.dictionary && <DictionarySource attribution={item.dictionary} />}
                    </div>
                  )}
                </article>
              );
            })}

            {hasMore && onLoadMore && (
              <div className="pt-2 flex justify-center lg:col-span-2">
                <Button
                  type="button"
                  disabled={loadingMore}
                  onClick={onLoadMore}
                  data-testid="island-load-more-btn"
                >
                  {loadingMore && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>{loadingMore ? t('Loading more...') : t('Show more')}</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
