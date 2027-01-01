import { useEffect, useRef, useState } from 'react';
import { Flag } from 'lucide-react';
import { t } from '../i18n/messages';
import { STORE_BUILD } from '../native/storeBuild';
import { inLatinLetters, textDirection, UNKNOWN_LANGUAGE } from '../utils/languages';
import { MakerError } from '../utils/makerClient';
import { useMakers } from '../utils/makers';
import { MAX_STUDY_SENTENCE, MAX_STUDY_WORD, type StudyGuide, type StudyGuideRequest } from '../utils/studyGuide';
import { fetchStudyGuide, getCachedStudyGuide, SignInNeeded } from '../utils/translateClient';
import type { InspectionTarget } from './InspectionModal';
import { ReportTranslation } from './ReportTranslation';

interface Props {
  target: InspectionTarget;
  showPronunciation: boolean;
  showMeaning: boolean;
  size: number;
  uid: string | null;
  onSignIn?: () => void;
}

export function InspectionStudyGuide({ target, showPronunciation, showMeaning, size, uid, onSignIn }: Props) {
  const makers = useMakers();
  const word = target.kind === 'word';
  const request: StudyGuideRequest = {
    kind: target.kind,
    text: target.studyText,
    source: target.lang,
    target: target.translationLang,
    context: target.contextSentenceJp,
    reading: word && target.kana !== target.studyText ? target.kana : target.romaji,
  };
  const [requested, setRequested] = useState<StudyGuide | undefined>(() => getCachedStudyGuide(request));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportNote, setReportNote] = useState('');
  const requestButton = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const focusResults = useRef(false);
  useEffect(() => {
    if (requested && focusResults.current) results.current?.focus();
  }, [requested]);
  const pronunciation = target.pronunciation || requested?.pronunciation;
  const dictionaryForm = target.dictionaryForm || requested?.dictionaryForm;
  const partOfSpeech = target.partOfSpeech || requested?.partOfSpeech;
  const tagLanguage = target.partOfSpeech ? target.lang : target.translationLang;
  const missingPronunciation = showPronunciation && !pronunciation && !target.romaji;
  const excerpt = word && (target.contextSentenceJp || target.contextSentenceKana);
  const exampleIsExcerpt = requested?.example?.trim() === excerpt;
  const meaning = showMeaning && requested?.meaning?.toLocaleLowerCase() !== target.translation.trim().toLocaleLowerCase()
    ? requested?.meaning
    : '';
  const canRequest =
    !requested && (missingPronunciation || word) && target.lang !== UNKNOWN_LANGUAGE &&
    target.studyText.trim().length <= (word ? MAX_STUDY_WORD : MAX_STUDY_SENTENCE) && /\p{L}/u.test(target.studyText);
  const textStyle = { color: 'var(--reader-text-muted)', fontSize: size };
  const reportableText = [
    showPronunciation && !target.pronunciation && requested?.pronunciation,
    !target.dictionaryForm && requested?.dictionaryForm,
    !target.partOfSpeech && requested?.partOfSpeech,
    meaning,
    !exampleIsExcerpt && requested?.example,
    showMeaning && !exampleIsExcerpt && requested?.exampleTranslation,
    requested?.grammar,
  ].filter(Boolean).join('\n');

  async function load() {
    setLoading(true);
    setError('');
    setNeedsSignIn(false);
    try {
      const guide = await fetchStudyGuide(request);
      focusResults.current = document.activeElement === requestButton.current;
      setRequested(guide);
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
      <div ref={results} tabIndex={-1} className="space-y-2 wrap-break-word" aria-live="polite">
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
        {meaning && (
          <div style={textStyle}>
            <h3 className="font-semibold">{t('Meaning in context')}</h3>
            <p data-testid="inspect-context-meaning" lang={target.translationLang} dir={textDirection(target.translationLang)}>{meaning}</p>
          </div>
        )}
        {requested?.grammar && (
          <div style={textStyle}>
            <h3 className="font-semibold">{t('Grammar')}</h3>
            <p data-testid="inspect-grammar" lang={target.translationLang} dir={textDirection(target.translationLang)}>{requested.grammar}</p>
          </div>
        )}
        {excerpt && (
          <div style={textStyle}>
            <h3 className="font-semibold">{t('In this sentence')}</h3>
            <p data-testid="inspect-comic-sentence" lang={target.lang} dir={textDirection(target.lang)}>{excerpt}</p>
            {showMeaning && target.contextSentenceTranslation && (
              <p lang={target.translationLang} dir={textDirection(target.translationLang)}>{target.contextSentenceTranslation}</p>
            )}
          </div>
        )}
        {requested?.example && !exampleIsExcerpt && (
          <div style={textStyle}>
            <h3 className="font-semibold">{t('Usage example')}</h3>
            <p data-testid="inspect-usage-example" lang={target.lang} dir={textDirection(target.lang)}>{requested.example}</p>
            {showMeaning && requested.exampleTranslation && (
              <p data-testid="inspect-usage-translation" lang={target.translationLang} dir={textDirection(target.translationLang)}>{requested.exampleTranslation}</p>
            )}
          </div>
        )}
        {requested && !Object.keys(requested).length && <p style={textStyle}>{t('No additional details were found.')}</p>}
        {error && <p style={textStyle}>{error}</p>}
        {reportNote && <p style={textStyle}>{reportNote}</p>}
      </div>
      {canRequest && (
        <button
          ref={requestButton}
          type="button"
          className="min-h-[52px] px-4 rounded-xl border text-base font-bold"
          style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
          data-testid="inspect-study-guide"
          aria-disabled={loading}
          onClick={loading ? undefined : needsSignIn && onSignIn ? onSignIn : () => void load()}
        >
          {loading ? t('Loading...') : needsSignIn && onSignIn ? t('Sign in with Google') : word ? t('Word details') : t('Show pronunciation')}
        </button>
      )}
      {STORE_BUILD && reportableText && (
        <div className="space-y-2">
          <button
            type="button"
            aria-expanded={reporting}
            aria-label={t('Report a problem')}
            className="min-h-[52px] min-w-[52px] rounded-xl border inline-flex items-center justify-center"
            style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
            onClick={() => setReporting(!reporting)}
          >
            <Flag className="w-6 h-6" aria-hidden="true" />
          </button>
          {reporting && (
            <ReportTranslation
              uid={uid}
              study
              report={{ kana: target.kana, original: target.studyText, translation: reportableText, maker: makers.translation }}
              onSignIn={onSignIn}
              onDone={(note) => {
                setReporting(false);
                setReportNote(note);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
