import { collection, deleteDoc, doc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

export type AiReportReason = 'offensive' | 'wrong';

export interface AiReport {
  id: string;
  reason: AiReportReason;
  kana: string;
  original: string;
  translation: string;
  /** Who made the translation, such as `kanapanel` or `phone`. */
  maker: string;
}

/** Each account has this many places, and new reports use them again, so nobody can fill the database. */
const PLACES = 100;

export async function sendAiReport(uid: string, report: Omit<AiReport, 'id'>): Promise<void> {
  const id = `${uid}_${Date.now() % PLACES}`;
  try {
    await setDoc(doc(db, 'aiReports', id), {
      reporterId: uid,
      reason: report.reason,
      kana: report.kana.slice(0, 1000),
      original: report.original.slice(0, 1000),
      translation: report.translation.slice(0, 2000),
      maker: report.maker.slice(0, 40),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `aiReports/${id}`);
  }
}

/** Only administrators may ask for these. */
export async function loadAiReports(): Promise<AiReport[]> {
  const found = await getDocs(query(collection(db, 'aiReports'), limit(50)));
  return found.docs.map((d) => ({ ...(d.data() as Omit<AiReport, 'id'>), id: d.id }));
}

export async function removeAiReport(id: string): Promise<void> {
  await deleteDoc(doc(db, 'aiReports', id));
}

export async function deleteAiReportsOf(uid: string): Promise<void> {
  const own = await getDocs(query(collection(db, 'aiReports'), where('reporterId', '==', uid), limit(PLACES)));
  await Promise.all(own.docs.map((d) => deleteDoc(d.ref)));
}
