import React, { useEffect, useMemo, useState } from 'react';
import { EyeOff, Trash2 } from 'lucide-react';
import { deleteUploadedFiles, loadAdminComics, loadPictures, loadUploadedChapter } from '../services/administrators';
import { deleteCommunitySeriesAndChapters } from '../services/firestoreService';
import { resolveMediaUrl } from '../native/devicePaths';
import type { PanelData } from '../types/reader';
import type { AdminComic, AdminLinkComic } from '../utils/adminComics';
import { ConfirmButton } from './ConfirmButton';
import { Sheet } from './Sheet';
import { Button, Select, TextField } from '../ui/components';

/** How many comics to show before the button for more. */
const AT_ONCE = 50;

const muted = { color: 'var(--reader-text-muted)' };
const day = (time: number) => (time > 0 ? new Date(time).toLocaleDateString('en-GB', { dateStyle: 'long' }) : 'unknown day');
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const titleOf = (comic: AdminComic) => comic.title || 'Upload that did not finish';
const messageOf = (err: unknown) => (err instanceof Error && err.message) || 'It did not work. Please try again.';
const isShared = (comic: AdminComic) => comic.listings.length > 0;
const isUnfinished = (comic: AdminComic) => comic.id !== '' && comic.chapters.length === 0;

const KINDS = {
  all: { label: 'All comics', has: () => true },
  shared: { label: 'Shared with other readers', has: isShared },
  private: { label: 'Private', has: (comic: AdminComic) => !isShared(comic) },
  unfinished: { label: 'Did not finish', has: isUnfinished },
};

/** Loads what is inside only when it is opened. */
const Opens: React.FC<{ label: string; load: () => Promise<React.ReactNode> }> = ({ label, load }) => {
  const [content, setContent] = useState<React.ReactNode>(null);
  const open = async () => {
    setContent(<p role="status">Loading...</p>);
    try {
      setContent(await load());
    } catch (err) {
      setContent(<p role="alert">{messageOf(err)}</p>);
    }
  };
  return (
    <details onToggle={(e) => e.currentTarget.open && content === null && void open()}>
      <summary className="min-h-[48px] flex items-center text-base font-bold underline underline-offset-4 cursor-pointer">{label}</summary>
      <div className="space-y-4 pb-3">{content}</div>
    </details>
  );
};

const Picture: React.FC<{ url: string; name: string }> = ({ url, name }) =>
  // Only our own files: a picture from another website would tell it who looks
  url.startsWith('/data/') ? (
    <img src={resolveMediaUrl(url)} alt={name} loading="lazy" className="max-w-full rounded-lg" />
  ) : (
    <p className="break-words">Picture from another place: {url || 'no address'}</p>
  );

async function readChapter(dataUrl: string) {
  const { panels } = await loadUploadedChapter(dataUrl);
  return (Array.isArray(panels) ? (panels as PanelData[]) : []).map((panel, i) => (
    <div key={panel.panel_id || i} className="space-y-2">
      <h4 className="text-base font-bold">Panel {i + 1}</h4>
      {(panel.dialogues ?? []).map((line, n) => (
        <p key={n} className="text-base break-words">
          <span lang={line.lang ?? 'ja'}>{line.original_jp || line.spaced_kana}</span>
          {line.translation_en && <span className="block">{line.translation_en}</span>}
        </p>
      ))}
      {!panel.dialogues?.length && <p style={muted}>No words.</p>}
      <Picture url={panel.image_url} name={`Panel ${i + 1}`} />
    </div>
  ));
}

const OneComic: React.FC<{ comic: AdminComic; onClose: () => void; onDone: (message: string, left: AdminComic | null) => void }> = ({
  comic,
  onClose,
  onDone,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const title = titleOf(comic);

  const act = async (work: () => Promise<unknown>, message: string, left: AdminComic | null) => {
    setBusy(true);
    setError('');
    try {
      await work();
      onDone(message, left);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  const stopSharing = async () => {
    for (const { seriesId } of comic.listings) await deleteCommunitySeriesAndChapters(seriesId);
  };

  return (
    <Sheet bar label={title} testId="admin-comic" busy={busy} onClose={onClose}>
      <div lang="en" dir="ltr" className="space-y-4 text-base">
        <Facts comic={comic} />
        {/^https?:/.test(comic.sourceUrl) && (
          <p>
            <a href={comic.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline font-bold break-words">
              Original page: {comic.sourceUrl}
            </a>
          </p>
        )}
        {error && <p role="alert" className="font-bold">{error}</p>}
        <div className="flex flex-wrap gap-2.5">
          {isShared(comic) && comic.id && (
            <ConfirmButton
              icon={EyeOff}
              label="Stop sharing"
              question="Hide this comic from other readers? The person who uploaded it keeps it."
              yes="Stop sharing"
              testId="admin-unshare"
              disabled={busy}
              onConfirm={() => void act(stopSharing, `${title} is not shared any more.`, { ...comic, listings: [] })}
            />
          )}
          <ConfirmButton
            icon={Trash2}
            label="Delete comic"
            question="Delete this comic for everybody, also for the person who uploaded it? This cannot be undone."
            yes="Delete comic"
            testId="admin-delete"
            disabled={busy}
            onConfirm={() =>
              void act(
                async () => {
                  await stopSharing();
                  if (comic.id) await deleteUploadedFiles(comic.id);
                },
                `${title} was deleted.`,
                null
              )
            }
          />
        </div>
        {comic.chapters.map((chapter, i) => (
          <Opens key={chapter.dataUrl || i} label={`${chapter.title || `Chapter ${i + 1}`}, ${count(chapter.panels, 'panel')}`} load={() => readChapter(chapter.dataUrl)} />
        ))}
        {comic.id ? (
          <Opens
            label="Every picture file of this upload"
            load={async () => {
              const pictures = await loadPictures(comic.id);
              if (pictures.length === 0) return <p>There are no pictures.</p>;
              return pictures.map((url, i) => <Picture key={url} url={url} name={`Picture ${i + 1} of ${pictures.length}`} />);
            }}
          />
        ) : (
          <p>The files of this comic are not on our server. To read it, open My comics, Shared by other readers.</p>
        )}
      </div>
    </Sheet>
  );
};

const Facts: React.FC<{ comic: AdminComic }> = ({ comic }) => (
  <div className="text-base break-words" style={muted}>
    {comic.author && <p>Author: {comic.author}</p>}
    <p>
      {comic.id
        ? `Uploaded by ${comic.uploader || comic.listings[0]?.uploaderName || 'somebody unknown'}, ${day(comic.uploadedAt)}`
        : `Shared by ${comic.listings[0]?.uploaderName || 'somebody unknown'}`}
    </p>
    <p>
      {isShared(comic) ? 'Shared with other readers' : 'Private'}
      {comic.id && ` · ${isUnfinished(comic) ? 'No finished chapter' : count(comic.chapters.length, 'chapter')}`}
    </p>
  </div>
);

/** Every comic that readers uploaded, on the website or for AI reading in the phone app. */
export const AdminComics: React.FC = () => {
  const [comics, setComics] = useState<AdminComic[] | null>(null);
  const [linkComics, setLinkComics] = useState<AdminLinkComic[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [words, setWords] = useState('');
  const [kind, setKind] = useState<keyof typeof KINDS>('all');
  const [shown, setShown] = useState(AT_ONCE);
  const [open, setOpen] = useState<AdminComic | null>(null);

  const load = async () => {
    setError('');
    try {
      const found = await loadAdminComics();
      setComics(found.comics);
      setLinkComics(found.linkComics);
    } catch (err) {
      setError(messageOf(err));
    }
  };
  useEffect(() => void load(), []);

  const found = useMemo(() => {
    const wanted = words.trim().toLowerCase();
    return (comics ?? []).filter(
      (comic) =>
        KINDS[kind].has(comic) &&
        [titleOf(comic), comic.author, comic.uploader, comic.sourceUrl, ...comic.listings.map((l) => l.uploaderName)]
          .join('\n')
          .toLowerCase()
          .includes(wanted)
    );
  }, [comics, kind, words]);

  const shared = comics?.filter(isShared).length ?? 0;
  const field = 'w-full min-h-[52px] px-4 rounded-xl border-2 text-base';
  const fieldStyle = { backgroundColor: 'var(--reader-surface)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' };

  return (
    <section aria-labelledby="admin-comics-heading" data-testid="admin-comics" className="space-y-3">
      <h2 id="admin-comics-heading" className="text-xl font-bold tabular-nums">
        Uploaded comics{comics && ` (${comics.length})`}
      </h2>
      <p className="text-base" style={muted}>
        From the website, and from the phone app while its AI reads them. Comics that a reader keeps only on their phone never reach the
        server, so they are not here.
      </p>
      {comics && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ['Shared uploads', shared],
            ['Private uploads', comics.length - shared],
            ['Unfinished uploads', comics.filter(isUnfinished).length],
            ['Comics from links', linkComics.length],
          ].map(([label, total]) => (
            <div key={label} className="rounded-xl border p-3" style={{ borderColor: 'var(--reader-text-muted)' }}>
              <dt>{label}</dt>
              <dd className="text-xl font-bold tabular-nums">{total}</dd>
            </div>
          ))}
        </dl>
      )}
      <p role="status" className="text-base font-bold">
        {message || (comics === null && !error ? 'Loading the comics...' : '')}
      </p>
      {error && (
        <div role="alert" className="space-y-2">
          <p className="text-base font-bold">{error}</p>
          <Button type="button" onPress={() => void load()}>Try again</Button>
        </div>
      )}
      {comics && comics.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-base font-bold">
            <span>Search by title, author or uploader</span>
            <TextField type="search" value={words} onChange={(e) => setWords(e.target.value)} className={field} style={fieldStyle} />
          </label>
          <div className="space-y-1 text-base font-bold">
            <label htmlFor="admin-kind">Show</label>
            <Select id="admin-kind" value={kind} onChange={(e) => setKind(e.target.value as keyof typeof KINDS)} className={field} style={fieldStyle}>
              {Object.entries(KINDS).map(([id, { label }]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </Select>
          </div>
        </div>
      )}
      {comics && found.length === 0 && <p className="text-base">{comics.length === 0 ? 'Nobody has uploaded a comic.' : 'No comics found.'}</p>}
      <ul className="space-y-3">
        {found.slice(0, shown).map((comic) => (
          <li
            key={comic.id || comic.listings[0].seriesId}
            data-testid="admin-comic-row"
            className="rounded-2xl border p-4 space-y-2"
            style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
          >
            <h3 className="text-lg font-bold break-words">{titleOf(comic)}</h3>
            <Facts comic={comic} />
            <Button type="button" aria-label={`Look at ${titleOf(comic)}`} onPress={() => setOpen(comic)}>
              Look at it
            </Button>
          </li>
        ))}
      </ul>
      {found.length > shown && (
        <Button type="button" onPress={() => setShown(shown + AT_ONCE)}>Show more comics</Button>
      )}
      {open && (
        <OneComic
          comic={open}
          onClose={() => setOpen(null)}
          onDone={(done, left) => {
            setMessage(done);
            setComics((all) => (all ?? []).flatMap((comic) => (comic !== open ? [comic] : left ? [left] : [])));
            setOpen(null);
          }}
        />
      )}

      <h2 className="pt-4 text-xl font-bold tabular-nums">Comics read from links ({linkComics.length})</h2>
      <p className="text-base" style={muted}>
        Pages that the server fetched from a publisher for a reader. It does not keep which reader.
      </p>
      <ul className="space-y-3 text-base">
        {linkComics.map((comic) => (
          <li key={comic.sourceUrl} className="break-words">
            <a href={comic.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline font-bold">{comic.title}</a>
            <span className="block" style={muted}>{`${count(comic.chapters, 'chapter')}, ${day(comic.readAt)}`}</span>
          </li>
        ))}
      </ul>
    </section>
  );
};
