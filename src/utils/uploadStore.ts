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

export interface UploadStore {
  locate(uid: string, seriesSlug: string): UploadLocation;
  dirOf(location: UploadLocation): string;
  urlOf(location: UploadLocation): string;
  ownsLocation(uid: string, location: UploadLocation): boolean;
  /** The series folder shared by every address in the list, or null if they do not all share one. */
  commonLocation(urls: string[]): UploadLocation | null;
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

export function createUploadStore(baseDir: string, secret: Buffer, cutsDir: string): UploadStore {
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

  const foldersOf = (uid: string) => [base, cuts].map((dir) => path.join(dir, userKeyFor(uid)));

  return {
    locate: (uid, seriesSlug) => ({
      userKey: userKeyFor(uid),
      seriesKey: keyFor('series', uid, seriesSlug),
    }),
    dirOf,
    urlOf: ({ userKey, seriesKey }) => `${UPLOADS_URL_PREFIX}${userKey}/${seriesKey}`,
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
    deleteSeries: async (location) => {
      await fs.promises.rm(dirOf(location), { recursive: true, force: true });
    },
    deleteUser: async (uid) => {
      for (const dir of foldersOf(uid)) await fs.promises.rm(dir, { recursive: true, force: true });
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
