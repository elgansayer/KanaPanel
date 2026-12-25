import React, { useMemo, useState } from 'react';
import { BookOpen, Download, Eye, EyeOff, Loader2, Search, Square, Trash2, Volume2 } from 'lucide-react';
import type { LanguageIslandItem, ReaderSettings } from '../types/reader';
import { isNativeApp, shareTextFile } from '../native/platform';
import { exportLanguageIslandCsv } from '../utils/japaneseLanguage';
import { stringifyIslandPack, toAnki, toIslandPack } from '../utils/islandPack';
import { getFontCssFamily, scalePx } from '../utils/readerState';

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
    kind: 'word' | 'sentence';
  }) => void;
  onRemoveItem: (id: string) => void;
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
  onBackToReader,
}) => {
  const [localFilter, setLocalFilter] = useState<FilterMode>('all');
  const filter = activeFilter ?? localFilter;
  const setFilter = (next: FilterMode) => {
    setLocalFilter(next);
    onFilterChange?.(next);
  };
  const [query, setQuery] = useState('');
  const [quizMode, setQuizMode] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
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
      if (!q) return true;
      return (
        item.kana.toLowerCase().includes(q) ||
        item.originalJp.toLowerCase().includes(q) ||
        item.romaji.toLowerCase().includes(q) ||
        item.translation.toLowerCase().includes(q) ||
        item.seriesTitle.toLowerCase().includes(q)
      );
    });
  }, [items, filter, query]);

  const downloadFile = (fileName: string, type: string, content: string) => {
    if (isNativeApp) {
      void shareTextFile(fileName, content).catch(() => setExportError('The export could not be shared.'));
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
    downloadFile('kanapanel-language-island.csv', 'text/csv;charset=utf-8', exportLanguageIslandCsv(items));
  };

  // Island pack and Anki file: the shared format read by Shima Sanpo and the Renshuu Islands website.
  const handleExportPack = (format: 'pack' | 'anki') => {
    if (items.length === 0) return;
    try {
      const pack = toIslandPack(items, new Date().toISOString());
      setExportError(null);
      if (format === 'pack') downloadFile('kanapanel.island-pack.json', 'application/json', stringifyIslandPack(pack));
      else downloadFile('kanapanel.anki.txt', 'text/plain;charset=utf-8', toAnki(pack));
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'The export could not be made.');
    }
  };

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Language Island</h1>
          <p className="text-sm sm:text-base" style={{ color: 'var(--reader-text-muted)' }}>
            Your personal Japanese study island — words and sentences saved directly while reading manga.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setQuizMode((v) => !v);
              setRevealedIds({});
            }}
            aria-pressed={quizMode}
            className="min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: quizMode ? 'var(--reader-accent)' : 'var(--reader-surface)',
              color: quizMode ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
            }}
          >
            {quizMode ? (
              <>
                <EyeOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Quiz Mode On</span>
              </>
            ) : (
              <>
                <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Study Quiz Mode</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={items.length === 0}
            className="min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportPack('anki')}
            disabled={items.length === 0}
            className="min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Export for Anki</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportPack('pack')}
            disabled={items.length === 0}
            className="min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap"
            style={{
              borderColor: 'var(--reader-border)',
              backgroundColor: 'var(--reader-surface)',
              color: 'var(--reader-text)',
            }}
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Export island pack</span>
          </button>
        </div>
      </div>

      {exportError && (
        <p role="alert" className="text-sm font-semibold" style={{ color: 'var(--reader-text)' }}>
          {exportError}
        </p>
      )}

      {/* Filter Tabs + Search */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div
          role="tablist"
          aria-label="Filter Language Island items"
          className="grid grid-cols-3 gap-2 sm:w-auto shrink-0"
        >
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'word', label: `Words (${'word' in counts ? counts.word : counts.words})` },
              { id: 'sentence', label: `Sentences (${'sentence' in counts ? counts.sentence : counts.sentences})` },
            ] as { id: FilterMode; label: string }[]
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className="min-h-[48px] px-4 rounded-xl border text-sm font-bold whitespace-nowrap tabular-nums"
                style={{
                  borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                  backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface)',
                  color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <label className="relative flex-1 block">
          <span className="sr-only">Search Language Island</span>
          <Search
            className="w-5 h-5 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--reader-text-muted)' }}
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search kana, romaji, or translation..."
            className="w-full min-h-[48px] pl-11 pr-4 rounded-xl border text-base"
            style={{
              backgroundColor: 'var(--reader-surface)',
              borderColor: 'var(--reader-border)',
              color: 'var(--reader-text)',
            }}
          />
        </label>
      </div>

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
          <p className="text-base font-semibold">Loading your Language Island...</p>
        </div>
      ) : items.length === 0 && (serverCounts ? serverCounts.all === 0 : true) ? (
        <div
          className="rounded-2xl border p-8 sm:p-10 text-center space-y-4"
          style={{
            backgroundColor: 'var(--reader-surface)',
            borderColor: 'var(--reader-border)',
          }}
        >
          <p className="text-xl font-bold">Your Language Island is empty</p>
          <p className="text-base max-w-md mx-auto" style={{ color: 'var(--reader-text-muted)' }}>
            While reading any manga chapter, tap any Japanese word or tap Translate &amp; Save on a sentence to save it
            here for spaced review.
          </p>
          <button
            type="button"
            onClick={onBackToReader}
            className="min-h-[52px] px-6 rounded-xl font-bold text-base inline-flex items-center gap-2"
            style={{
              backgroundColor: 'var(--reader-accent)',
              color: 'var(--reader-accent-fg)',
            }}
          >
            <BookOpen className="w-5 h-5" aria-hidden="true" />
            <span>Return to Reader</span>
          </button>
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
          No saved items match your current filter or search.
        </div>
      ) : (
        <div data-testid="island-list" className="space-y-4">
          {filteredItems.map((item) => {
            const hideAnswer = quizMode && !revealedIds[item.id];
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
                    className="text-xs font-bold flex flex-wrap items-center gap-2"
                    style={{ color: 'var(--reader-text-muted)' }}
                  >
                    <span>{item.kind === 'word' ? 'Word' : 'Sentence'}</span>
                    {item.seriesTitle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.seriesTitle}</span>
                      </>
                    )}
                    {item.chapterTitle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.chapterTitle}</span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {(() => {
                      const speechKey = `island-${item.id}`;
                      const isPlayingHere = speakingId === speechKey;
                      const isLoadingHere = loadingSpeechId === speechKey;
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            onSpeakText({
                              id: speechKey,
                              kana: item.kana,
                              originalJp: item.originalJp,
                              kind: item.kind,
                            })
                          }
                          aria-label={`Listen to ${item.kana}`}
                          aria-pressed={isPlayingHere}
                          data-testid={`island-listen-btn-${item.id}`}
                          className="min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-90"
                          style={{
                            borderColor:
                              isPlayingHere || isLoadingHere
                                ? 'var(--reader-accent)'
                                : 'var(--reader-border)',
                            backgroundColor:
                              isPlayingHere || isLoadingHere
                                ? 'var(--reader-accent)'
                                : 'var(--reader-bg)',
                            color:
                              isPlayingHere || isLoadingHere
                                ? 'var(--reader-accent-fg)'
                                : 'var(--reader-text)',
                          }}
                        >
                          {isLoadingHere ? (
                            <>
                              <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                              <span>Loading...</span>
                            </>
                          ) : isPlayingHere ? (
                            <>
                              <Square className="w-3.5 h-3.5 shrink-0 fill-current" aria-hidden="true" />
                              <span>Stop</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>Listen</span>
                            </>
                          )}
                        </button>
                      );
                    })()}

                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      aria-label={`Remove ${item.kana} from Language Island`}
                      className="min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center shrink-0 hover:opacity-80"
                      style={{
                        borderColor: 'var(--reader-border)',
                        color: 'var(--reader-text-muted)',
                      }}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <p
                  lang="ja"
                  className="reader-dialogue font-bold leading-relaxed"
                  style={{
                    fontFamily: getFontCssFamily(settings.fontFamily),
                    fontSize: `${scalePx(item.kind === 'word' ? 26 : 21, settings.translationScale, 18, 52)}px`,
                  }}
                >
                  {item.kana}
                </p>

                {item.originalJp && item.originalJp !== item.kana && (
                  <p
                    lang="ja"
                    className="reader-dialogue"
                    style={{
                      color: 'var(--reader-text-muted)',
                      fontFamily: getFontCssFamily(settings.fontFamily),
                      fontSize: `${scalePx(16, settings.translationScale, 13, 34)}px`,
                    }}
                  >
                    {item.originalJp}
                  </p>
                )}

                {hideAnswer ? (
                  <button
                    type="button"
                    onClick={() => toggleReveal(item.id)}
                    className="min-h-[44px] px-4 rounded-xl border text-sm font-bold"
                    style={{
                      borderColor: 'var(--reader-border)',
                      backgroundColor: 'var(--reader-bg)',
                      color: 'var(--reader-text)',
                    }}
                  >
                    Reveal Romaji &amp; Translation
                  </button>
                ) : (
                  <div className="space-y-1.5 pt-2 border-t" style={{ borderColor: 'var(--reader-border)' }}>
                    {item.romaji && (
                      <p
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
                      className="reader-dialogue font-semibold leading-snug"
                      style={{
                        fontSize: `${scalePx(19, settings.translationScale, 15, 42)}px`,
                      }}
                    >
                      {item.translation}
                    </p>
                  </div>
                )}
              </article>
            );
          })}

          {hasMore && onLoadMore && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={onLoadMore}
                data-testid="island-load-more-btn"
                className="min-h-[48px] px-6 rounded-xl border text-sm font-bold inline-flex items-center gap-2 disabled:opacity-55"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-surface)',
                  color: 'var(--reader-text)',
                }}
              >
                {loadingMore && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{loadingMore ? 'Loading more...' : 'Load More Saved Items'}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
