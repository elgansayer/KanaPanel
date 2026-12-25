import React, { useId, useState } from 'react';
import { isGeminiKeyShape, saveOwnGeminiKey, useOwnGeminiKey } from '../utils/ownGeminiKey';

/** Adds or removes the reader's own Gemini key, which comics, voices and translations share. */
export const OwnGeminiKey: React.FC<{ disabled?: boolean }> = ({ disabled }) => {
  const ownKey = useOwnGeminiKey();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();

  if (ownKey) {
    return (
      <button
        type="button"
        data-testid="own-key-remove"
        disabled={disabled}
        onClick={() => saveOwnGeminiKey('')}
        className="min-h-[44px] px-4 rounded-xl border text-sm font-bold"
        style={{ borderColor: 'var(--reader-text-muted)', backgroundColor: 'var(--reader-bg)' }}
      >
        Remove my key
      </button>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        One key works for comics, voices and translations. It stays on this device, and signing out removes it.
        Voices and translations go straight to Google. To convert a comic, the key is sent to KanaPanel, which passes
        it to Google without saving it. Make a separate key for KanaPanel in{' '}
        <a
          href="https://aistudio.google.com/apikey"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-bold"
        >
          Google AI Studio
        </a>{' '}
        and set a spending limit, so you can delete it at any time.
      </p>
      <label htmlFor={inputId} className="block text-sm font-bold">
        Gemini API key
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
            if (!isGeminiKeyShape(draft)) {
              setError('This does not look like a Gemini key. Copy the whole key and try again.');
              return;
            }
            saveOwnGeminiKey(draft);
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
