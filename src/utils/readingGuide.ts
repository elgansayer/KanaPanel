export interface GallerySampleDialogue {
  speaker_id?: string;
  original_jp?: string;
  translation_en?: string;
  translations?: Record<string, string>;
  spaced_kana?: string;
  romaji?: string;
}

export interface GallerySamplePanel {
  alt: string;
  image_url: string;
  dialogues: GallerySampleDialogue[];
}

export interface GallerySampleChapter {
  panels: GallerySamplePanel[];
}

export interface ReadingGuide {
  panel: GallerySamplePanel;
  speakerId?: string;
  sourceText: string;
  translation: string;
  translationLanguage: string;
  hasAid: boolean;
  panelCount: number;
  minutes: number;
}

/** The first panel's sample line and editorial cues for a gallery comic's reading guide. */
export function readingGuide(
  chapter: GallerySampleChapter | null | undefined,
  readerLanguage: string
): ReadingGuide | null {
  const panel = chapter?.panels[0];
  if (!panel) return null;
  const dialogue = panel.dialogues.find(
    (candidate) =>
      candidate.original_jp ||
      candidate.translation_en ||
      Object.keys(candidate.translations ?? {}).length > 0
  );
  const sourceText = dialogue?.original_jp ?? '';
  const translatedText = dialogue?.translations?.[readerLanguage];
  const translation = translatedText ?? dialogue?.translation_en ?? '';
  const translationLanguage = translatedText ? readerLanguage : 'en';
  const hasAid = Boolean(dialogue?.spaced_kana || dialogue?.romaji);
  const panelCount = chapter.panels.length;
  return {
    panel,
    speakerId: dialogue?.speaker_id,
    sourceText,
    translation,
    translationLanguage,
    hasAid,
    panelCount,
    minutes: Math.max(1, Math.ceil(panelCount / 3)),
  };
}
