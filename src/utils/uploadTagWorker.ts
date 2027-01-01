import type { ChapterData, SeriesEntry } from '../types/reader';
import { inferTags, uploadHints } from './comicTags';
import type { UploadTagRequest, UploadTagResponse } from './uploadTagging';

self.onmessage = (event: MessageEvent<UploadTagRequest>) => {
  const { series, chapters } = event.data;
  const typedSeries = series as SeriesEntry;
  const typedChapters = chapters as ChapterData[];
  const hints = uploadHints(series.english_title, typedChapters.flatMap((chapter) => chapter.panels));
  const inferred = inferTags(typedSeries, typedChapters);
  const response: UploadTagResponse = { hints, inferred };
  self.postMessage(response);
};
