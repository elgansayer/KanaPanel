import { uploadHints, type UploadHintPanel } from './comicTags';

type UploadHints = ReturnType<typeof uploadHints>;
const WORKER_TIMEOUT_MS = 3_000;

/** Uses only the text and language codes already available from the import. */
export function backgroundUploadHints(
  title: string,
  chapters: readonly { panels: readonly UploadHintPanel[] }[],
): Promise<UploadHints> {
  return new Promise((resolve) => {
    // Give the reader a chance to open before copying the text for the worker.
    setTimeout(() => {
      let worker: Worker | undefined;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const finish = (hints = uploadHints(title, [])) => {
        clearTimeout(timeout);
        worker?.terminate();
        resolve(hints);
      };
      try {
        if (typeof Worker === 'undefined') return finish();
        const dialogues: UploadHintPanel['dialogues'][number][] = [];
        for (const chapter of chapters) {
          for (const panel of chapter.panels) {
            for (const { original_jp, lang } of panel.dialogues) dialogues.push({ original_jp, lang });
          }
        }
        if (!dialogues.length) return finish();
        worker = new Worker(new URL('./uploadTagWorker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<UploadHints>) => finish(data);
        worker.onerror = () => finish();
        worker.onmessageerror = () => finish();
        timeout = setTimeout(finish, WORKER_TIMEOUT_MS);
        worker.postMessage({ title, dialogues });
      } catch {
        finish();
      }
    }, 0);
  });
}
