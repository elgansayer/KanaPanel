import { useState } from 'react';
import { t } from '../i18n/messages';
import { inLatinLetters, textDirection, UNKNOWN_LANGUAGE } from '../utils/languages';
import { MakerError } from '../utils/makerClient';
import { MAX_STUDY_SENTENCE, MAX_STUDY_WORD, type StudyGuide } from '../utils/studyGuide';
import { fetchStudyGuide, SignInNeeded } from '../utils/translateClient';
import type { InspectionTarget } from './InspectionModal';

interface Props {
  target: InspectionTarget;
  showPronunciation: boolean;
  size: number;
  onSignIn?: () => void;
}

export function InspectionStudyGuide({ target, showPronunciation, size, onSignIn }: Props) {
  const [requested, setRequested] = useState<StudyGuide | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const word = target.kind === 'word';
  const pronunciation = target.pronunciation || requested?.pronunciation;
  const dictionaryForm = target.dictionaryForm || requested?.dictionaryForm;
  const partOfSpeech = target.partOfSpeech || requested?.partOfSpeech;
  const tagLanguage = target.partOfSpeech ? target.lang : target.translationLang;
  const missingPronunciation = showPronunciation && !pronunciation && !target.romaji;
  const missingWordDetails = word && (!dictionaryForm || !partOfSpeech);
  const canRequest =
    !requested && (missingPronunciation || missingWordDetails) && target.lang !== UNKNOWN_LANGUAGE &&
    target.studyText.trim().length <= (word ? MAX_STUDY_WORD : MAX_STUDY_SENTENCE) && /\p{L}/u.test(target.studyText);
  const textStyle = { color: 'var(--reader-text-muted)', fontSize: size };

  async function load() {
    setLoading(true);
    setError('');
    setNeedsSignIn(false);
    try {
      const guide = await fetchStudyGuide({
        kind: target.kind,
        text: target.studyText,
        source: target.lang,
        target: target.translationLang,
        context: target.contextSentenceJp,
        reading: word && target.kana !== target.studyText ? target.kana : target.romaji,
      });
      setRequested(guide);
      if (!guide.pronunciation && !guide.dictionaryForm && !guide.partOfSpeech) setError(t('No additional details were found.'));
    } catch (err) {
      if (err instanceof SignInNeeded) setNeedsSignIn(true);
      setError(err instanceof MakerError ? t(err.message) : t('Study details are unavailable right now.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-1.5">
      {showPronunciation && target.romaji && (
        <p lang={inLatinLetters(target.lang)} dir="ltr" data-testid="inspect-romaji" className="reader-dialogue font-semibold tracking-wide leading-snug" style={textStyle}>
          {target.romaji}
        </p>
      )}
      <div className="space-y-1.5" aria-live="polite">
        {showPronunciation && pronunciation && (
          <p data-testid="inspect-pronunciation" style={textStyle}>
            <span className="sr-only">{t('Pronunciation')} </span>
            <bdi lang={`${target.lang}-fonipa`} dir="ltr">/{pronunciation.replace(/^\/+|\/+$/g, '')}/</bdi>
          </p>
        )}
        {word && (dictionaryForm || partOfSpeech) && (
          <dl className="space-y-1" style={textStyle}>
            {dictionaryForm && (
              <div className="flex flex-wrap items-baseline gap-x-2">
                <dt>{t('Dictionary form')}</dt>
                <dd data-testid="inspect-dictionary-form" className="font-semibold" lang={target.lang} dir={textDirection(target.lang)}>{dictionaryForm}</dd>
              </div>
            )}
            {partOfSpeech && (
              <div className="flex flex-wrap items-baseline gap-x-2">
                <dt>{t('Part of speech')}</dt>
                <dd data-testid="inspect-part-of-speech" className="font-semibold" lang={tagLanguage} dir={textDirection(tagLanguage)}>{partOfSpeech}</dd>
              </div>
            )}
          </dl>
        )}
        {error && <p style={textStyle}>{error}</p>}
      </div>
      {canRequest && (
        <button
          type="button"
          className="min-h-[52px] px-4 rounded-xl border text-base font-bold"
          style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
          data-testid="inspect-study-guide"
          disabled={loading}
          onClick={needsSignIn && onSignIn ? onSignIn : () => void load()}
        >
          {loading ? t('Loading...') : needsSignIn && onSignIn ? t('Sign in with Google') : missingWordDetails ? t('Word details') : t('Show pronunciation')}
        </button>
      )}
    </div>
  );
}
