import { getApp } from 'firebase/app';
import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import '../firebase';

/**
 * Returns true only when `VITE_ENABLE_FIREBASE_STORAGE=true` is explicitly configured
 * after enabling Firebase Storage in the Firebase Console (and deploying `storage.rules`).
 * Defaults to false so uploads seamlessly use the server's `/data/uploads/` store until activated.
 */
export function isFirebaseStorageEnabled(): boolean {
  const flag = (import.meta.env?.VITE_ENABLE_FIREBASE_STORAGE as string | undefined) || '';
  return flag.trim().toLowerCase() === 'true' || flag.trim() === '1';
}

export function buildStorageUploadPath(
  ownerUid: string,
  seriesSlug: string,
  chapterId: string,
  fileName: string
): string {
  const safeUid = ownerUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const safeSlug = seriesSlug.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 80);
  const safeCh = chapterId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  return `community-uploads/${safeUid}/${safeSlug}/${safeCh}/${safeFile}`;
}

/**
 * Optionally mirrors an uploaded panel image into Firebase Storage for permanent CDN hosting.
 * Fails gracefully (returns null) if Firebase Storage is disabled or not yet provisioned.
 */
export async function tryUploadImageToFirebaseStorage(params: {
  ownerUid: string;
  seriesSlug: string;
  chapterId: string;
  fileName: string;
  blob: Blob;
}): Promise<string | null> {
  if (!isFirebaseStorageEnabled()) return null;
  try {
    const storage = getStorage(getApp());
    const objectPath = buildStorageUploadPath(
      params.ownerUid,
      params.seriesSlug,
      params.chapterId,
      params.fileName
    );
    const storageRef = ref(storage, objectPath);
    await uploadBytes(storageRef, params.blob, {
      contentType: params.blob.type || 'image/webp',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    return await getDownloadURL(storageRef);
  } catch (err) {
    console.warn('[Storage] Falling back to server upload path:', err instanceof Error ? err.message : err);
    return null;
  }
}
