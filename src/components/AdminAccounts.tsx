import React, { useState } from 'react';
import { loadAdminAccounts, type AdminAccountPage } from '../services/administrators';
import { Button } from '../ui/components';

const date = (value: string | null) => value ? new Date(value).toLocaleDateString() : 'Unavailable';

export const AdminAccounts: React.FC = () => {
  const [page, setPage] = useState<AdminAccountPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pageNumber, setPageNumber] = useState(1);

  const load = async (token: string | null) => {
    setBusy(true);
    setError('');
    try {
      setPage(await loadAdminAccounts(token));
      setPageNumber((previous) => token ? previous + 1 : 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load reader accounts.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="admin-accounts-heading" className="space-y-3">
      <h2 id="admin-accounts-heading" className="text-xl font-bold">Reader accounts</h2>
      <p>Firebase accounts with registration and last sign-in dates. Readers who use KanaPanel without signing in do not have an account here.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onPress={() => void load(null)}>
          {page ? 'Reload from first page' : 'Load accounts'}
        </Button>
        {page?.nextPageToken && (
          <Button type="button" disabled={busy} onPress={() => void load(page.nextPageToken)}>Next page</Button>
        )}
      </div>
      <p role="status">
        {busy ? 'Loading accounts…' : page && `Page ${pageNumber} · ${page.users.length} accounts on this page`}
      </p>
      {error && <p role="alert">{error}</p>}
      {page && page.users.length === 0 && <p>No accounts on this page.</p>}
      {page && page.users.length > 0 && (
        <ul className="space-y-2">
          {page.users.map((account) => (
            <li key={account.uid} className="rounded-xl border p-3" style={{ borderColor: 'var(--reader-text-muted)' }}>
              <p className="font-bold break-all">{account.email ?? account.uid}</p>
              <p>Registered {date(account.createdAt)} · Last sign-in {date(account.lastSignInAt)}</p>
              {account.disabled && <p className="font-bold">Disabled</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
