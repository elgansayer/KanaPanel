import { computeUploadTagging } from './comicTags';
import type { UploadTagRequest } from './uploadTagging';

self.onmessage = (event: MessageEvent<UploadTagRequest>) => {
  self.postMessage(computeUploadTagging(event.data.series, event.data.chapters));
};
