import type { PublicListing } from './communityListings';
import type { StoredUpload } from './uploadStore';

/** What /api/admin/comics answers. The server makes it and the administration screen shows it. */
export interface AdminComic {
  /** `<userKey>/<seriesKey>` of the files, or empty for a shared comic whose files are not on this server. */
  id: string;
  title: string;
  author: string;
  sourceUrl: string;
  coverUrl: string;
  uploadedAt: number;
  uploader: string;
  /** Empty when the upload did not finish. */
  chapters: { title: string; panels: number; dataUrl: string }[];
  /** Where other readers find it. Empty for a comic that only its reader sees. */
  listings: { seriesId: string; uploaderName: string }[];
}

/** Pages that the server fetched for readers who pasted a publisher's link. It does not know which readers. */
export interface AdminLinkComic {
  title: string;
  sourceUrl: string;
  chapters: number;
  readAt: number;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const list = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);

/** Every uploaded comic with the places where it is shared, and the shared comics that have no files here. */
export function buildAdminComics(uploads: StoredUpload[], listings: PublicListing[], urlOf: (upload: StoredUpload) => string): AdminComic[] {
  const shared = (some: PublicListing[]) => some.map(({ seriesId, uploaderName }) => ({ seriesId, uploaderName }));
  const known = new Set<PublicListing>();
  const comics = uploads.map((upload): AdminComic => {
    const manifest = upload.manifest ?? {};
    const here = listings.filter((listing) => listing.manifestUrl.startsWith(`${urlOf(upload)}/`));
    for (const listing of here) known.add(listing);
    return {
      id: `${upload.location.userKey}/${upload.location.seriesKey}`,
      title: text(manifest.english_title) || text(manifest.series_title),
      // Comics that were processed before the upload have their author only where they are shared
      author: text(manifest.original_author) || (here[0]?.author ?? ''),
      sourceUrl: text(manifest.source_url),
      coverUrl: text(manifest.cover_image_url),
      uploadedAt: upload.changedAt,
      uploader: upload.uploader,
      chapters: list(manifest.chapters).map((chapter) => ({
        title: text(chapter.title),
        panels: Number(chapter.panel_count) || 0,
        dataUrl: text(chapter.data_url),
      })),
      listings: shared(here),
    };
  });
  const elsewhere = listings
    .filter((listing) => !known.has(listing))
    .map((listing): AdminComic => ({
      id: '',
      title: listing.title,
      author: listing.author,
      sourceUrl: listing.sourceUrl,
      coverUrl: listing.coverUrl,
      uploadedAt: 0,
      uploader: '',
      chapters: [],
      listings: shared([listing]),
    }));
  return [...elsewhere, ...comics];
}

/** From the manifests of `data/scraped`, the newest first. */
export function buildAdminLinkComics(manifests: Record<string, unknown>[]): AdminLinkComic[] {
  return manifests
    .map((manifest) => ({
      title: text(manifest.english_title) || text(manifest.series_title) || text(manifest.series_slug),
      sourceUrl: text(manifest.source_url),
      chapters: list(manifest.chapters).length,
      readAt: Date.parse(text(manifest.generated_at)) || 0,
    }))
    .sort((a, b) => b.readAt - a.readAt);
}
