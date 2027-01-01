import { assertFirebaseAccount, getFirebaseAuthHeaders } from '../firebase';
import { t } from '../i18n/messages';
import { resolveApiUrl } from './profileStorage';
import type { UploadReceiptKind } from './uploadReceipt';

interface ImportOperation {
  seriesSlug: string;
  operationToken: string;
  kind: UploadReceiptKind;
}

async function recover(operation: ImportOperation, uid: string, signal: AbortSignal): Promise<Response | undefined> {
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const headers = await getFirebaseAuthHeaders(uid, signal);
    assertFirebaseAccount(uid, signal);
    const response = await fetch(resolveApiUrl('/api/upload/result'), {
      method: 'POST',
      signal,
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(operation),
    });
    assertFirebaseAccount(uid, signal);
    if (response.status === 404) return;
    if (response.status !== 202) return response;
    // The original paid conversion remains in flight. Poll its private receipt.
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(t('Upload failed.'));
}

/** Looks up earlier attempts before sending the comic again. Recovery itself never runs OCR. */
export async function sendImportUpload(
  operation: ImportOperation,
  uid: string,
  signal: AbortSignal,
  hadAttempt: boolean,
  send: () => Promise<Response>,
  replayOnly?: () => Promise<void>,
): Promise<Response> {
  if (hadAttempt || replayOnly) {
    const saved = await recover(operation, uid, signal);
    if (saved) return saved;
    if (replayOnly) {
      await replayOnly();
      throw new Error(t('No finished upload was found. Review your choices before retrying.'));
    }
  }
  assertFirebaseAccount(uid, signal);
  let response: Response;
  try {
    response = await send();
    assertFirebaseAccount(uid, signal);
  } catch (error) {
    assertFirebaseAccount(uid, signal);
    const saved = await recover(operation, uid, signal).catch(() => undefined);
    if (saved) return saved;
    throw error;
  }
  if (response.status === 202) {
    const saved = await recover(operation, uid, signal);
    if (!saved) throw new Error(t('Upload failed.'));
    return saved;
  }
  if (response.status >= 500) return await recover(operation, uid, signal).catch(() => undefined) ?? response;
  return response;
}
