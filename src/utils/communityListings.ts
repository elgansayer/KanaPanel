/**
 * Whether every public listing of these files belongs to someone for whom `isOwner` is true. Anyone
 * can list a comic with the address of another reader's files, so removing a reported listing may
 * only delete files when this says so.
 */
export async function allListingsBelongTo(
  manifestUrl: string,
  isOwner: (uid: string) => boolean,
  options: { projectId: string; databaseId: string; authorization: string }
): Promise<boolean> {
  const emulator = process.env.NODE_ENV !== 'production' && process.env.FIRESTORE_EMULATOR_HOST;
  const host = emulator ? `http://${emulator}` : 'https://firestore.googleapis.com';
  const equals = (field: string, value: string) => ({
    fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } },
  });
  const res = await fetch(
    `${host}/v1/projects/${options.projectId}/databases/${options.databaseId}/documents:runQuery`,
    {
      method: 'POST',
      headers: { Authorization: options.authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          select: { fields: [{ fieldPath: 'ownerId' }] },
          from: [{ collectionId: 'communitySeries' }],
          // The Firestore rules let readers list only public comics, and only when the query says so.
          where: { compositeFilter: { op: 'AND', filters: [equals('visibility', 'public'), equals('manifestUrl', manifestUrl)] } },
        },
      }),
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (!res.ok) throw new Error(`Firestore answered ${res.status}`);
  const rows = (await res.json()) as Array<{ document?: { fields?: { ownerId?: { stringValue?: string } } } }>;
  const owners = rows.flatMap((row) => (row.document ? [row.document.fields?.ownerId?.stringValue ?? ''] : []));
  return owners.length > 0 && owners.every(isOwner);
}
