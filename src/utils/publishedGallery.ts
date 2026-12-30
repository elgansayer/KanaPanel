import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import type list from '../gallery.json';

export interface PublishedStory {
  id: string;
  published: number;
  editions: typeof list;
  texts: Record<string, string>;
}

export async function publishedGallery(root: string, language: string): Promise<PublishedStory[]> {
  const dirs = await readdir(root, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const stories: PublishedStory[] = [];
  for (const dir of dirs) {
    if (!dir.isDirectory() || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(dir.name)) continue;
    try {
      const file = path.join(root, dir.name, 'story.json');
      const { editions, published, translations } = JSON.parse(await readFile(file, 'utf8'));
      if (!Array.isArray(editions) || !editions.length || !editions.every((e) =>
        e.slug === `free-${dir.name}-${e.language.toLowerCase()}`)) continue;
      const texts = Object.hasOwn(translations, language) ? translations[language] : {};
      stories.push({ id: dir.name, published, editions, texts });
    } catch {
      // A damaged or withdrawn story must not hide the others.
      console.warn('Could not read gallery story', dir.name);
    }
  }
  return stories.sort((a, b) => b.published - a.published);
}
