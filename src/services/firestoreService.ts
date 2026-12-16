import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ChapterData,
  ChapterSummary,
  LanguageIslandItem,
  MangaBookmark,
  ReaderSettings,
  SeriesEntry,
  SeriesProgressRecord,
} from '../types/reader';
import {
  makeBookmarkId,
  makeIslandItemId,
  sanitizeReadChapters,
  sanitizeSettings,
} from '../utils/readerState';

function safeUrl(val: string | undefined, maxLen: number): string {
  const trimmed = (val ?? '').trim().slice(0, maxLen);
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed;
  }
  return '';
}

function safeId(val: string, fallback: string): string {
  const clean = val.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return clean.length >= 1 ? clean : fallback;
}

export async function ensureUserProfile(
  user: User,
  localSettings: ReaderSettings
): Promise<ReaderSettings> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return sanitizeSettings(data.settings);
    }
    const cleanSettings = sanitizeSettings(localSettings);
    await setDoc(ref, {
      uid: user.uid,
      displayName: (user.displayName ?? 'Reader').slice(0, 100),
      photoURL: safeUrl(user.photoURL ?? '', 500),
      settings: cleanSettings,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return cleanSettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserSettingsCloud(
  user: User,
  settings: ReaderSettings
): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    await updateDoc(ref, {
      displayName: (user.displayName ?? 'Reader').slice(0, 100),
      photoURL: safeUrl(user.photoURL ?? '', 500),
      settings: sanitizeSettings(settings),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserIsland(
  uid: string,
  onData: (items: LanguageIslandItem[]) => void
): Unsubscribe {
  const path = `users/${uid}/island`;
  const q = query(
    collection(db, 'users', uid, 'island'),
    where('ownerId', '==', uid),
    limit(250)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: LanguageIslandItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id ?? d.id),
          kind: data.kind === 'sentence' ? 'sentence' : 'word',
          kana: String(data.kana ?? ''),
          originalJp: String(data.originalJp ?? ''),
          romaji: String(data.romaji ?? ''),
          translation: String(data.translation ?? ''),
          seriesTitle: String(data.seriesTitle ?? ''),
          chapterTitle: String(data.chapterTitle ?? ''),
          savedAt: typeof data.savedAt === 'number' ? data.savedAt : Date.now(),
        };
      });
      list.sort((a, b) => b.savedAt - a.savedAt);
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function upsertCloudIslandItem(
  uid: string,
  item: Omit<LanguageIslandItem, 'id' | 'savedAt'> & { id?: string; savedAt?: number }
): Promise<void> {
  const id = item.id && /^[a-zA-Z0-9_-]{1,128}$/.test(item.id)
    ? item.id
    : makeIslandItemId(item.kind, item.kana);
  const path = `users/${uid}/island/${id}`;
  const ref = doc(db, 'users', uid, 'island', id);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        kana: item.kana.slice(0, 500),
        originalJp: item.originalJp.slice(0, 500),
        romaji: item.romaji.slice(0, 800),
        translation: item.translation.slice(0, 800),
        seriesTitle: item.seriesTitle.slice(0, 200),
        chapterTitle: item.chapterTitle.slice(0, 200),
        savedAt: item.savedAt ?? Date.now(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id,
        ownerId: uid,
        kind: item.kind,
        kana: item.kana.slice(0, 500),
        originalJp: item.originalJp.slice(0, 500),
        romaji: item.romaji.slice(0, 800),
        translation: item.translation.slice(0, 800),
        seriesTitle: item.seriesTitle.slice(0, 200),
        chapterTitle: item.chapterTitle.slice(0, 200),
        savedAt: item.savedAt ?? Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudIslandItem(uid: string, id: string): Promise<void> {
  const cleanId = safeId(id, '');
  if (!cleanId) return;
  const path = `users/${uid}/island/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'island', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserProgress(
  uid: string,
  onData: (records: Record<string, SeriesProgressRecord>) => void
): Unsubscribe {
  const path = `users/${uid}/progress`;
  const q = query(
    collection(db, 'users', uid, 'progress'),
    where('ownerId', '==', uid),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, SeriesProgressRecord> = {};
      for (const d of snapshot.docs) {
        const data = d.data();
        const slug = String(data.seriesSlug ?? d.id);
        map[slug] = {
          seriesSlug: slug,
          lastChapterId: String(data.lastChapterId ?? ''),
          scrollY: typeof data.scrollY === 'number' ? data.scrollY : 0,
          readChapters: sanitizeReadChapters(data.readChapters),
        };
      }
      onData(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveSeriesProgressCloud(
  uid: string,
  record: SeriesProgressRecord
): Promise<void> {
  if (!/^[a-z0-9-]{2,80}$/.test(record.seriesSlug)) return;
  const path = `users/${uid}/progress/${record.seriesSlug}`;
  const ref = doc(db, 'users', uid, 'progress', record.seriesSlug);
  const cleanRead = sanitizeReadChapters(record.readChapters);
  const cleanScroll = Math.max(0, Math.min(1000000, Math.round(record.scrollY || 0)));
  const cleanChapterId = (record.lastChapterId || '').slice(0, 128);

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        lastChapterId: cleanChapterId,
        scrollY: cleanScroll,
        readChapters: cleanRead,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        seriesSlug: record.seriesSlug,
        ownerId: uid,
        lastChapterId: cleanChapterId,
        scrollY: cleanScroll,
        readChapters: cleanRead,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserBookmarks(
  uid: string,
  onData: (bookmarks: MangaBookmark[]) => void
): Unsubscribe {
  const path = `users/${uid}/bookmarks`;
  const q = query(
    collection(db, 'users', uid, 'bookmarks'),
    where('ownerId', '==', uid),
    limit(300)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: MangaBookmark[] = snapshot.docs.map((d) => {
        const data = d.data();
        const seriesSlug = String(data.seriesSlug ?? '');
        const chapterId = String(data.chapterId ?? '');
        const panelId = String(data.panelId ?? '');
        return {
          id: String(data.id ?? d.id),
          seriesSlug,
          seriesTitle: String(data.seriesTitle ?? seriesSlug),
          chapterId,
          chapterNumber: typeof data.chapterNumber === 'number' ? data.chapterNumber : 0,
          chapterTitle: String(data.chapterTitle ?? ''),
          panelId,
          panelNumber: typeof data.panelNumber === 'number' ? data.panelNumber : 1,
          pageNumber: typeof data.pageNumber === 'number' ? data.pageNumber : 1,
          snippet: String(data.snippet ?? ''),
          savedAt: typeof data.savedAt === 'number' ? data.savedAt : Date.now(),
        };
      });
      list.sort((a, b) => b.savedAt - a.savedAt);
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function upsertCloudBookmark(
  uid: string,
  bookmark: Omit<MangaBookmark, 'id' | 'savedAt'> & { id?: string; savedAt?: number }
): Promise<void> {
  if (!/^[a-z0-9-]{2,80}$/.test(bookmark.seriesSlug)) return;
  const chapterId = bookmark.chapterId.trim().slice(0, 128);
  const panelId = bookmark.panelId.trim().slice(0, 128);
  if (!chapterId || !panelId) return;

  const id =
    bookmark.id && /^[a-zA-Z0-9_-]{1,128}$/.test(bookmark.id)
      ? bookmark.id
      : makeBookmarkId(bookmark.seriesSlug, chapterId, panelId);
  const path = `users/${uid}/bookmarks/${id}`;
  const ref = doc(db, 'users', uid, 'bookmarks', id);

  const seriesTitle = (bookmark.seriesTitle || bookmark.seriesSlug).trim().slice(0, 200) || bookmark.seriesSlug;
  const chapterNumber = Math.max(0, Math.min(10000, Number(bookmark.chapterNumber) || 0));
  const chapterTitle = (bookmark.chapterTitle || '').trim().slice(0, 200);
  const panelNumber = Math.max(1, Math.min(1000, Math.round(Number(bookmark.panelNumber) || 1)));
  const pageNumber = Math.max(0, Math.min(1000, Math.round(Number(bookmark.pageNumber) || panelNumber)));
  const snippet = (bookmark.snippet || '').trim().slice(0, 300);
  const savedAt = typeof bookmark.savedAt === 'number' && bookmark.savedAt >= 0 ? bookmark.savedAt : Date.now();

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        seriesTitle,
        chapterNumber,
        chapterTitle,
        panelNumber,
        pageNumber,
        snippet,
        savedAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id,
        ownerId: uid,
        seriesSlug: bookmark.seriesSlug,
        seriesTitle,
        chapterId,
        chapterNumber,
        chapterTitle,
        panelId,
        panelNumber,
        pageNumber,
        snippet,
        savedAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudBookmark(uid: string, id: string): Promise<void> {
  const cleanId = safeId(id, '');
  if (!cleanId) return;
  const path = `users/${uid}/bookmarks/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'bookmarks', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeSharedSeriesGallery(
  onData: (series: SeriesEntry[]) => void
): Unsubscribe {
  const path = 'series';
  const q = query(
    collection(db, 'series'),
    where('isPublic', '==', true),
    limit(60)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: SeriesEntry[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          series_slug: String(data.seriesSlug ?? d.id),
          english_title: String(data.englishTitle ?? data.japaneseTitle ?? d.id),
          series_title: String(data.japaneseTitle ?? data.englishTitle ?? d.id),
          series_title_kana: String(data.titleKana ?? data.japaneseTitle ?? d.id),
          cover_image_url: String(data.coverImageUrl ?? ''),
          source_site: String(data.sourceSite ?? 'tonarinoyj.jp'),
          start_url: String(data.startUrl ?? ''),
          last_episode_url: String(data.lastEpisodeUrl ?? ''),
          manifest_url: String(data.manifestUrl ?? ''),
          chapter_count: typeof data.chapterCount === 'number' ? data.chapterCount : 0,
          source_type:
            data.sourceType === 'uploaded' || data.sourceType === 'scraped' || data.sourceType === 'bundled'
              ? data.sourceType
              : 'scraped',
          created_by_uid: String(data.createdByUid ?? ''),
          created_by_name: String(data.createdByName ?? ''),
        };
      });
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function publishSeriesToGallery(
  user: User,
  series: SeriesEntry
): Promise<void> {
  if (!/^[a-z0-9-]{2,80}$/.test(series.series_slug)) {
    throw new Error('Invalid series slug format.');
  }
  const path = `series/${series.series_slug}`;
  const ref = doc(db, 'series', series.series_slug);
  const startUrl = series.start_url.startsWith('https://')
    ? series.start_url.slice(0, 500)
    : 'https://tonarinoyj.jp/';

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const prev = existing.data();
      const nextCount = Math.max(
        typeof prev.chapterCount === 'number' ? prev.chapterCount : 0,
        Math.min(5000, Math.max(0, Math.round(series.chapter_count || 0)))
      );
      if (prev.createdByUid === user.uid) {
        await updateDoc(ref, {
          englishTitle: (series.english_title || series.series_title).slice(0, 160),
          japaneseTitle: (series.series_title || series.english_title).slice(0, 160),
          titleKana: (series.series_title_kana || series.series_title || series.english_title).slice(0, 200),
          coverImageUrl: safeUrl(series.cover_image_url, 1000),
          lastEpisodeUrl: safeUrl(series.last_episode_url, 500),
          manifestUrl: safeUrl(series.manifest_url, 500),
          chapterCount: nextCount,
          sourceType: series.source_type ?? 'scraped',
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(ref, {
          lastEpisodeUrl: safeUrl(series.last_episode_url, 500),
          manifestUrl: safeUrl(series.manifest_url, 500),
          chapterCount: nextCount,
          sourceType: series.source_type ?? 'scraped',
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await setDoc(ref, {
        seriesSlug: series.series_slug,
        englishTitle: (series.english_title || series.series_title).slice(0, 160),
        japaneseTitle: (series.series_title || series.english_title).slice(0, 160),
        titleKana: (series.series_title_kana || series.series_title || series.english_title).slice(0, 200),
        coverImageUrl: safeUrl(series.cover_image_url, 1000),
        sourceSite: (series.source_site || 'tonarinoyj.jp').slice(0, 120),
        startUrl,
        lastEpisodeUrl: safeUrl(series.last_episode_url, 500),
        manifestUrl: safeUrl(series.manifest_url, 500),
        chapterCount: Math.min(5000, Math.max(0, Math.round(series.chapter_count || 0))),
        sourceType: series.source_type ?? 'scraped',
        isPublic: true,
        createdByUid: user.uid,
        createdByName: (user.displayName ?? 'Community Reader').slice(0, 100),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function publishChaptersToGallery(
  user: User,
  seriesSlug: string,
  chapters: Array<ChapterSummary & { fullPanels?: ChapterData['panels'] }>
): Promise<void> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesSlug) || chapters.length === 0) return;

  // Batch writes (max 250 ops per batch, keep each doc well under Firestore's 1MB limit)
  const chunkSize = 200;
  for (let start = 0; start < chapters.length; start += chunkSize) {
    const chunk = chapters.slice(start, start + chunkSize);
    const batch = writeBatch(db);
    for (const ch of chunk) {
      const chId = safeId(ch.chapter_id, `chapter_${ch.chapter_number}`);
      const ref = doc(db, 'series', seriesSlug, 'chapters', chId);
      const baseDoc: Record<string, unknown> = {
        chapterId: chId,
        seriesSlug,
        chapterNumber: Math.max(0, Math.min(10000, Number(ch.chapter_number) || 0)),
        title: (ch.title || `Chapter ${ch.chapter_number}`).slice(0, 200),
        titleKana: (ch.title_kana || ch.title || '').slice(0, 250),
        sourceUri: safeUrl(ch.source_uri, 500),
        dataUrl: safeUrl(ch.data_url, 500),
        panelCount: Math.max(0, Math.min(500, Number(ch.panel_count) || 0)),
        hasSpacedKana: Boolean(ch.has_spaced_kana),
        isPublic: true,
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      // Only embed processed panels inline if compact (< 250KB JSON) and <= 150 panels
      const inlinePanels = ch.fullPanels ?? ch.panels;
      if (Array.isArray(inlinePanels) && inlinePanels.length > 0 && inlinePanels.length <= 150) {
        const approxBytes = JSON.stringify(inlinePanels).length;
        if (approxBytes < 250_000) {
          baseDoc.panels = inlinePanels;
        }
      }
      batch.set(ref, baseDoc);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `series/${seriesSlug}/chapters`);
    }
  }
}

export async function loadSharedSeriesChapters(seriesSlug: string): Promise<ChapterSummary[]> {
  if (!/^[a-z0-9-]{2,80}$/.test(seriesSlug)) return [];
  const path = `series/${seriesSlug}/chapters`;
  try {
    const q = query(
      collection(db, 'series', seriesSlug, 'chapters'),
      where('isPublic', '==', true),
      limit(400)
    );
    const snap = await getDocs(q);
    const list: ChapterSummary[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        chapter_id: String(data.chapterId ?? d.id),
        chapter_number: typeof data.chapterNumber === 'number' ? data.chapterNumber : 0,
        title: String(data.title ?? d.id),
        title_kana: String(data.titleKana ?? data.title ?? d.id),
        panel_count: typeof data.panelCount === 'number' ? data.panelCount : 0,
        data_url: String(data.dataUrl ?? ''),
        source_uri: String(data.sourceUri ?? ''),
        has_spaced_kana: Boolean(data.hasSpacedKana),
        panels: Array.isArray(data.panels) ? (data.panels as ChapterData['panels']) : undefined,
      };
    });
    list.sort((a, b) => a.chapter_number - b.chapter_number);
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
