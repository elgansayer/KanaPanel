import { useEffect, useId, useRef, useState } from 'react';
import { t } from '../i18n/messages';
import { findCatalogueArtwork, type CatalogueArtwork } from '../utils/catalogueCover';

export function CatalogueCoverOption({ filename, onApply }: { filename: string; onApply: (image: Blob) => void }) {
  const id = useId();
  const active = useRef<AbortController | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [artwork, setArtwork] = useState<CatalogueArtwork>();
  const [preview, setPreview] = useState('');

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!artwork) return;
    const objectUrl = URL.createObjectURL(artwork.image);
    setPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [artwork]);

  async function checkArtwork() {
    const controller = new AbortController();
    active.current?.abort();
    active.current = controller;
    setBusy(true);
    setStatus(t('Searching…'));
    try {
      const image = await findCatalogueArtwork(filename, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setArtwork(image);
      setStatus(image ? '' : t('No reusable catalogue artwork was found.'));
    } catch {
      if (!controller.signal.aborted) setStatus(t('Catalogue artwork could not be opened.'));
    } finally {
      if (active.current === controller && !controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="mt-3 space-y-2">
    {!artwork && <>
      <p id={id} className="text-sm">{t('Wikimedia Commons and its image service receive the catalogue image name and can see your IP address. KanaPanel only offers artwork marked CC0.')}</p>
      <button type="button" className="button" aria-describedby={id} disabled={busy} onClick={() => void checkArtwork()}>
        {t('Check for reusable artwork')}
      </button>
    </>}
    {artwork && preview && <div className="space-y-2">
      <img src={preview} alt={t('Catalogue artwork')} className="h-auto max-w-32 object-contain" />
      <div className="flex gap-2 flex-wrap items-center">
        <button type="button" className="button" onClick={() => onApply(artwork.image)}>{t('Use artwork as cover')}</button>
        <a target="_blank" rel="noreferrer noopener" href={artwork.source} className="button">{t('Wikimedia Commons')}</a>
        <a target="_blank" rel="noreferrer noopener" href={artwork.license} className="button">{t('CC0 license')}</a>
      </div>
    </div>}
    <p role="status">{status}</p>
  </div>;
}
