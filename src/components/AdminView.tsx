import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { UserMinus } from 'lucide-react';
import {
  addAdministrator,
  cleanEmail,
  isEmail,
  loadAdministrators,
  removeAdministrator,
  type Administrator,
  type AdminRole,
} from '../services/administrators';
import firebaseConfig from '../../firebase-applet-config.json';
import { AdminAccounts } from './AdminAccounts';
import { AdminAiCosts } from './AdminAiCosts';
import { AdminComics } from './AdminComics';
import { AdminQueue, type AdminQueueProps } from './AdminQueue';
import { ConfirmButton } from './ConfirmButton';
import { Button, TextField } from '../ui/components';

const Administrators: React.FC<{ user: User }> = ({ user }) => {
  const [people, setPeople] = useState<Administrator[] | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const own = cleanEmail(user.email ?? '');

  useEffect(() => {
    loadAdministrators().then(setPeople, () => setError('The administrators could not be loaded. Please try again later.'));
  }, []);

  const change = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await work();
      setPeople(await loadAdministrators());
      setMessage(done);
      setTyped('');
    } catch {
      setError('The administrators could not be changed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const email = cleanEmail(typed);
    setMessage('');
    if (!isEmail(email)) return setError('Enter a whole email address, such as name@gmail.com.');
    if (people?.some((person) => person.email === email)) return setError(`${email} is an administrator already.`);
    void change(() => addAdministrator(email, user), `${email} is an administrator now.`);
  };

  return (
    <section aria-labelledby="admin-people-heading" data-testid="admin-people" className="space-y-3">
      <h2 id="admin-people-heading" className="text-xl font-bold tabular-nums">Administrators{people && ` (${people.length})`}</h2>
      <p className="text-base" style={{ color: 'var(--reader-text-muted)' }}>
        They see every uploaded comic and who uploaded it, can delete comics, and can add other administrators. They do not get free AI
        conversions.
      </p>
      <ul className="space-y-3">
        {people?.map(({ email, role, addedBy }) => (
          <li key={email} className="rounded-2xl border p-4 space-y-2" style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}>
            <p className="text-base font-bold break-words">{email}</p>
            <p className="text-base break-words" style={{ color: 'var(--reader-text-muted)' }}>
              {role === 'owner' ? 'Owner. Cannot be removed.' : `Added by ${addedBy}`}
              {email === own && ' This is you.'}
            </p>
            {role !== 'owner' && email !== own && (
              <ConfirmButton
                icon={UserMinus}
                label="Remove"
                name={`Remove ${email}`}
                question={`Take the rights of an administrator from ${email}?`}
                yes="Remove"
                testId="admin-remove"
                disabled={busy}
                onConfirm={() => void change(() => removeAdministrator(email), `${email} is not an administrator any more.`)}
              />
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} noValidate className="space-y-2.5">
        <label className="block space-y-1 text-base font-bold">
          <span>Google address of a new administrator</span>
          <TextField
            type="email"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="w-full min-h-[52px] px-4 rounded-xl border-2 text-base"
            style={{ backgroundColor: 'var(--reader-surface)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }}
          />
        </label>
        <Button type="submit" disabled={busy || !people} variant="primary">Make administrator</Button>
      </form>
      <p role="status" className="text-base font-bold">{message}</p>
      {error && <p role="alert" className="text-base font-bold">{error}</p>}
    </section>
  );
};

interface AdminViewProps extends Omit<AdminQueueProps, 'canConvertAll'> {
  user: User;
  /** Undefined until it is known. */
  role: AdminRole | null | undefined;
}

/** /admin on the website, and the same screen in the phone app. Only administrators read it, so it is only in English. */
export const AdminView: React.FC<AdminViewProps> = ({ user, role, ...queue }) => (
  <div lang="en" dir="ltr" data-testid="admin-view" className="max-w-3xl mx-auto px-4 py-6 space-y-8">
    <h1 className="text-2xl sm:text-3xl font-bold">Administration</h1>
    {role ? (
      <>
        <nav aria-label="Administration sections" className="flex flex-wrap gap-2">
          <a className="button" href="#admin-comics-heading">Uploads</a>
          <a className="button" href="#admin-ai-costs-heading">AI costs</a>
          <a className="button" href="#admin-reports-heading">Moderation</a>
          {role === 'owner' && <a className="button" href="#admin-accounts-heading">Reader accounts</a>}
          <a className="button" href="#admin-people-heading">Administrators</a>
        </nav>
        <section aria-labelledby="admin-telemetry-heading" className="space-y-3">
          <h2 id="admin-telemetry-heading" className="text-xl font-bold">Telemetry and reports</h2>
          <p>PostHog EU holds opt-in usage counts and error reports, as well as problem reports sent by readers.</p>
          <div className="flex flex-wrap gap-2">
            <a className="button" href="https://eu.posthog.com/" target="_blank" rel="noopener noreferrer">Open PostHog EU</a>
            {role === 'owner' && (
              <a className="button" href={`https://console.firebase.google.com/project/${encodeURIComponent(firebaseConfig.projectId)}/authentication/users`} target="_blank" rel="noopener noreferrer">
                Open Firebase Authentication
              </a>
            )}
          </div>
        </section>
        <AdminAiCosts />
        <AdminComics />
        <AdminQueue {...queue} canConvertAll={role === 'owner'} />
        {role === 'owner' && <AdminAccounts key={user.uid} />}
        <Administrators user={user} />
      </>
    ) : (
      <p role="status" className="text-lg font-bold">
        {role === undefined ? 'Loading...' : 'Only administrators can open this page.'}
      </p>
    )}
  </div>
);
