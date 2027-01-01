import { useEffect, useId, useRef, useState } from 'react';
import { assertFirebaseAccount, auth, getFirebaseAuthHeaders } from '../firebase';
import { t } from '../i18n/messages';
import { searchCatalogue, searchOpenLibrary } from '../utils/catalogue';
import type { ComicIdentificationMetadata } from '../utils/identification';
import { resolveApiUrl } from '../utils/profileStorage';
import { CatalogueCoverOption } from './CatalogueCoverOption';

interface Props {
  details: ComicIdentificationMetadata;
  onApply: (details: ComicIdentificationMetadata, source?: 'catalogue' | 'ai', confidence?: number) => void;
  cover?: string;
  profileUid?: string | null;
  onApplyCover?: (cover: Blob) => void;
}

async function sampleCover(cover: string) {
  if (!/^data:image\/(jpeg|png|webp);base64,/i.test(cover)) throw new Error();
  const image = new Image();
  image.src = cover;
  await image.decode();
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 768 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error();
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.8, 0.55, 0.35]) {
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
    if (data.length <= 256 * 1024) return data;
  }
  throw new Error();
}

function reasonLabel(reason: string) {
  switch (reason) {
    case 'exactTitle': case 'title': return t('Title');
    case 'creator': case 'author': return t('Author');
    case 'series': return t('Series');
    case 'year': case 'publicationYear': return t('Publication year');
    case 'language': return t('Language');
    case 'publisher': return t('Publisher');
    case 'isbn': return t('ISBN');
    case 'alternativeTitle': case 'alias': return t('Alternative title');
    case 'artist': return t('Artist');
    case 'volume': return t('Volume');
    case 'chapter': return t('Chapter');
    case 'identifier': return t('Identifier');
    default: return '';
  }
}

export function IdentificationSearch({ details, onApply, cover, onApplyCover, profileUid }: Props) {
  const mountedUid = useRef(auth.currentUser?.uid ?? null);
  const uid = profileUid === undefined ? mountedUid.current : profileUid;
  const id = useId();
  const initial = details.title || details.series || '';
  const [query, setQuery] = useState(initial);
  const [matches, setMatches] = useState<Awaited<ReturnType<typeof searchCatalogue>>>([]);
  const [suggestion, setSuggestion] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    setQuery(initial);
    setMatches([]);
    setSuggestion('');
    setStatus('');
    setBusy(false);
    return () => request.current?.abort();
  }, [initial, cover, uid]);

  async function search(provider: 'wikidata' | 'openLibrary' | 'ai') {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setMatches([]);
    setSuggestion('');
    setStatus(t('Searching…'));
    const timer = window.setTimeout(() => {
      controller.abort();
      setBusy(false);
      setStatus(t('The search timed out. Try again.'));
    }, 30000);
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    try {
      assertFirebaseAccount(uid, signal);
      if (provider === 'ai' && cover) {
        if (!uid) return setStatus(t('Sign in to identify a cover.'));
        const headers = await getFirebaseAuthHeaders(uid, signal);
        const image = await sampleCover(cover);
        assertFirebaseAccount(uid, signal);
        const response = await fetch(resolveApiUrl('/api/identify-cover'), {
          method: 'POST', signal, headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ image, consent: true }),
        });
        assertFirebaseAccount(uid, signal);
        if (response.status === 429) return setStatus(t('Cover identification limit reached. Try again later.'));
        if (!response.ok) throw new Error();
        const { title } = await response.json();
        assertFirebaseAccount(uid, signal);
        setSuggestion(title);
        setStatus(title ? t('Check the title suggested by Gemini.') : t('No title found.'));
      } else {
        const lookup = provider === 'openLibrary' ? searchOpenLibrary : searchCatalogue;
        const results = await lookup({ ...details, title: query.trim() }, signal);
        if (signal.aborted) return;
        setMatches(results);
        setStatus(results.length ? t('Check the matches before choosing one.') : t('No matches found.'));
      }
    } catch {
      if (!signal.aborted) setStatus(t('Search failed. Try again.'));
    } finally {
      clearTimeout(timer);
      if (!signal.aborted) setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-start">
      <label className="block">
        {t('Title to search for')}
        <input className="block w-full" dir="auto" maxLength={200} value={query} disabled={busy}
          onChange={event => { setQuery(event.target.value); setSuggestion(''); setMatches([]); setStatus(''); }}
          onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
      </label>
      <p id={id}>{t('Wikidata will receive only this title and can see your IP address. Other details are compared on your device.')}</p>
      <button type="button" className="button" aria-describedby={id} disabled={busy || !query.trim()}
        onClick={() => search('wikidata')}>{t('Send title to Wikidata and search')}</button>
      <p id={id + '-open'}>{t('Open Library will receive only this title and can see your IP address. Other details are compared on your device.')}</p>
      <button type="button" className="button" aria-describedby={id + '-open'} disabled={busy || !query.trim()}
        onClick={() => search('openLibrary')}>{t('Send title to Open Library and search')}</button>
      {cover && <>
        <p id={id + '-ai'}>{t('If you sign in, you can send one small cover image through KanaPanel to Google Gemini to read the title. The image may contain personal information. KanaPanel does not save this sample. This uses no credits.')}</p>
        <button type="button" className="button" aria-describedby={id + '-ai'} disabled={busy}
          onClick={() => search('ai')}>{t('Send cover to Gemini')}</button>
      </>}
      <p role="status">{status}</p>
      {suggestion && <div>
        <bdi>{suggestion}</bdi>{' '}
        <button type="button" className="button" onClick={() => {
          setQuery(suggestion);
          onApply({ title: suggestion }, 'ai', 0.45);
        }}>{t('Use this title')}</button>
      </div>}
      {onApplyCover && matches.some(({ coverFilename }) => coverFilename) && <p id={id + '-art'} className="text-sm">
        {t('Wikimedia Commons and its image service receive the catalogue image name and can see your IP address. KanaPanel only offers artwork marked CC0.')}
      </p>}
      {matches.length > 0 && <ol className="space-y-3">
        {matches.map(({ matchReasons, matchConfidence, coverFilename, ...metadata }, index) => (
          <li key={metadata.identifiers?.wikidata ?? index} className="break-words">
            {metadata.identifiers?.openLibrary && !metadata.identifiers.wikidata && <p>{t('Source: Open Library')}</p>}
            <strong dir="auto">{metadata.title}</strong>
            <p dir="auto">{[metadata.author, metadata.publisher, metadata.publicationYear, metadata.language].filter(Boolean).join(' · ')}</p>
            <p dir="auto">{metadata.description}</p>
            <p>{t('Match confidence: {percent}%', { percent: Math.round(matchConfidence * 100) })}</p>
            <p>{t('Matching details: {details}', { details: matchReasons.map(reasonLabel).filter(Boolean).join(', ') || t('No confirmed details') })}</p>
            <button type="button" className="button" onClick={() => onApply(metadata, 'catalogue', matchConfidence)}>
              {t('Use match {number}', { number: index + 1 })}
            </button>
            {coverFilename && onApplyCover && <CatalogueCoverOption filename={coverFilename} onApply={onApplyCover} disclosureId={id + '-art'} />}
          </li>
        ))}
      </ol>}
    </div>
  );
}
