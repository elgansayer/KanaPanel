import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Download, Eye, EyeOff, Languages, Loader2, Search, Square, Trash2, Volume2 } from 'lucide-react';
import { count } from '../utils/improve';
import { DictionarySource } from './DictionaryDetails';
import type { ChapterData, DialogueEntry, LanguageIslandItem, ReaderSettings } from '../types/reader';
import { isNativeApp, shareTextFile } from '../native/platform';
import { Sheet } from './Sheet';
import { exportLanguageIslandCsv } from '../utils/japaneseLanguage';
import { stringifyIslandPack, toAnki, toIslandPacks, toStudyIslandPacks } from '../utils/islandPack';
import { comicName } from '../utils/gallery';
import { ENGLISH, JAPANESE, titleLanguage } from '../utils/languages';
import { languageLabel } from '../i18n/languageNames';
import { islandSourceDialogue, islandStudyLine, lineSyncTokens, type LineWord } from '../utils/comicLine';
import type { SyncTokenInput } from '../utils/speechSync';
import { getCachedChapter } from '../utils/clientCache';
import { getOfflineChapter } from '../utils/offlineStudy';
import { ComicLineText, ComicLineTranslation } from './ComicLine';
import { LanguageFilter } from './LanguageFilter';
import { chapterName, t } from '../i18n/messages';
import { Button, IconButton, Status, Tab, TabList, TextField } from '../ui/components';

interface LanguageIslandViewProps {
  items: LanguageIslandItem[];
  profileId: string;
  headerActions: HTMLElement | null;
  exportUnavailable?: boolean;
  loadExportItems?: (signal: AbortSignal) => Promise<LanguageIslandItem[]>;
  authorizeExport: (signal: AbortSignal) => void;
  settings: ReaderSettings;
  savedItemIds: Set<string>;
  speakingId: string | null;
  speakingWordIndex: number | null;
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
    syncTokens?: SyncTokenInput[];
  }) => void;
  sourceLineForItem: (item: LanguageIslandItem) => DialogueEntry | undefined;
  onInspectItem: (item: LanguageIslandItem, line: DialogueEntry) => void;
  onInspectWord: (word: LineWord, line: DialogueEntry, item: LanguageIslandItem) => void;
  onRemoveItem: (id: string) => void;
  onOpenSource?: (item: LanguageIslandItem) => void;
  onBackToReader: () => void;
}

export type FilterMode = 'all' | 'word' | 'sentence';

function sourceLineKey(item: LanguageIslandItem): string {
  return JSON.stringify([item.sourceSeriesSlug, item.sourceChapterId, item.sourcePanelId, item.sourceBubbleIndex]);
}

export const LanguageIslandView: React.FC<LanguageIslandViewProps> = ({
  items,
  profileId,
  headerActions,
  exportUnavailable = false,
  loadExportItems,
  authorizeExport,
  settings,
  savedItemIds,
  speakingId,
  speakingWordIndex,
  loadingSpeechId,
  serverCounts = null,
  activeFilter,
  onFilterChange,
  loadingItems = false,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onSpeakText,
  sourceLineForItem,
  onInspectItem,
  onInspectWord,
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
  const [exportBusy, setExportBusy] = useState(false);
  const [exportLanguage, setExportLanguage] = useState('');
  const [exportItems, setExportItems] = useState<LanguageIslandItem[] | null>(null);
  const exportLanguages = useMemo(() => {
    const codes = new Set(exportItems?.map((item) => item.lang || JAPANESE));
    if (exportLanguage) codes.add(exportLanguage);
    return [...codes];
  }, [exportItems, exportLanguage]);
  const scopedExportCount = exportItems?.filter((item) => !exportLanguage || (item.lang || JAPANESE) === exportLanguage).length;
  const exportRequest = useRef<AbortController | null>(null);
  const exportLanguageId = useId();
  const exportScopeId = useId();
  useEffect(() => () => exportRequest.current?.abort(), []);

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

  const islandList = useRef<HTMLDivElement>(null);
  const [cachedSourceLines, setCachedSourceLines] = useState(new Map<string, DialogueEntry>());
  useEffect(() => {
    if (!islandList.current || typeof IntersectionObserver === 'undefined') return;
    const itemsById = new Map(filteredItems.map((item) => [item.id, item]));
    const pending = new Map<string, Promise<ChapterData | null>>();
    let active = true;
    const resolveSource = async (item: LanguageIslandItem, slug: string, chapterId: string) => {
      const key = JSON.stringify([slug, chapterId]);
      let lookup = pending.get(key);
      if (!lookup) {
        lookup = getCachedChapter(slug, chapterId, profileId)
          .catch(() => null)
          .then((cached) => cached ?? getOfflineChapter(profileId, slug, chapterId).catch(() => null))
          .finally(() => pending.delete(key));
        pending.set(key, lookup);
      }
      const line = islandSourceDialogue(item, await lookup);
      const sourceKey = sourceLineKey(item);
      if (active && line) setCachedSourceLines((previous) => previous.get(sourceKey) === line
        ? previous
        : new Map(previous).set(sourceKey, line));
    };
    // Only load cached sources near the viewport. The saved text is usable immediately.
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const item = itemsById.get((entry.target as HTMLElement).dataset.islandSourceId ?? '');
        if (item?.sourceSeriesSlug && item.sourceChapterId) void resolveSource(item, item.sourceSeriesSlug, item.sourceChapterId);
      }
    }, { rootMargin: '200px' });
    islandList.current.querySelectorAll('[data-island-source-id]').forEach((card) => observer.observe(card));
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [filteredItems, profileId]);

  const downloadFile = async (fileName: string, type: string, content: string) => {
    if (isNativeApp) {
      try {
        await shareTextFile(fileName, content);
      } catch {
        throw new Error(t('The export could not be shared.'));
      }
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

  const closeExport = () => {
    exportRequest.current?.abort();
    exportRequest.current = null;
    setExportBusy(false);
    setExporting(false);
    setExportItems(null);
  };

  const prepareExport = async () => {
    if (exportRequest.current || exportUnavailable) return;
    const request = new AbortController();
    const { signal } = request;
    exportRequest.current = request;
    setExportBusy(true);
    setExportError(null);
    try {
      authorizeExport(signal);
      const snapshot = loadExportItems ? await loadExportItems(signal) : items;
      authorizeExport(signal);
      setExportItems(snapshot);
    } catch {
      if (!signal.aborted) setExportError(t('The export could not be made.'));
    } finally {
      if (exportRequest.current === request) {
        exportRequest.current = null;
        setExportBusy(false);
      }
    }
  };

  const handleExport = async (format: 'csv' | 'pack' | 'anki' | 'study-pack') => {
    if (exportRequest.current || exportUnavailable || !exportItems) return;
    const request = new AbortController();
    const { signal } = request;
    exportRequest.current = request;
    setExportBusy(true);
    setExportError(null);
    count('feature used', { feature: 'export' });
    try {
      authorizeExport(signal);
      if (exportItems.length === 0) throw new Error(t('Nothing matches.'));

      if (format === 'csv') {
        await downloadFile('kanapanel-language-island.csv', 'text/csv;charset=utf-8', exportLanguageIslandCsv(exportItems));
      } else {
        const rows = exportLanguage ? exportItems.filter((item) => (item.lang || JAPANESE) === exportLanguage) : exportItems;
        if (rows.length === 0) throw new Error(t('Nothing matches.'));
        const exportedAt = new Date().toISOString();
        if (format === 'anki') {
          const packs = toIslandPacks(rows, exportedAt);
          await downloadFile('kanapanel.anki.txt', 'text/plain;charset=utf-8', toAnki(...packs));
        } else {
          const packs = format === 'study-pack' ? toStudyIslandPacks(rows, exportedAt) : toIslandPacks(rows, exportedAt);
          if (isNativeApp && packs.length > 1) {
            throw new Error(t('An island pack has one language. Choose a language first.'));
          }
          const files = packs.map((pack) => {
            const name = pack.language === JAPANESE ? 'kanapanel' : `kanapanel-${pack.language}`;
            const version = pack.version === 2 ? '.v2' : '';
            return { name: `${name}${version}.island-pack.json`, content: stringifyIslandPack(pack) };
          });
          for (const file of files) {
            authorizeExport(signal);
            await downloadFile(file.name, 'application/json', file.content);
          }
        }
      }
      if (!signal.aborted) closeExport();
    } catch (error) {
      if (!signal.aborted) setExportError(error instanceof Error ? error.message : t('The export could not be made.'));
    } finally {
      if (exportRequest.current === request) {
        exportRequest.current = null;
        setExportBusy(false);
      }
    }
  };

  const rowStyle = {
    borderColor: 'var(--reader-border)',
    backgroundColor: 'var(--reader-surface)',
    color: 'var(--reader-text)',
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      {headerActions && (items.length > 0 || counts.all > 0) && createPortal(
        <IconButton
          type="button"
          data-testid="island-export-btn"
          aria-label={t('Export')}
          title={t('Export')}
          aria-haspopup="dialog"
          disabled={exportUnavailable}
          onPress={() => {
            setExportLanguage(language);
            setExporting(true);
            void prepareExport();
          }}
        >
          <Download aria-hidden="true" />
        </IconButton>,
        headerActions,
      )}

      <div className="flex items-center justify-between gap-2 sm:gap-3">
        <h1 className="min-w-0 wrap-anywhere text-2xl sm:text-3xl font-bold ltr:tracking-tight">{t('Language Island')}</h1>
        <Button variant="unstyled"
          type="button"
          onClick={() => {
            if (!quizMode) count('feature used', { feature: 'quiz' });
            setQuizMode((v) => !v);
            setRevealedIds({});
          }}
          aria-pressed={quizMode}
          className={`button shrink-0 max-sm:px-3 ${quizMode ? 'button-main' : ''}`}
        >
          {quizMode ? (
            <EyeOff className="w-5 h-5 shrink-0" aria-hidden="true" />
          ) : (
            <Eye className="w-5 h-5 shrink-0" aria-hidden="true" />
          )}
          {t('Quiz')}
        </Button>
      </div>

      {/* Filter Tabs + Search */}
      <div className="flex flex-wrap gap-3">
        <TabList
          aria-label={t('Filter Language Island items')}
          data-testid="island-kind-filters"
          className="flex flex-wrap gap-2 min-w-0 max-w-full"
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
                className="flex-[1_1_auto] min-w-0 max-w-full min-h-12 px-3 py-2 rounded-xl border text-base font-bold [overflow-wrap:normal] tabular-nums"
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

        <label className="relative flex-[1_1_18ch] min-w-0 block">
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
      </div>

      {languages.length > 1 && (
        <LanguageFilter id="island-language" languages={languages} value={language} onChange={setLanguage} />
      )}

      {exporting && (
        <Sheet bar label={t('Export')} testId="island-export" onClose={closeExport}>
          <dl id={exportScopeId} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
            <dt className="font-bold">{t('Language Island')}</dt>
            <dd>{exportItems ? t('All ({count})', { count: exportItems.length }) : t('All')}</dd>
          </dl>
          {exportItems && (exportLanguages.length > 1 || exportLanguage) && (
            <LanguageFilter id={exportLanguageId} languages={exportLanguages}
              value={exportLanguage} onChange={setExportLanguage} />
          )}
          {exportBusy && <Status as="p" className="text-sm font-semibold">{t('Please wait...')}</Status>}
          {exportError && <Status as="p" tone="error" className="text-sm font-semibold">{exportError}</Status>}
          {exportError && !exportItems && (
            <Button type="button" onPress={() => void prepareExport()}>{t('Try again')}</Button>
          )}
          {(
            [
              ['Anki', t('Cards for the Anki app'), 'anki'],
              ['CSV', t('For Excel or Google Sheets'), 'csv'],
              [t('Island pack'), t('For Shima Sanpo and Renshuu Islands'), 'pack'],
              [`${t('Island pack')} v2`, t('For Shima Sanpo and Renshuu Islands'), 'study-pack'],
            ] as const
          ).map(([name, detail, format]) => (
            <Button variant="unstyled"
              key={name}
              type="button"
              aria-disabled={exportBusy || !exportItems || undefined}
              aria-describedby={exportScopeId}
              data-testid={`island-export-${format}`}
              onPress={() => void handleExport(format)}
              className="w-full min-h-[60px] px-4 py-2 rounded-xl border text-start aria-disabled:opacity-60"
              style={rowStyle}
            >
              <span className="block text-base font-bold">{name}</span>
              <span className="block text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                {detail}
              </span>
              <span className="block text-sm font-semibold">
                {format === 'csv' || !exportLanguage ? t('All languages') : languageLabel(exportLanguage)}
                {format !== 'csv' && exportLanguage && scopedExportCount !== undefined ? ` (${scopedExportCount})` : null}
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
          <div ref={islandList} data-testid="island-list" className="grid gap-4 lg:grid-cols-2 items-start">
            {filteredItems.map((item) => {
              const answerVisible = revealedIds[item.id] ?? (!quizMode && settings.showTranslation);
              const line = islandStudyLine(item, sourceLineForItem(item) ?? cachedSourceLines.get(sourceLineKey(item)));
              const speechKey = `island-${item.id}`;
              const isPlayingHere = speakingId === speechKey;
              const isLoadingHere = loadingSpeechId === speechKey;
              const inspectItem = () => onInspectItem(item, line);
              const lang = item.lang ?? JAPANESE;
              const answerLang = item.translationLang ?? ENGLISH;
              const cardId = `${tabsId}-item-${encodeURIComponent(item.id)}`;
              const promptId = `${cardId}-prompt`;
              const answerId = `${cardId}-answer`;
              return (
                <article
                  key={item.id}
                  data-island-source-id={item.sourcePanelId && item.sourceBubbleIndex !== undefined ? item.id : undefined}
                  className="rounded-2xl border p-5 space-y-3"
                  style={{
                    backgroundColor: 'var(--reader-surface)',
                    borderColor: 'var(--reader-border)',
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div
                      data-testid="island-context"
                      className="text-sm font-bold flex-[1_1_14ch] min-w-0 flex flex-wrap items-baseline gap-x-3 gap-y-1"
                      style={{ color: 'var(--reader-text-muted)' }}
                    >
                      <span>{item.kind === 'word' ? t('Word') : t('Sentence')}</span>
                      {languages.length > 1 && <span>{languageLabel(lang)}</span>}
                      {item.seriesTitle && <bdi lang={titleLanguage(item.seriesTitle, lang)}>{comicName(item.seriesTitle)}</bdi>}
                      {item.chapterTitle && <bdi lang={titleLanguage(item.chapterTitle, lang)}>{chapterName(item.chapterTitle)}</bdi>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 max-w-full">
                      {onOpenSource && item.sourceSeriesSlug && item.sourceChapterId && item.sourcePanelId && (
                        <Button variant="unstyled"
                          type="button"
                          onClick={() => onOpenSource(item)}
                          data-testid={`island-source-btn-${item.id}`}
                          aria-describedby={promptId}
                          className="min-h-[48px] px-3 rounded-xl border text-sm font-semibold hover:opacity-80"
                          style={rowStyle}
                        >
                          {t('Go there')}
                        </Button>
                      )}
                      {item.kind === 'sentence' && (
                        <IconButton variant="unstyled"
                          type="button"
                          onClick={inspectItem}
                          aria-label={t('Translate (saved)')}
                          aria-describedby={promptId}
                          data-testid={`island-inspect-sentence-${item.id}`}
                          className="min-h-[48px] min-w-[48px] rounded-xl border inline-flex items-center justify-center shrink-0"
                          style={rowStyle}
                        >
                          <Languages className="w-5 h-5" aria-hidden="true" />
                        </IconButton>
                      )}
                      <Button variant="unstyled"
                        type="button"
                        onClick={() =>
                          onSpeakText({
                            id: speechKey,
                            kana: item.kana,
                            originalJp: item.originalJp,
                            lang: item.lang,
                            kind: item.kind,
                            syncTokens: lineSyncTokens(line, settings),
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

                  <div id={promptId} className="min-w-0 space-y-1.5">
                    <ComicLineText
                      line={line}
                      settings={settings}
                      savedItemIds={savedItemIds}
                      spokenWordIndex={isPlayingHere ? speakingWordIndex : null}
                      testId={`island-dialogue-${item.id}`}
                      onInspectWord={(word) => item.kind === 'word' ? inspectItem() : onInspectWord(word, line, item)}
                      onInspectSentence={inspectItem}
                      showAids={!quizMode || answerVisible}
                    />
                  </div>

                  {(quizMode || item.translation) && (
                    <Button
                      type="button"
                      aria-controls={answerId}
                      aria-describedby={promptId}
                      aria-expanded={answerVisible}
                      onPress={() => setRevealedIds((previous) => ({ ...previous, [item.id]: !answerVisible }))}
                    >
                      {quizMode
                        ? (answerVisible ? t('Hide answer') : t('Show answer'))
                        : (answerVisible ? t('Hide translation') : t('Reveal translation'))}
                    </Button>
                  )}
                  <div id={answerId} hidden={!answerVisible} className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--reader-border)' }}>
                    {item.translation && (
                      <ComicLineTranslation text={item.translation} lang={answerLang} settings={settings} testId={`island-dialogue-${item.id}`} />
                    )}
                    {item.dictionary && <DictionarySource attribution={item.dictionary} />}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        {!loadingItems && hasMore && onLoadMore && (
          <div className="pt-2 flex justify-center">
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
    </div>
  );
};
