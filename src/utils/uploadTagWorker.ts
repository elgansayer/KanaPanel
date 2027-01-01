import { uploadHints, type UploadHintPanel } from './comicTags';

self.onmessage = ({ data }: MessageEvent<{ title: string; dialogues: UploadHintPanel['dialogues'] }>) => {
  self.postMessage(uploadHints(data.title, [{ dialogues: data.dialogues }]));
};
