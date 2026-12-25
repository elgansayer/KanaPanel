import React, { useId, useState } from 'react';
import { isNativeApp } from '../native/platform';
import {
  DEFAULT_AI_URL,
  DEFAULT_VOICE_URL,
  deviceCanTranslate,
  listLocalModels,
  listLocalVoices,
  MakerError,
} from '../utils/makerClient';
import { saveMakers, useMakers, type Maker } from '../utils/makers';
import { OwnGeminiKey } from './OwnGeminiKey';

interface Option {
  id: Maker;
  label: string;
  description: string;
}

const VOICE_MAKERS: Option[] = [
  { id: 'kanapanel', label: 'KanaPanel', description: 'Natural voices. Up to 100 new lines a day.' },
  { id: 'device', label: 'This device', description: 'Free and without a limit. Works offline if a Japanese voice is installed.' },
  { id: 'own', label: 'My Gemini key', description: 'The same voices without our limit. Google bills you.' },
  { id: 'local', label: 'My computer', description: 'VOICEVOX or AivisSpeech. Free.' },
];

const TRANSLATION_MAKERS: Option[] = [
  { id: 'kanapanel', label: 'KanaPanel', description: 'Up to 150 new words a day.' },
  { id: 'device', label: 'This browser', description: 'Free. Less exact for single words.' },
  { id: 'own', label: 'My Gemini key', description: 'The same quality without our limit. Google bills you.' },
  { id: 'local', label: 'My computer', description: 'Ollama, LM Studio or another local AI. Free.' },
];

export function makerLabel(kind: 'voice' | 'translation', maker: Maker): string {
  return (kind === 'voice' ? VOICE_MAKERS : TRANSLATION_MAKERS).find((o) => o.id === maker)!.label;
}

/** Who makes the voice, or who makes the translation. */
export const MakerChoice: React.FC<{ kind: 'voice' | 'translation' }> = ({ kind }) => {
  const makers = useMakers();
  const chosen = makers[kind];
  const options =
    kind === 'voice' ? VOICE_MAKERS : TRANSLATION_MAKERS.filter((o) => o.id !== 'device' || deviceCanTranslate());

  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-label={kind === 'voice' ? 'Who reads aloud' : 'Who translates'}
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17ch),1fr))] gap-2"
      >
        {options.map((option) => {
          const active = chosen === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              data-testid={`${kind}-maker-${option.id}`}
              onClick={() => saveMakers({ [kind]: option.id })}
              className="min-h-[52px] px-3 py-2 rounded-xl border text-left flex flex-col justify-center"
              style={{
                borderColor: active ? 'var(--reader-accent)' : 'var(--reader-border)',
                backgroundColor: active ? 'var(--reader-accent)' : 'var(--reader-surface-elevated)',
                color: active ? 'var(--reader-accent-fg)' : 'var(--reader-text)',
              }}
            >
              <span className="text-sm font-bold leading-tight">{option.label}</span>
              <span className="text-xs leading-tight mt-0.5">{option.description}</span>
            </button>
          );
        })}
      </div>
      {chosen === 'own' && <OwnGeminiKey />}
      {chosen === 'local' &&
        (kind === 'voice' ? (
          <LocalServer
            name="Voice"
            address={makers.voiceUrl || DEFAULT_VOICE_URL}
            chosen={makers.voiceSpeaker}
            list={listLocalVoices}
            onAddress={(voiceUrl) => saveMakers({ voiceUrl, voiceSpeaker: '' })}
            onChoose={(voiceSpeaker) => saveMakers({ voiceSpeaker })}
          />
        ) : (
          <LocalServer
            name="Model"
            address={makers.aiUrl || DEFAULT_AI_URL}
            chosen={makers.aiModel}
            list={listLocalModels}
            onAddress={(aiUrl) => saveMakers({ aiUrl, aiModel: '' })}
            onChoose={(aiModel) => saveMakers({ aiModel })}
          />
        ))}
    </div>
  );
};

interface LocalServerProps {
  name: 'Voice' | 'Model';
  address: string;
  chosen: string;
  list: (address: string) => Promise<{ id: string; label: string }[]>;
  onAddress: (address: string) => void;
  onChoose: (id: string) => void;
}

const LocalServer: React.FC<LocalServerProps> = ({ name, address, chosen, list, onAddress, onChoose }) => {
  const [draft, setDraft] = useState(address);
  const [found, setFound] = useState<{ id: string; label: string }[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const kind = name.toLowerCase();
  const field = {
    backgroundColor: 'var(--reader-bg)',
    borderColor: 'var(--reader-text-muted)',
    color: 'var(--reader-text)',
  };

  const connect = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const items = await list(draft);
      if (draft.trim() !== address) onAddress(draft);
      setFound(items);
      if (items.length === 0) {
        setStatus(`Connected, but there is no ${kind} yet. Install one there first.`);
      } else {
        if (draft.trim() !== address || !items.some((item) => item.id === chosen)) onChoose(items[0].id);
        setStatus('Connected.');
      }
    } catch (err) {
      setStatus(err instanceof MakerError ? err.message : 'The server gave an answer that KanaPanel cannot read.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
        {isNativeApp
          ? 'The program runs on your computer. Your phone needs an https address for it, for example from Tailscale. '
          : 'The program must be running. The browser may ask if KanaPanel can reach your local network. '}
        In its settings, allow <span className="font-bold break-all">{window.location.origin}</span>. The text goes only
        to the address you enter.
      </p>
      <label htmlFor={`${id}-address`} className="block text-sm font-bold">
        {name} server address
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={`${id}-address`}
          type="url"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="https://"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="flex-1 min-w-[min(100%,200px)] min-h-[48px] px-3 rounded-xl border text-base"
          style={field}
        />
        <button
          type="button"
          data-testid={`local-${kind}-connect`}
          disabled={busy}
          onClick={() => void connect()}
          className="min-h-[48px] px-5 rounded-xl text-sm font-bold"
          style={{ backgroundColor: 'var(--reader-accent)', color: 'var(--reader-accent-fg)' }}
        >
          {busy ? 'Connecting…' : 'Connect'}
        </button>
      </div>
      {status && (
        <p role="status" data-testid={`local-${kind}-status`} className="text-sm font-bold break-words">
          {status}
        </p>
      )}
      {(found.length > 0 || chosen) && (
        <>
          <label htmlFor={`${id}-choice`} className="block text-sm font-bold">
            {name}
          </label>
          <select
            id={`${id}-choice`}
            value={chosen}
            onChange={(e) => onChoose(e.target.value)}
            className="w-full min-h-[48px] px-3 rounded-xl border text-base"
            style={field}
          >
            {found.length === 0 && <option value={chosen}>{chosen}</option>}
            {found.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </>
      )}
    </div>
  );
};
