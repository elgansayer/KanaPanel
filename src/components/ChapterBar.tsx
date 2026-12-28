import React, { useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ChevronDown,
  Circle,
  ExternalLink,
  GalleryVertical,
  Languages,
  MoreHorizontal,
  RefreshCw,
  RectangleHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { JAPANESE, titleLanguage } from '../utils/languages';
import { Sheet } from './Sheet';

interface ChapterBarProps {
  seriesTitle: string;
  chapterTitle: string;
  /** Language of the comic. */
  language: string;
  chapterTitleStyle: React.CSSProperties;
  author?: string;
  /** The publisher's page for this chapter, when it was read from a link. */
  original?: { url: string; publisher: string };
  /** One panel at a time instead of the whole page. */
  panelLab: boolean;
  onPanelLab: (on: boolean) => void;
  chapterRead: boolean;
  onToggleRead?: () => void;
  showsOriginalJp: boolean;
  onToggleOriginalJp: () => void;
  bookmarkCount: number;
  onOpenBookmarks: () => void;
  onOpenChapters: () => void;
  /** Absent when the comic does not come from a publisher's site. */
  onFindChapters?: () => void;
  findingChapters: boolean;
}

/**
 * What is open, in one row. It stays this small with very large system text, so that the comic is on
 * the first screen; everything that is not needed on every page is under More.
 */
export const ChapterBar: React.FC<ChapterBarProps> = ({
  seriesTitle,
  chapterTitle,
  language,
  chapterTitleStyle,
  author,
  original,
  panelLab,
  onPanelLab,
  chapterRead,
  onToggleRead,
  showsOriginalJp,
  onToggleOriginalJp,
  bookmarkCount,
  onOpenBookmarks,
  onOpenChapters,
  onFindChapters,
  findingChapters,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);

  const accent = {
    borderColor: 'var(--reader-accent)',
    backgroundColor: 'var(--reader-accent)',
    color: 'var(--reader-accent-fg)',
  };
  const plain = { borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' };
  const row = 'w-full min-h-[56px] px-4 py-2 rounded-xl border text-base font-bold flex items-center gap-3 text-left disabled:opacity-50';
  const item = (Icon: LucideIcon, label: string, testId: string, onClick: () => void, on?: boolean) => (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={on}
      onClick={() => {
        onClick();
        setMoreOpen(false);
      }}
      className={row}
      style={on ? accent : plain}
    >
      <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{label}</span>
    </button>
  );
  const layouts = [
    { on: !panelLab, Icon: GalleryVertical, label: 'Scroll', testId: 'reader-mode-stream', choose: () => onPanelLab(false) },
    { on: panelLab, Icon: RectangleHorizontal, label: 'Panel Lab', testId: 'reader-mode-panel-lab', choose: () => onPanelLab(true) },
  ];
  const other = panelLab ? layouts[0] : layouts[1];

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        data-testid="open-chapters-btn"
        aria-haspopup="dialog"
        onClick={onOpenChapters}
        className="flex-1 min-w-0 min-h-[52px] flex items-center gap-2 text-left"
      >
        <span className="min-w-0">
          <span className="block text-sm truncate" style={{ color: 'var(--reader-text-muted)' }}>
            {seriesTitle}
            {author && ` · ${author}`}
          </span>
          <span
            role="heading"
            aria-level={1}
            lang={titleLanguage(chapterTitle, language)}
            data-testid="chapter-title"
            className="text-lg sm:text-2xl font-bold leading-tight line-clamp-2 break-words"
            style={chapterTitleStyle}
          >
            {chapterTitle}
          </span>
        </span>
        <ChevronDown className="w-5 h-5 shrink-0" aria-hidden="true" />
        <span className="sr-only">Choose a chapter</span>
      </button>

      <div
        role="group"
        aria-label="Layout"
        className="hidden sm:flex items-center p-1 rounded-xl border shrink-0"
        style={plain}
      >
        {layouts.map(({ on, Icon, label, testId, choose }) => (
          <button
            key={testId}
            type="button"
            data-testid={testId}
            aria-pressed={on}
            onClick={choose}
            className="min-h-[48px] px-3.5 rounded-lg text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap"
            style={on ? accent : undefined}
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      <button
        type="button"
        data-testid="reader-mode-switch"
        aria-label={`Switch to ${other.label}`}
        onClick={other.choose}
        className="sm:hidden min-h-[52px] min-w-[52px] rounded-xl border flex items-center justify-center shrink-0"
        style={plain}
      >
        <other.Icon className="w-6 h-6" aria-hidden="true" />
      </button>
      <button
        type="button"
        data-testid="chapter-more-btn"
        aria-label="More"
        aria-haspopup="dialog"
        onClick={() => setMoreOpen(true)}
        className="min-h-[52px] min-w-[52px] rounded-xl border flex items-center justify-center shrink-0"
        style={plain}
      >
        <MoreHorizontal className="w-6 h-6" aria-hidden="true" />
      </button>

      {moreOpen && (
        <Sheet
          label="About this chapter"
          closeLabel="Close"
          testId="chapter-more"
          onClose={() => setMoreOpen(false)}
          heading={
            <>
              <h2 className="text-xl font-bold leading-snug break-words">{seriesTitle}</h2>
              {author && (
                <p data-testid="reader-credit" className="text-base">
                  By {author}
                </p>
              )}
            </>
          }
        >
          <div className="space-y-2">
            {item(other.Icon, other.label, 'chapter-more-layout', other.choose)}
            {language === JAPANESE &&
              item(
                Languages,
                showsOriginalJp ? 'Show spaced kana' : 'Show original Japanese',
                'toggle-original-jp-btn',
                onToggleOriginalJp
              )}
            {onToggleRead &&
              item(chapterRead ? CheckCircle2 : Circle, chapterRead ? 'Read' : 'Mark as read', 'toggle-chapter-read-btn', onToggleRead, chapterRead)}
            {bookmarkCount > 0 && item(Bookmark, `Bookmarks (${bookmarkCount})`, 'open-bookmarks-drawer-btn', onOpenBookmarks)}
            {onFindChapters && !findingChapters && item(RefreshCw, 'Look for chapters', 'reader-auto-scrape-btn', onFindChapters)}
            {original && (
              <a href={original.url} target="_blank" rel="noopener noreferrer" className={row} style={plain}>
                <ExternalLink className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="min-w-0">Read the original on {original.publisher}</span>
              </a>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
};
