import type { DialogueEntry, NormalizedBox2D, PanelData } from '../types/reader';
import {
  normalizeBox2d,
  resolveBubbleHotspots,
  sortPanelBoxes,
  type ResolvedBubbleHotspot,
} from './panelSplitter';
import { panelBoxToPage } from './readerEdits';

export interface WholePagePanel {
  panel: PanelData;
  /** 0-based position of the panel in reading order. */
  readingIndex: number;
}

export interface WholePageHotspot extends ResolvedBubbleHotspot {
  panelId: string;
  /** 0-based position of the hotspot across the whole page in reading order. */
  readingIndex: number;
}

export interface WholePage {
  pageNumber?: number;
  imageUrl: string;
  panels: WholePagePanel[];
  hotspots: WholePageHotspot[];
}

const knownPageNumber = (panel: PanelData): number | undefined =>
  typeof panel.page_number === 'number' && Number.isFinite(panel.page_number) ? panel.page_number : undefined;

/**
 * Groups a chapter's panels into pages by `page_number`, in first-appearance order.
 * A panel without a finite page number is its own page.
 */
export function groupPanelsIntoPages(panels: PanelData[]): PanelData[][] {
  const groups: PanelData[][] = [];
  const byPage = new Map<number, PanelData[]>();
  for (const panel of panels) {
    const page = knownPageNumber(panel);
    if (page === undefined) {
      groups.push([panel]);
      continue;
    }
    let group = byPage.get(page);
    if (!group) {
      group = [];
      byPage.set(page, group);
      groups.push(group);
    }
    group.push(panel);
  }
  return groups;
}

function sameBox(a: NormalizedBox2D, b: NormalizedBox2D): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function orderPagePanels(panels: PanelData[], direction: 'rtl' | 'ltr'): PanelData[] {
  if (panels.length <= 1 || !panels.every((panel) => panel.panel_bbox)) return panels;
  const ordered = sortPanelBoxes(panels.map((panel) => panel.panel_bbox!), direction);
  const used = panels.map(() => false);
  return ordered.map((box, position) => {
    let index = panels.findIndex((panel, i) => !used[i] && sameBox(panel.panel_bbox!, box));
    if (index < 0) index = panels.findIndex((_, i) => !used[i]);
    if (index < 0) index = position;
    used[index] = true;
    return panels[index];
  });
}

function pageSpaceDialogue(line: DialogueEntry, panel: PanelData, imageUrl: string): DialogueEntry {
  const pageBox = line.page_bbox ? normalizeBox2d(line.page_bbox, 10) : null;
  if (pageBox) return { ...line, bbox: pageBox };
  const lineBox = line.bbox ? normalizeBox2d(line.bbox, 10) : null;
  const panelBox = panel.panel_bbox ? normalizeBox2d(panel.panel_bbox, 10) : null;
  if (lineBox && panelBox) return { ...line, bbox: panelBoxToPage(lineBox, panelBox) };
  return { ...line, bbox: panel.image_url === imageUrl ? lineBox ?? undefined : undefined };
}

/**
 * Index of the page that holds a panel, or 0 when the panel is not in this chapter.
 * A reader who switches layouts stays on the page they were reading.
 */
export function pageIndexOfPanel(panels: PanelData[], panelId: string | undefined, direction: 'rtl' | 'ltr'): number {
  if (!panelId) return 0;
  const index = groupPanelsIntoPages(panels).findIndex((page) => page.some((panel) => panel.panel_id === panelId));
  return index < 0 ? 0 : index;
}

/** The whole page at an index of `groupPanelsIntoPages`, or null when that page has no page image. */
export function wholePageAt(panels: PanelData[], index: number, direction: 'rtl' | 'ltr'): WholePage | null {
  const page = groupPanelsIntoPages(panels)[index];
  return page ? buildWholePage(page, direction) : null;
}

/** The panels of a page in reading order. Empty when the page is not in the chapter. */
export function pagePanelsAt(panels: PanelData[], index: number, direction: 'rtl' | 'ltr'): PanelData[] {
  const page = groupPanelsIntoPages(panels)[index];
  return page ? orderPagePanels(page, direction) : [];
}

/**
 * The panel whose place a whole page view reports: the panel of the chosen bubble, else the page's
 * first panel in reading order. A wordless page still has a place to report when layouts switch.
 */
export function wholePageOwnerPanel(whole: WholePage | null, selectedPanelId?: string): PanelData | undefined {
  if (!whole) return undefined;
  const chosen = selectedPanelId ? whole.panels.find((entry) => entry.panel.panel_id === selectedPanelId) : undefined;
  return (chosen ?? whole.panels[0])?.panel;
}

/** Finds the original image saved by the gallery, converter or a whole-page import. */
export function wholePageImageUrl(panels: PanelData[]): string | undefined {
  for (const field of ['page_image_url', 'source_page_url', 'uncut_image_url'] as const) {
    const original = panels.find((panel) => typeof panel[field] === 'string' && panel[field].trim())?.[field];
    if (original) return original;
  }
  const [panel] = panels;
  if (panels.length !== 1 || panel.is_panel_cut || (panel.panel_index ?? 1) !== 1) return;
  const box = panel.panel_bbox;
  if (!box || sameBox(box, [0, 0, 1000, 1000])) return panel.image_url;
}

/**
 * Builds a whole page view for one page's panels: the page image, the panels in reading order and
 * one page-relative hotspot per dialogue. Returns null when the page has no page image.
 */
export function buildWholePage(panels: PanelData[], direction: 'rtl' | 'ltr'): WholePage | null {
  const imageUrl = wholePageImageUrl(panels);
  if (!imageUrl) return null;

  const pageNumber = panels.map(knownPageNumber).find((page) => page !== undefined);
  const orderedPanels = orderPagePanels(panels, direction);
  const wholePanels: WholePagePanel[] = orderedPanels.map((panel, readingIndex) => ({
    panel,
    readingIndex,
  }));

  const hotspots: WholePageHotspot[] = [];
  for (const { panel } of wholePanels) {
    const dialogues = panel.dialogues.map((line) => pageSpaceDialogue(line, panel, imageUrl));
    for (const spot of resolveBubbleHotspots(dialogues)) {
      hotspots.push({ ...spot, panelId: panel.panel_id, readingIndex: hotspots.length });
    }
  }

  return {
    ...(pageNumber !== undefined ? { pageNumber } : {}),
    imageUrl,
    panels: wholePanels,
    hotspots,
  };
}
