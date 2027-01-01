import type { PanelData } from '../types/reader';

export type ReadingDirection = 'rtl' | 'ltr';

export interface PagePanel {
  panel: PanelData;
  /** 1-based position of the panel in the original list. */
  panelNumber: number;
}

/** One page of a comic: every consecutive panel that shares the page number. */
export interface SpreadPage extends PagePanel {
  /** All panels of the page, in reading order; the first is also `panel`/`panelNumber`. */
  panels: PagePanel[];
}

export interface PageSize {
  width: number;
  height: number;
}

const knownPageNumber = (panel: PanelData): number | undefined =>
  typeof panel.page_number === 'number' && Number.isFinite(panel.page_number) ? panel.page_number : undefined;

/** A page is wide only when its known size is wider than tall. Unknown or broken sizes count as portrait. */
function isWidePage(page: SpreadPage, sizeOf: (panel: PanelData) => PageSize | undefined): boolean {
  for (const { panel } of page.panels) {
    const size = sizeOf(panel);
    if (!size) continue;
    const { width, height } = size;
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) return width > height;
  }
  return false;
}

/**
 * Groups the panels into pages and pairs pages into spread rows in visual left-to-right order.
 *
 * - Consecutive panels with the same `page_number` are one page; a panel without one is its own page.
 * - The first page of the chapter (the cover) and any wide page stay alone.
 * - The remaining pages pair two at a time. For `rtl`, the earlier page is the second entry, on the right.
 */
export function pageSpreads(
  panels: PanelData[],
  direction: ReadingDirection,
  sizeOf: (panel: PanelData) => PageSize | undefined
): SpreadPage[][] {
  const grouped: PagePanel[][] = [];
  let current: PagePanel[] | null = null;
  let currentPage: number | undefined;

  panels.forEach((panel, index) => {
    const entry: PagePanel = { panel, panelNumber: index + 1 };
    const page = knownPageNumber(panel);
    if (page !== undefined && current && currentPage === page) {
      current.push(entry);
    } else {
      current = [entry];
      grouped.push(current);
      currentPage = page;
    }
  });

  const pages: SpreadPage[] = grouped.map((group) => ({ ...group[0], panels: group }));
  const rows: SpreadPage[][] = [];
  for (let i = 0; i < pages.length; ) {
    const page = pages[i];
    const alone = i === 0 || isWidePage(page, sizeOf);
    const next = pages[i + 1];
    if (alone || !next || isWidePage(next, sizeOf)) {
      rows.push([page]);
      i += 1;
      continue;
    }
    rows.push(direction === 'rtl' ? [next, page] : [page, next]);
    i += 2;
  }
  return rows;
}
