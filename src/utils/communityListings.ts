/**
 * What the server asks Firestore. It has no key of its own: it asks with the sign-in of the person who
 * made the request, so the Firestore rules decide what the answer may hold.
 */
export interface FirestoreAccess {
  projectId: string;
  databaseId: string;
  authorization: string;
}

function documentsUrl({ projectId, databaseId }: FirestoreAccess): string {
  const emulator = process.env.NODE_ENV !== 'production' && process.env.FIRESTORE_EMULATOR_HOST;
  const host = emulator ? `http://${emulator}` : 'https://firestore.googleapis.com';
  return `${host}/v1/projects/${projectId}/databases/${databaseId}/documents`;
}

/** Whether an administrator has added this address. The rules let everybody ask about their own. */
export async function isListedAdministrator(email: string, access: FirestoreAccess): Promise<boolean> {
  const res = await fetch(`${documentsUrl(access)}/admins/${encodeURIComponent(email.toLowerCase())}`, {
    headers: { Authorization: access.authorization },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.ok) return true;
  if (res.status === 404 || res.status === 403) return false;
  throw new Error(`Firestore answered ${res.status}`);
}

/** A comic that a reader shows to every other reader. */
export interface PublicListing {
  seriesId: string;
  ownerId: string;
  uploaderName: string;
  title: string;
  author: string;
  sourceUrl: string;
  coverUrl: string;
  manifestUrl: string;
}

const LISTING_FIELDS: Record<Exclude<keyof PublicListing, 'seriesId'>, string> = {
  ownerId: 'ownerId',
  uploaderName: 'uploaderName',
  title: 'englishTitle',
  author: 'originalAuthor',
  sourceUrl: 'startUrl',
  coverUrl: 'coverImageUrl',
  manifestUrl: 'manifestUrl',
};

/** The comics that are shared now: all of them, or only those that name these files. */
export async function publicListings(access: FirestoreAccess, manifestUrl?: string): Promise<PublicListing[]> {
  const equals = (field: string, value: string) => ({
    fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } },
  });
  // The Firestore rules let readers list only public comics, and only when the query says so.
  const filters = [equals('visibility', 'public'), ...(manifestUrl === undefined ? [] : [equals('manifestUrl', manifestUrl)])];
  const res = await fetch(`${documentsUrl(access)}:runQuery`, {
    method: 'POST',
    headers: { Authorization: access.authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        select: { fields: Object.values(LISTING_FIELDS).map((fieldPath) => ({ fieldPath })) },
        from: [{ collectionId: 'communitySeries' }],
        where: { compositeFilter: { op: 'AND', filters } },
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Firestore answered ${res.status}`);
  const rows = (await res.json()) as Array<{
    document?: { name?: string; fields?: Record<string, { stringValue?: string } | undefined> };
  }>;
  return rows.flatMap(({ document }) => {
    if (!document) return [];
    const text = (field: string) => document.fields?.[field]?.stringValue ?? '';
    const listing = Object.fromEntries(Object.entries(LISTING_FIELDS).map(([key, field]) => [key, text(field)]));
    return [{ seriesId: document.name?.split('/').pop() ?? '', ...listing } as PublicListing];
  });
}

/**
 * Whether every public listing of these files belongs to someone for whom `isOwner` is true. Anyone
 * can list a comic with the address of another reader's files, so removing a reported listing may
 * only delete files when this says so.
 */
export async function allListingsBelongTo(
  manifestUrl: string,
  isOwner: (uid: string) => boolean,
  access: FirestoreAccess
): Promise<boolean> {
  const listings = await publicListings(access, manifestUrl);
  return listings.length > 0 && listings.every((listing) => isOwner(listing.ownerId));
}
