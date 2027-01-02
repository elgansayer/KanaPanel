import React, { useState } from 'react';
import {
  BookOpen,
  Heart,
  CheckCircle2,
  ChevronDown,
  Circle,
  Download,
  ExternalLink,
  FileText,
  GalleryVertical,
  Languages,
  Maximize,
  MoreHorizontal,
  MoveHorizontal,
  RefreshCw,
  RectangleHorizontal,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { ReaderSettings } from '../types/reader';
import { titleLanguage } from '../utils/languages';
import { letterChoices, type Letters } from '../utils/letters';
import { Sheet } from './Sheet';
import { chapterName, t } from '../i18n/messages';
import { Button, IconButton, Status } from '../ui/components';

interface ChapterBarProps {
  seriesTitle: string;
  chapterTitle: string;
  onOpenText?: () => void;
  /** Language of the comic. */
  language: string;
  chapterTitleStyle: React.CSSProperties;
  author?: string;
  /** The publisher's page for this chapter, when it was read from a link. */
  original?: { url: string; publisher: string };
  /** The layout shown now: the scrolling pages, one panel at a time, or one uncut page. */
  viewMode: 'stream' | 'panel-lab' | 'whole-page';
  onViewMode: (mode: 'stream' | 'panel-lab' | 'whole-page') => void;
  transcriptOpen: boolean;
  onToggleTranscript?: () => void;
  /** Available while reading the scrolling pages. */
  pageFit?: {
    selected: ReaderSettings['pageFit'];
    choose: (fit: ReaderSettings['pageFit']) => void;
  };
  /** Remember the layout shown now for this comic. */
  onRememberLayout?: () => void;
  /** Go back to the reader's usual layout for this comic. */
  onResetLayout?: () => void;
  chapterRead: boolean;
  onToggleRead?: () => void;
  /** The letters that the comic is shown in. */
  letters: Letters;
  onLetters: (letters: Letters) => void;
  bookmarkCount: number;
  onOpenBookmarks: () => void;
  onOpenChapters: () => void;
  /** Absent when the comic does not come from a publisher's site. */
  onFindChapters?: () => void;
  findingChapters: boolean;
  readWithAi?: { start: () => void; converting: boolean };
  offlineDownload?: {
    chapterSaved: boolean;
    comicSaved: boolean;
    canSaveWholeComic: boolean;
    online: boolean;
    progress: string;
    error: boolean;
    onToggle: (wholeComic: boolean, remove: boolean) => void;
    onCancel: () => void;
  };
}

/**
 * What is open, in one row. It stays this small with very large system text, so that the comic is on
 * the first screen; everything that is not needed on every page is under More.
 */
export const ChapterBar: React.FC<ChapterBarProps> = ({
  seriesTitle,
  chapterTitle,
  onOpenText,
  language,
  chapterTitleStyle,
  author,
  original,
  viewMode,
  onViewMode,
  transcriptOpen,
  onToggleTranscript,
  pageFit,
  onRememberLayout,
  onResetLayout,
  chapterRead,
  onToggleRead,
  letters,
  onLetters,
  bookmarkCount,
  onOpenBookmarks,
  onOpenChapters,
  onFindChapters,
  findingChapters,
  readWithAi,
  offlineDownload,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);

  const accent = {
    borderColor: 'var(--reader-accent)',
    backgroundColor: 'var(--reader-accent)',
    color: 'var(--reader-accent-fg)',
  };
  const plain = { borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' };
  const row = 'w-full min-h-[56px] px-4 py-2 rounded-xl border text-base font-bold flex items-center gap-3 text-start disabled:opacity-50';
  const item = (Icon: LucideIcon, label: string, testId: string, onClick: () => void, on?: boolean, disabled?: boolean) => (
    <Button variant="unstyled"
      type="button"
      data-testid={testId}
      aria-pressed={on}
      disabled={disabled}
      onClick={() => {
        onClick();
        setMoreOpen(false);
      }}
      className={row}
      style={on ? accent : plain}
    >
      <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{label}</span>
    </Button>
  );
  const layouts = [
    { on: viewMode === 'stream', Icon: GalleryVertical, label: t('Scroll'), testId: 'reader-mode-stream', choose: () => onViewMode('stream') },
    { on: viewMode === 'panel-lab', Icon: RectangleHorizontal, label: t('Panel Lab'), testId: 'reader-mode-panel-lab', choose: () => onViewMode('panel-lab') },
  ];
  // On a small screen the one button still swaps the scrolling pages and Panel Lab.
  const other = viewMode === 'panel-lab' ? layouts[0] : layouts[1];
  const offlineStatus = offlineDownload?.comicSaved
    ? t('Comic available offline.')
    : offlineDownload?.chapterSaved ? t('Chapter available offline.') : '';
  const offlineError = offlineDownload?.error
    ? t('Could not save or remove the offline copy. Check your connection and available storage, then try again.')
    : '';

  return (
    <div className="@container flex flex-wrap items-center gap-[var(--ui-space-small)]">
      <Button variant="unstyled"
        type="button"
        data-testid="open-chapters-btn"
        aria-haspopup="dialog"
        onClick={onOpenChapters}
        className="flex-1 min-w-0 min-h-[var(--ui-control-min-size)] flex items-center gap-2 text-start"
      >
        <span
          role="heading"
          aria-level={1}
          lang={titleLanguage(chapterTitle, language)}
          data-testid="chapter-title"
          className="block min-w-0 truncate text-lg sm:text-2xl font-bold leading-tight"
          style={chapterTitleStyle}
        >
          <bdi>{chapterName(chapterTitle)}</bdi>
        </span>
        <ChevronDown className="w-5 h-5 shrink-0" aria-hidden="true" />
        <span className="sr-only">{t('Choose a chapter')}</span>
      </Button>

      <div
        role="group"
        aria-label={t('Layout')}
        className="hidden @min-[36rem]:flex items-center p-1 rounded-xl border shrink-0"
        style={plain}
      >
        {layouts.map(({ on, Icon, label, testId, choose }) => (
          <Button variant="unstyled"
            key={testId}
            type="button"
            data-testid={testId}
            aria-pressed={on}
            onClick={choose}
            className="min-h-[var(--ui-control-min-size)] px-[var(--ui-control-inline-padding)] rounded-lg text-sm font-bold inline-flex items-center gap-2 en:whitespace-nowrap"
            style={on ? accent : undefined}
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            {label}
          </Button>
        ))}
      </div>
      <Button variant="unstyled"
        type="button"
        data-testid="reader-mode-switch"
        aria-label={t('Switch to {label}', { label: other.label })}
        onClick={other.choose}
        className="@min-[36rem]:hidden min-h-[var(--ui-control-min-size)] min-w-[var(--ui-control-min-size)] rounded-xl border flex items-center justify-center shrink-0"
        style={plain}
      >
        <other.Icon className="w-6 h-6" aria-hidden="true" />
      </Button>
      {onOpenText && (
        <IconButton variant="unstyled" type="button" data-testid="reader-quick-text" aria-label={t('Text size')}
          aria-haspopup="dialog" onClick={onOpenText}
          className="rounded-xl border flex items-center justify-center font-bold" style={plain}>
          <span aria-hidden="true" style={{ fontSize: 'var(--ui-control-icon-size)' }}>Aa</span>
        </IconButton>
      )}
      <IconButton variant="unstyled"
        type="button"
        data-testid="chapter-more-btn"
        aria-label={t('More')}
        aria-haspopup="dialog"
        onClick={() => setMoreOpen(true)}
        className="min-h-[52px] min-w-[52px] rounded-xl border flex items-center justify-center shrink-0"
        style={plain}
      >
        <MoreHorizontal className="w-6 h-6" aria-hidden="true" />
      </IconButton>

      {moreOpen && (
        <Sheet
          label={t('About this chapter')}
          closeLabel={t('Close')}
          testId="chapter-more"
          onClose={() => setMoreOpen(false)}
          heading={
            <>
              <h2 className="text-xl font-bold leading-snug break-words">{seriesTitle}</h2>
              {author && (
                <p data-testid="reader-credit" className="text-base">{t('By {author}', { author })}
                </p>
              )}
            </>
          }
        >
          <div className="space-y-2">
            {readWithAi && item(
              RefreshCw,
              readWithAi.converting ? t('Converting...') : t('Read with AI'),
              'convert-chapter-cloud-btn',
              readWithAi.start,
              undefined,
              readWithAi.converting,
            )}
            {offlineDownload && (
              <>
                <Status as="p" className={offlineDownload.progress || offlineStatus ? 'text-sm' : 'sr-only'}>
                  {offlineDownload.progress || offlineStatus}
                </Status>
                {offlineError && <p role="alert" className="text-sm font-bold">{offlineError}</p>}
                {offlineDownload.progress ? item(X, t('Cancel'), 'offline-cancel-download', offlineDownload.onCancel) : (
                  <>
                    {item(
                      offlineDownload.chapterSaved ? Trash2 : Download,
                      offlineDownload.chapterSaved ? t('Remove offline chapter') : t('Save chapter for offline reading'),
                      'offline-save-chapter',
                      () => offlineDownload.onToggle(false, offlineDownload.chapterSaved),
                      undefined,
                      !offlineDownload.chapterSaved && !offlineDownload.online,
                    )}
                    {offlineDownload.canSaveWholeComic && item(
                      offlineDownload.comicSaved ? Trash2 : Download,
                      offlineDownload.comicSaved ? t('Remove offline comic') : t('Save comic for offline reading'),
                      'offline-save-comic',
                      () => offlineDownload.onToggle(true, offlineDownload.comicSaved),
                      undefined,
                      !offlineDownload.comicSaved && !offlineDownload.online,
                    )}
                  </>
                )}
              </>
            )}
            {onToggleTranscript && item(FileText, transcriptOpen ? t('Return to pages') : t('Chapter transcript'), 'reader-transcript-btn', onToggleTranscript)}
            {pageFit && (
              <>
                {item(Maximize, t('Whole picture'), 'page-fit-page', () => pageFit.choose('page'), pageFit.selected === 'page')}
                {item(MoveHorizontal, t('Wide'), 'page-fit-width', () => pageFit.choose('width'), pageFit.selected === 'width')}
                {item(RefreshCw, t('Reset'), 'page-fit-reset', () => pageFit.choose('width'))}
              </>
            )}
            {item(other.Icon, other.label, 'chapter-more-layout', other.choose)}
            {viewMode === 'whole-page' && item(GalleryVertical, t('Scroll'), 'chapter-more-scroll', () => onViewMode('stream'))}
            {item(BookOpen, t('Whole page'), 'chapter-more-whole-page', () => onViewMode('whole-page'), viewMode === 'whole-page')}
            {onRememberLayout && item(RectangleHorizontal, t('Remember this layout for this comic'), 'remember-layout-btn', onRememberLayout)}
            {onResetLayout && item(RefreshCw, t('Use my usual layout'), 'reset-layout-btn', onResetLayout)}
            {letterChoices(language)
              .filter(({ id }) => id !== letters)
              .map(({ id, label }) => (
                <React.Fragment key={id}>{item(Languages, t('Letters: {letters}', { letters: t(label) }), `letters-${id}`, () => onLetters(id))}</React.Fragment>
              ))}
            {onToggleRead &&
              item(chapterRead ? CheckCircle2 : Circle, chapterRead ? t('Already read') : t('Mark as read'), 'toggle-chapter-read-btn', onToggleRead, chapterRead)}
            {bookmarkCount > 0 && item(Heart, t('Favourites ({count})', { count: bookmarkCount }), 'open-bookmarks-drawer-btn', onOpenBookmarks)}
            {onFindChapters && !findingChapters && item(RefreshCw, t('Look for chapters'), 'reader-auto-scrape-btn', onFindChapters)}
            {original && (
              <a href={original.url} target="_blank" rel="noopener noreferrer" className={row} style={plain}>
                <ExternalLink className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0">{t('Read the original on {publisher}', { publisher: original.publisher })}</span>
              </a>
            )}
          </div>
        </Sheet>
      )}
      {offlineDownload && (
        <div className={offlineDownload.progress || offlineError ? 'w-full space-y-2' : 'sr-only'}>
          <Status as="p" className="text-sm">{offlineDownload.progress || offlineStatus}</Status>
          {offlineDownload.progress && (
            <Button type="button" onClick={offlineDownload.onCancel}>{t('Cancel')}</Button>
          )}
          {offlineError && <p role="alert" className="text-sm font-bold">{offlineError}</p>}
        </div>
      )}
    </div>
  );
};
