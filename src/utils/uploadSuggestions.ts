const COMIC_FILE_EXTENSION = /\.(?:pdf|png|jpe?g|webp|gif|epub|zip|cbz|mokuro)$/i;

/** Suggest safe, editable metadata from a selected file name without sending it anywhere. */
export function suggestComicMetadata(filename: string): { title: string; author: string } {
  const leafName = filename.replaceAll('\\', '/').split('/').pop() ?? '';
  const stem = leafName
    .replace(COMIC_FILE_EXTENSION, '')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const bracketedCredit = stem.match(/^\[([^\]]{2,60})\]\s+(.+)$/);
  const title = (bracketedCredit?.[2] || stem).trim();

  return { title: title || 'Untitled comic', author: bracketedCredit?.[1].trim() || '' };
}
