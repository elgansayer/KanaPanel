import React, { useId, useState } from 'react';
import { isKeyShape, saveOwnKey, useOwnKey } from '../utils/ownKeys';
import { SERVICES, type KeyId } from '../utils/services';

/** Adds or removes the reader's own key for one company. Comics, voices and translations share it. */
export const OwnKey: React.FC<{ id: Exclude<KeyId, 'server'>; disabled?: boolean }> = ({ id, disabled }) => {
  const ownKey = useOwnKey(id);
  const { label, keyUrl, hint } = SERVICES[id];
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();

  if (ownKey) {
    return (
      <button
        type="button"
        data-testid="own-key-remove"
        disabled={disabled}
        onClick={() => saveOwnKey(id, '')}
        className="min-h-[44px] px-4 rounded-xl border text-sm font-bold"
        style={{ borderColor: 'var(--reader-text-muted)', backgroundColor: 'var(--reader-bg)' }}
      >
        Remove my {label} key
      </button>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        {id === 'gemini'
          ? 'One key works for comics, voices and translations. Voices and translations go straight to Google. To convert a comic, the key is sent to KanaPanel, which passes it to Google without saving it. '
          : `The text and your key go straight from this device to ${label}, not to KanaPanel. `}
        The key is saved only on this device, and signing out removes it. {hint ? `${hint} ` : ''}
        <a href={keyUrl} target="_blank" rel="noopener noreferrer" className="underline font-bold">
          Make a separate key for KanaPanel
        </a>{' '}
        and set a spending limit, so you can delete it at any time.
      </p>
      <label htmlFor={inputId} className="block text-sm font-bold">
        {id === 'gemini' ? 'Gemini' : label} API key
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={inputId}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="flex-1 min-w-[min(100%,200px)] min-h-[48px] px-3 rounded-xl border text-base"
          style={{
            backgroundColor: 'var(--reader-bg)',
            borderColor: 'var(--reader-text-muted)',
            color: 'var(--reader-text)',
          }}
        />
        <button
          type="button"
          data-testid="own-key-save"
          onClick={() => {
            if (!isKeyShape(id, draft)) {
              setError(`This does not look like a ${label} key. Copy the whole key and try again.`);
              return;
            }
            saveOwnKey(id, draft);
            setDraft('');
            setError(null);
          }}
          className="min-h-[48px] px-5 rounded-xl text-sm font-bold"
          style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
        >
          Use this key
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-bold">
          {error}
        </p>
      )}
    </div>
  );
};
