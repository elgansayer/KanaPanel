import type { User } from 'firebase/auth';
import { collection, deleteDoc, doc, getDocFromServer, getDocs, limit, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, getFirebaseAuthHeaders } from '../firebase';
import type { AdminComic, AdminLinkComic } from '../utils/adminComics';
import type { AiCostsReport } from '../utils/serverAiCosts';
import { resolveApiUrl } from '../utils/profileStorage';

/** An owner cannot be removed, and only owners convert comics without limits. */
export type AdminRole = 'owner' | 'admin';

export interface Administrator {
  email: string;
  role: AdminRole;
  addedBy: string;
}

const roleOf = (data: Record<string, unknown>): AdminRole => (data.owner === true ? 'owner' : 'admin');

/** The list is kept by email address, so that somebody can be added before they use KanaPanel. */
export const cleanEmail = (typed: string): string => typed.trim().toLowerCase();
export const isEmail = (email: string): boolean => email.length <= 254 && /^[^@\s/]+@[^@\s/]+\.[^@\s/]+$/.test(email);

/** Null for everybody who is not an administrator. */
export async function loadAdminRole(user: User): Promise<AdminRole | null> {
  if (!user.email) return null;
  const found = await getDocFromServer(doc(db, 'admins', cleanEmail(user.email)));
  return found.exists() ? roleOf(found.data()) : null;
}

export async function loadAdministrators(): Promise<Administrator[]> {
  const found = await getDocs(query(collection(db, 'admins'), limit(200)));
  return found.docs
    .map((d) => ({ email: d.id, role: roleOf(d.data()), addedBy: String(d.data().addedBy ?? '') }))
    .sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner') || a.email.localeCompare(b.email));
}

export async function addAdministrator(email: string, by: User): Promise<void> {
  await setDoc(doc(db, 'admins', cleanEmail(email)), { addedBy: cleanEmail(by.email ?? ''), addedAt: serverTimestamp() });
}

export async function removeAdministrator(email: string): Promise<void> {
  await deleteDoc(doc(db, 'admins', email));
}

async function askServer<T>(path: string, method = 'GET', messages?: Record<string, string>): Promise<T> {
  const res = await fetch(resolveApiUrl(path), { method, headers: await getFirebaseAuthHeaders() });
  const answer = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) {
    const message = answer.code && messages && Object.hasOwn(messages, answer.code) ? messages[answer.code] : answer.error;
    throw new Error(message || 'The server did not answer. Please try again.');
  }
  return answer;
}

export interface AdminAccount {
  uid: string;
  email: string | null;
  disabled: boolean;
  createdAt: string | null;
  lastSignInAt: string | null;
}

export interface AdminAccountPage {
  users: AdminAccount[];
  nextPageToken: string | null;
}

const accountErrors = {
  OWNER_REQUIRED: 'Only owners can see reader accounts.',
  INVALID_ACCOUNT_PAGE: 'This account page is unavailable. Reload from the first page.',
  ACCOUNT_DIRECTORY_NOT_CONFIGURED: 'The account directory has not been configured on this server.',
  ACCOUNT_DIRECTORY_UNAVAILABLE: 'The account directory could not be loaded. Please try again.',
};

export const loadAdminAccounts = (pageToken: string | null) =>
  askServer<AdminAccountPage>(`/api/admin/users${pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : ''}`, 'GET', accountErrors);

export const loadAdminAiCosts = () => askServer<AiCostsReport>('/api/admin/ai-costs');
export const loadAdminComics = () => askServer<{ comics: AdminComic[]; linkComics: AdminLinkComic[] }>('/api/admin/comics');
export const loadPictures = async (id: string) => (await askServer<{ pictures: string[] }>(`/api/admin/comics/${id}`)).pictures;
export const deleteUploadedFiles = (id: string) => askServer<{ ok: boolean }>(`/api/admin/comics/${id}`, 'DELETE');
/** The text and pictures of one chapter. These files are open only to signed-in readers. */
export async function loadUploadedChapter(dataUrl: string): Promise<{ panels?: unknown }> {
  // The address comes from an uploaded file, and another website may not get the sign-in of an administrator
  if (!dataUrl.startsWith('/data/')) throw new Error('This chapter is not on our server, so administrators cannot open it here.');
  return askServer(dataUrl);
}
