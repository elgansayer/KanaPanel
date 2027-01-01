import React, { useId, useState } from 'react';
import { isKeyShape, saveOwnKey, useOwnKey } from '../utils/ownKeys';
import { SERVICES, type KeyId } from '../utils/services';
import { t } from '../i18n/messages';
import { rich } from '../i18n/rich';
import { Button, TextField } from '../ui/components';

/** Adds or removes the reader's own key for one company. Comics, voices and translations share it. */
export const OwnKey: React.FC<{ id: Exclude<KeyId, 'server'>; disabled?: boolean }> = ({ id, disabled }) => {
  const ownKey = useOwnKey(id);
  const { label, keyUrl, hint } = SERVICES[id];
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();

  if (ownKey) {
    return (
      <Button variant="unstyled"
        type="button"
        data-testid="own-key-remove"
        disabled={disabled}
        onClick={() => saveOwnKey(id, '')}
        className="min-h-[44px] px-4 rounded-xl border text-sm font-bold"
        style={{ borderColor: 'var(--reader-text-muted)', backgroundColor: 'var(--reader-bg)' }}
      >
        {t('Remove my {company} key', { company: label })}
      </Button>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        {id === 'gemini'
          ? t('One key works for comics, voices and translations. Voices and translations go straight to Google. To convert a comic, the key is sent to KanaPanel, which passes it to Google without saving it.')
          : t('The text and your key go straight from this device to {company}, not to KanaPanel.', { company: label })}{' '}
        {t('The key is saved only on this device, and signing out removes it.')} {hint && `${t(hint)} `}
        {rich('<a>Make a separate key for KanaPanel</a> and set a spending limit, so you can delete it at any time.', {
          a: (inner) => (
            <a href={keyUrl} target="_blank" rel="noopener noreferrer" className="underline font-bold">
              {inner}
            </a>
          ),
        })}
      </p>
      <label htmlFor={inputId} className="block text-sm font-bold">
        {t('{company} API key', { company: id === 'gemini' ? 'Gemini' : label })}
      </label>
      <div className="flex flex-wrap gap-2">
        <TextField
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
        <Button
          type="button"
          data-testid="own-key-save"
          onPress={() => {
            if (!isKeyShape(id, draft)) {
              setError(t('This does not look like a {company} key. Copy the whole key and try again.', { company: label }));
              return;
            }
            saveOwnKey(id, draft);
            setDraft('');
            setError(null);
          }}
          variant="primary"
        >
          {t('Use this key')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-bold">
          {t(error)}
        </p>
      )}
    </div>
  );
};
