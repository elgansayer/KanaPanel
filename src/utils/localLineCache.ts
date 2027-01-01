// Earlier per-line entries could have come from a batch with different context.
const STORAGE_KEY = 'kanapanel_local_line_translations_v2';
const MAX_ENTRIES = 1200;

const memory = new Map<string, string>();
let loaded = false;

function load(): void {
  if (loaded) return;
  loaded = true;
  if (typeof window === 'undefined') return;
  try {
    const entries = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]') as [string, string][];
    for (const [key, translation] of entries.slice(-MAX_ENTRIES)) {
      if (typeof key === 'string' && typeof translation === 'string' && translation.trim()) memory.set(key, translation.trim());
    }
  } catch {
    // A corrupt or unavailable cache only means a translation may be requested again.
  }
}

export function getLocalLineTranslation(key: string): string | undefined {
  load();
  const translation = memory.get(key);
  if (!translation) return undefined;
  memory.delete(key);
  memory.set(key, translation);
  return translation;
}

export function setLocalLineTranslation(key: string, translation: string): void {
  load();
  const clean = translation.trim();
  if (!key || !clean) return;
  memory.delete(key);
  memory.set(key, clean.slice(0, 1200));
  while (memory.size > MAX_ENTRIES) memory.delete(memory.keys().next().value!);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...memory.entries()]));
  } catch {
    // Keep the session cache if browser storage is full or disabled.
  }
}
