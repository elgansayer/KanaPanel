import type { ChapterData } from '../types/reader';

/** Maps equivalent whole pages without assigning old notes or OCR lines to a different page. */
export function replacementImages(previous: ChapterData, incoming: ChapterData): Map<string, string> | undefined {
  if (previous.chapter_number !== incoming.chapter_number || previous.panels.length !== incoming.panels.length) return;
  const plan = new Map<string, string>();
  const incomingImages = new Set<string>();
  for (const [index, panel] of previous.panels.entries()) {
    const alternate = incoming.panels[index];
    const page = panel.page_number ?? index + 1;
    if (page !== (alternate.page_number ?? index + 1)) return;
    for (const item of [panel, alternate]) {
      if (item.is_panel_cut || item.panel_bbox || (item.panel_index ?? 1) !== 1 ||
          item.uncut_image_url || item.source_page_url || item.page_image_url) return;
    }
    if (plan.has(panel.image_url) || incomingImages.has(alternate.image_url)) return;
    plan.set(panel.image_url, alternate.image_url);
    incomingImages.add(alternate.image_url);
  }
  return plan.size ? plan : undefined;
}

export function withReplacementImages(previous: ChapterData, images: ReadonlyMap<string, string>): ChapterData {
  return {
    ...previous,
    updated_at: Date.now(),
    panels: previous.panels.map((panel) => ({ ...panel, image_url: images.get(panel.image_url) ?? panel.image_url })),
  };
}
