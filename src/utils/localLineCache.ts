import type { CachedWordTranslation } from './cacheKeys';

// Earlier per-line entries could have come from a batch with different context.
const STORAGE_KEY = 'kanapanel_local_line_translations_v2';
const MAX_ENTRIES = 1200;

type LocalLineTranslation = Pick<CachedWordTranslation, 'translation' | 'googleTranslate'>;

const memory = new Map<string, LocalLineTranslation>();
let loaded = false;

function load(): void {
  if (loaded) return;
  loaded = true;
  if (typeof window === 'undefined') return;
  try {
    const entries = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]') as [string, string | LocalLineTranslation][];
    for (const [key, value] of entries.slice(-MAX_ENTRIES)) {
      const translation = typeof value === 'string' ? value : value?.translation;
      if (typeof key === 'string' && typeof translation === 'string' && translation.trim()) {
        memory.set(key, {
          translation: translation.trim(),
          ...(typeof value !== 'string' && value.googleTranslate === true && { googleTranslate: true }),
        });
      }
    }
  } catch {
    // A corrupt or unavailable cache only means a translation may be requested again.
  }
}

export function getLocalLineTranslation(key: string): LocalLineTranslation | undefined {
  load();
  const translation = memory.get(key);
  if (!translation) return undefined;
  memory.delete(key);
  memory.set(key, translation);
  return translation;
}

export function setLocalLineTranslation(key: string, entry: LocalLineTranslation): void {
  setLocalLineTranslations([[key, entry]]);
}

export function setLocalLineTranslations(entries: ReadonlyArray<readonly [string, LocalLineTranslation]>): void {
  load();
  let changed = false;
  for (const [key, entry] of entries) {
    const clean = entry.translation.trim();
    if (!key || !clean) continue;
    memory.delete(key);
    memory.set(key, { translation: clean.slice(0, 1200), ...(entry.googleTranslate && { googleTranslate: true }) });
    changed = true;
  }
  if (!changed) return;
  while (memory.size > MAX_ENTRIES) memory.delete(memory.keys().next().value!);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...memory.entries()]));
  } catch {
    // Keep the session cache if browser storage is full or disabled.
  }
}
