import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Server-side storage for comics that signed-in users upload.
 *
 * Every series lives in `<base>/<userKey>/<seriesKey>/`. Both keys are HMACs made with a secret that
 * only the server has, so an address cannot be worked out from an account ID or a title. Anyone who is
 * given an address can open it, which is what lets a comic be shared in the community gallery.
 *
 * Panels cut from pages that are not the user's own upload live in `<cuts>/<userKey>/`. Saved comics
 * point at them, so they are never cleaned up. They count towards the user's storage instead.
 *
 * Who uploaded is kept apart in `<uploaders>/<userKey>.json`, for as long as that account has a comic here.
 * Only administrators see it.
 */

const KEY_RE = /^[A-Za-z0-9_-]{32}$/;
export const UPLOADS_URL_PREFIX = '/data/uploads/';
export const CUTS_URL_PREFIX = '/data/cache/panels/';
export const MAX_USER_UPLOAD_BYTES = 500 * 1024 * 1024;
export const MIN_FREE_DISK_BYTES = 2 * 1024 * 1024 * 1024;

export interface UploadLocation {
  userKey: string;
  seriesKey: string;
}

/** One uploaded comic, as an administrator sees it. */
export interface StoredUpload {
  location: UploadLocation;
  /** The email address of the account, or empty for comics from before it was kept. */
  uploader: string;
  /** Null when the upload did not finish. */
  manifest: Record<string, unknown> | null;
  changedAt: number;
}

export interface UploadStore {
  locate(uid: string, seriesSlug: string): UploadLocation;
  dirOf(location: UploadLocation): string;
  urlOf(location: UploadLocation): string;
  ownsLocation(uid: string, location: UploadLocation): boolean;
  /** The series folder shared by every address in the list, or null if they do not all share one. */
  commonLocation(urls: string[]): UploadLocation | null;
  /** Remembers whose comics these are. Call it once the account has a folder here. */
  noteUploader(uid: string, email: string): Promise<void>;
  /** Every uploaded comic, the newest first. */
  list(): Promise<StoredUpload[]>;
  /** The addresses of every picture of one comic. */
  picturesOf(location: UploadLocation): Promise<string[]>;
  deleteSeries(location: UploadLocation): Promise<void>;
  deleteUser(uid: string): Promise<void>;
  /** The user's own folder for one set of cut panels. */
  cutsOf(uid: string, id: string): { dir: string; url: string };
  /** Reason the user cannot store `incomingBytes` more, or null when there is room. */
  refusalFor(uid: string, incomingBytes: number): Promise<string | null>;
}

/** Reads one of the server's secrets, creating it on first use. */
export function loadOrCreateSecret(secretPath: string): Buffer {
  try {
    const existing = Buffer.from(fs.readFileSync(secretPath, 'utf-8').trim(), 'hex');
    if (existing.length !== 32) {
      throw new Error(`The secret in ${secretPath} is damaged. Restore it from a backup.`);
    }
    return existing;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  const secret = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(secretPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(secretPath, secret.toString('hex'), { mode: 0o600, flag: 'wx' });
  return secret;
}

export function parseUploadUrl(rawUrl: unknown): UploadLocation | null {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith(UPLOADS_URL_PREFIX)) return null;
  const [userKey, seriesKey] = rawUrl.slice(UPLOADS_URL_PREFIX.length).split('/');
  return KEY_RE.test(userKey ?? '') && KEY_RE.test(seriesKey ?? '') ? { userKey, seriesKey } : null;
}

async function folderBytes(dir: string): Promise<number> {
  const entries = await fs.promises
    .readdir(dir, { withFileTypes: true, recursive: true })
    .catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return [];
      throw err;
    });
  const sizes = await Promise.all(
    entries
      .filter((e) => e.isFile())
      .map((e) => fs.promises.stat(path.join(e.parentPath, e.name)).then((s) => s.size, () => 0))
  );
  return sizes.reduce((sum, n) => sum + n, 0);
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = JSON.parse(await fs.promises.readFile(file, 'utf-8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null; // Missing or damaged
  }
}

export function createUploadStore(baseDir: string, secret: Buffer, cutsDir: string, uploadersDir: string): UploadStore {
  const base = path.resolve(baseDir);
  const cuts = path.resolve(cutsDir);
  const keyFor = (...parts: string[]) =>
    crypto.createHmac('sha256', secret).update(JSON.stringify(parts)).digest('base64url').slice(0, 32);
  const userKeyFor = (uid: string) => {
    if (!uid) throw new Error('A user ID is required.');
    return keyFor('user', uid);
  };
  const dirOf = ({ userKey, seriesKey }: UploadLocation) => {
    if (!KEY_RE.test(userKey) || !KEY_RE.test(seriesKey)) throw new Error('Invalid upload location.');
    return path.join(base, userKey, seriesKey);
  };

  const uploaderFile = (userKey: string) => path.join(uploadersDir, `${userKey}.json`);
  const urlOf = ({ userKey, seriesKey }: UploadLocation) => `${UPLOADS_URL_PREFIX}${userKey}/${seriesKey}`;
  /** The folders of accounts or comics in a folder. */
  const keysIn = async (dir: string) =>
    (await fs.promises.readdir(dir).catch(() => [])).filter((name) => KEY_RE.test(name));

  const foldersOf = (uid: string) => [base, cuts].map((dir) => path.join(dir, userKeyFor(uid)));

  return {
    locate: (uid, seriesSlug) => ({
      userKey: userKeyFor(uid),
      seriesKey: keyFor('series', uid, seriesSlug),
    }),
    dirOf,
    urlOf,
    ownsLocation: (uid, location) => location.userKey === userKeyFor(uid),
    commonLocation: (urls) => {
      const first = parseUploadUrl(urls[0]);
      if (!first) return null;
      const same = urls.every((url) => {
        const next = parseUploadUrl(url);
        return next?.userKey === first.userKey && next.seriesKey === first.seriesKey;
      });
      return same && fs.existsSync(dirOf(first)) ? first : null;
    },
    noteUploader: async (uid, email) => {
      await fs.promises.mkdir(uploadersDir, { recursive: true, mode: 0o700 });
      await fs.promises.writeFile(uploaderFile(userKeyFor(uid)), JSON.stringify({ email }), { mode: 0o600 });
    },
    list: async () => {
      const found = await Promise.all(
        (await keysIn(base)).map(async (userKey) => {
          const uploader = String((await readJson(uploaderFile(userKey)))?.email ?? '');
          return Promise.all(
            (await keysIn(path.join(base, userKey))).map(async (seriesKey): Promise<StoredUpload> => {
              const location = { userKey, seriesKey };
              const manifest = await readJson(path.join(dirOf(location), 'manifest.json'));
              const madeAt = Date.parse(String(manifest?.generated_at));
              return {
                location,
                uploader,
                manifest,
                changedAt: madeAt || (await fs.promises.stat(dirOf(location)).then((s) => s.mtimeMs, () => 0)),
              };
            })
          );
        })
      );
      return found.flat().sort((a, b) => b.changedAt - a.changedAt);
    },
    picturesOf: async (location) => {
      const dir = dirOf(location);
      const files = await fs.promises.readdir(dir, { recursive: true }).catch(() => []);
      return files
        .filter((file) => /\.(webp|png|jpe?g)$/i.test(file))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
        .map((file) => `${urlOf(location)}/${file.split(path.sep).map(encodeURIComponent).join('/')}`);
    },
    deleteSeries: async (location) => {
      await fs.promises.rm(dirOf(location), { recursive: true, force: true });
      // Works only on an empty folder, so only after the last comic of the account
      const none = await fs.promises.rmdir(path.dirname(dirOf(location))).then(
        () => true,
        (err: NodeJS.ErrnoException) => err.code === 'ENOENT'
      );
      if (none) await fs.promises.rm(uploaderFile(location.userKey), { force: true });
    },
    deleteUser: async (uid) => {
      for (const dir of foldersOf(uid)) await fs.promises.rm(dir, { recursive: true, force: true });
      await fs.promises.rm(uploaderFile(userKeyFor(uid)), { force: true });
    },
    cutsOf: (uid, id) => {
      if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('Invalid cut ID.');
      const key = userKeyFor(uid);
      return { dir: path.join(cuts, key, id), url: `${CUTS_URL_PREFIX}${key}/${id}` };
    },
    refusalFor: async (uid, incomingBytes) => {
      const used = await Promise.all(foldersOf(uid).map(folderBytes));
      if (used[0] + used[1] + incomingBytes > MAX_USER_UPLOAD_BYTES) {
        return 'Your upload storage is full (500 MB). Delete a comic you no longer need, then try again.';
      }
      await fs.promises.mkdir(base, { recursive: true });
      const disk = await fs.promises.statfs(base);
      if (disk.bavail * disk.bsize - incomingBytes < MIN_FREE_DISK_BYTES) {
        return 'The server is low on storage, so uploads are paused. Please try again later.';
      }
      return null;
    },
  };
}
