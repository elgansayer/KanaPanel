import { homedir } from 'node:os';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { galleryOcrResult, loadGalleryOcrReceipt, planGalleryOcrBatch, submitGalleryOcrBatch } from '../src/utils/galleryOcrPilot';
import { cleanLanguage } from '../src/utils/languages';

const receiptDirectory = path.join(homedir(), '.cache', 'kanapanel', 'gallery-ocr-batches');

function provider() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('Set GEMINI_API_KEY before submitting or retrieving a batch.');
  return new GoogleGenAI({ apiKey, apiVersion: 'v1beta' }).batches;
}

try {
  const [command, first, ...slugs] = process.argv.slice(2);
  if ((command === 'plan' || command === 'submit') && first) {
    const reader = cleanLanguage(first);
    if (!reader) throw new Error('Choose a reader language code, such as en, th or ar.');
    const plan = await planGalleryOcrBatch(slugs, reader);
    const summary = { id: plan.id, model: plan.request.model, bodyBytes: plan.bodyBytes, pages: plan.slugs, reader };
    if (command === 'plan') console.log(JSON.stringify(summary));
    else {
      const batches = provider();
      const receipt = await submitGalleryOcrBatch(plan, receiptDirectory, (request) => batches.create(request));
      console.log(JSON.stringify({ ...summary, remoteName: receipt.remoteName }));
    }
  } else if (command === 'status' && first && !slugs.length) {
    const receipt = await loadGalleryOcrReceipt(receiptDirectory, first);
    if (!receipt.remoteName) {
      throw new Error(`Submission is unconfirmed. Look in the provider project for display name kanapanel-gallery-${first}.`);
    }
    console.log(JSON.stringify(galleryOcrResult(await provider().get({ name: receipt.remoteName }), receipt)));
  } else {
    throw new Error('Usage: npm run ocr:gallery-batch -- plan|submit <reader language> <slug>... OR status <batch ID>');
  }
} catch (err) {
  // An SDK HTTP error can contain the key or request body. Print a fixed summary for these errors.
  const message = err instanceof Error && err.constructor === Error ? err.message : 'Gallery batch failed. Check the provider project before retrying a submission.';
  console.error(message);
  process.exitCode = 1;
}
