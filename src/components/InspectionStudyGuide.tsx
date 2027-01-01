import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Flag, Mic } from 'lucide-react';
import { t } from '../i18n/messages';
import { STORE_BUILD } from '../native/storeBuild';
import { JAPANESE, readingDirection, UNKNOWN_LANGUAGE } from '../utils/languages';
import { MakerError } from '../utils/makerClient';
import { useMakers } from '../utils/makers';
import { MAX_STUDY_SENTENCE, MAX_STUDY_WORD, type StudyGuide, type StudyGuideRequest } from '../utils/studyGuide';
import { fetchStudyGuide, getCachedStudyGuide, SignInNeeded } from '../utils/translateClient';
import { hasPronunciationGuide } from '../utils/pronunciation';
import type { InspectionTarget } from './InspectionModal';
import { IpaTranscription, LinePronunciationGuides } from './ComicLine';
import { PronunciationGuide, usePronunciationGuide } from './PronunciationGuide';
import { PronunciationPracticeContent } from './PronunciationPractice';
import { ReportTranslation } from './ReportTranslation';
import { Button, IconButton } from '../ui/components';

interface Props {
  target: InspectionTarget;
  showPronunciationGuide: boolean;
  showIpa: boolean;
  showMeaning: boolean;
  size: number;
  stroke: number;
  uid: string | null;
  onSignIn?: () => void;
  renderMain: (practice: { button?: ReactNode; panel?: ReactNode }) => ReactNode;
  contextAction?: ReactNode;
  contextSpeech?: ReactNode;
}

export function InspectionStudyGuide({
  target, showPronunciationGuide, showIpa, showMeaning, size, stroke, uid, onSignIn, renderMain, contextAction, contextSpeech,
}: Props) {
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
  const [practising, setPractising] = useState(false);
  const practiceId = useId();
  const requestButton = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const focusResults = useRef(false);
  useEffect(() => {
    if (requested && focusResults.current) results.current?.focus();
  }, [requested]);
  const pronunciation = target.pronunciation || requested?.pronunciation;
  const pronunciationProps = {
    lang: target.lang, text: target.studyText,
    reading: target.lang === JAPANESE ? target.kana : undefined, romanization: target.romaji,
    ipa: pronunciation, scope: target.kind, size, stroke,
  };
  const showGuide = showPronunciationGuide && hasPronunciationGuide(target.lang);
  const canPractise = showGuide && /\p{L}/u.test(target.studyText);
  const guide = usePronunciationGuide(pronunciationProps, canPractise);
  const practice = canPractise ? {
    button: (
      <Button
        type="button"
        aria-label={t('Practise pronunciation')}
        aria-expanded={practising}
        aria-controls={practiceId}
        onClick={() => setPractising(!practising)}
        className="inspection-control"
      >
        <Mic aria-hidden="true" />
        <span className="inspection-practice-label">{t('Practise pronunciation')}</span>
      </Button>
    ),
    panel: (
      <section id={practiceId} hidden={!practising} aria-label={t('Practise pronunciation')} className="inspection-card">
        {practising && (
          <PronunciationPracticeContent
            lang={target.lang}
            text={guide?.patterns[0]?.spokenExample ?? target.studyText}
            word={target.studyText}
            guide={guide}
          />
        )}
      </section>
    ),
  } : {};
  const missingIpa = showIpa && !pronunciation;
  const excerpt = word && (target.contextSentenceJp?.trim() || target.contextSentenceKana?.trim());
  const exampleIsExcerpt = requested?.example?.trim() === excerpt;
  const meaning = showMeaning && requested?.meaning?.toLocaleLowerCase() !== target.translation.trim().toLocaleLowerCase()
    ? requested?.meaning
    : '';
  const canRequest =
    !requested && (missingIpa || word) && target.lang !== UNKNOWN_LANGUAGE &&
    target.studyText.trim().length <= (word ? MAX_STUDY_WORD : MAX_STUDY_SENTENCE) && /\p{L}/u.test(target.studyText);
  const textStyle = { color: 'var(--reader-text-muted)', fontSize: size };
  const reportableText = [
    (showIpa || showPronunciationGuide) && !target.pronunciation && requested?.pronunciation,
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
    <>
      {renderMain(practice)}
      {excerpt && (
        <section className="inspection-card space-y-1" style={{ fontSize: size }}>
          <h3 className="inspection-section-title">{t('In this sentence')}</h3>
          <div className="flex flex-wrap items-center gap-x-2">
            <p data-testid="inspect-comic-sentence" className="reader-dialogue" lang={target.lang} dir={readingDirection(target.lang, excerpt)}>{excerpt}</p>
            {contextSpeech}
          </div>
          {showMeaning && target.contextSentenceTranslation && (
            <p className="reader-dialogue text-(--reader-text-muted)" lang={target.translationLang} dir={readingDirection(target.translationLang, target.contextSentenceTranslation)}>{target.contextSentenceTranslation}</p>
          )}
        </section>
      )}
      <div className="space-y-2 empty:hidden">
        {contextAction}
        {canRequest && (
          <Button
            ref={requestButton}
            type="button"
            className="inspection-control w-full"
            data-testid="inspect-study-guide"
            aria-disabled={loading}
            onClick={loading ? undefined : needsSignIn && onSignIn ? onSignIn : () => void load()}
          >
            {loading ? t('Loading...') : needsSignIn && onSignIn ? t('Sign in with Google') : word ? t('Word details') : t('Show IPA transcription')}
            <ArrowRight className="rtl:rotate-180" aria-hidden="true" />
          </Button>
        )}
      </div>
      <div ref={results} tabIndex={-1} className="space-y-2 wrap-anywhere empty:hidden" aria-live="polite">
        {word && (
          <InspectionWordForms
            lang={target.lang}
            tagLanguage={target.translationLang}
            dictionaryForm={target.dictionaryForm ? undefined : requested?.dictionaryForm}
            partOfSpeech={target.partOfSpeech ? undefined : requested?.partOfSpeech}
            size={size}
          />
        )}
        {meaning && (
          <div style={textStyle}>
            <h3 className="font-semibold">{t('Meaning in context')}</h3>
            <p data-testid="inspect-context-meaning" lang={target.translationLang} dir={readingDirection(target.translationLang, meaning)}>{meaning}</p>
          </div>
        )}
        {requested?.grammar && (
          <div style={textStyle}>
            <h3 className="font-semibold">{t('Grammar')}</h3>
            <p data-testid="inspect-grammar" lang={target.translationLang} dir={readingDirection(target.translationLang, requested.grammar)}>{requested.grammar}</p>
          </div>
        )}
        {requested?.example && !exampleIsExcerpt && (
          <div style={textStyle}>
            <h3 className="font-semibold">{t('Usage example')}</h3>
            <p data-testid="inspect-usage-example" lang={target.lang} dir={readingDirection(target.lang, requested.example)}>{requested.example}</p>
            {showMeaning && requested.exampleTranslation && (
              <p data-testid="inspect-usage-translation" lang={target.translationLang} dir={readingDirection(target.translationLang, requested.exampleTranslation)}>{requested.exampleTranslation}</p>
            )}
          </div>
        )}
        {showIpa && pronunciation && (
          <IpaTranscription lang={target.lang} ipa={pronunciation} size={size} testId="inspect-pronunciation" />
        )}
        {showGuide && !word && target.dialogue && <LinePronunciationGuides line={target.dialogue} size={size} stroke={stroke} />}
        {showGuide && <PronunciationGuide {...pronunciationProps} hidePractice />}
        {requested && !Object.keys(requested).length && <p style={textStyle}>{t('No additional details were found.')}</p>}
        {error && <p style={textStyle}>{error}</p>}
        {reportNote && <p style={textStyle}>{reportNote}</p>}
      </div>
      {STORE_BUILD && reportableText && (
        <div className="space-y-2">
          <IconButton variant="unstyled"
            type="button"
            aria-expanded={reporting}
            aria-label={t('Report a problem')}
            className="min-h-[52px] min-w-[52px] rounded-xl border inline-flex items-center justify-center"
            style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
            onClick={() => setReporting(!reporting)}
          >
            <Flag className="w-6 h-6" aria-hidden="true" />
          </IconButton>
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
    </>
  );
}

export function InspectionWordForms({ lang, tagLanguage, dictionaryForm, partOfSpeech, size }: {
  lang: string;
  tagLanguage: string;
  dictionaryForm?: string;
  partOfSpeech?: string;
  size: number;
}) {
  if (!dictionaryForm && !partOfSpeech) return null;
  return (
    <dl className="flex flex-wrap gap-2" style={{ fontSize: size }}>
      {partOfSpeech && (
        <div className="inspection-word-form">
          <dt className="sr-only">{t('Part of speech')}</dt>
          <dd data-testid="inspect-part-of-speech" lang={tagLanguage} dir={readingDirection(tagLanguage, partOfSpeech)}>{partOfSpeech}</dd>
        </div>
      )}
      {dictionaryForm && (
        <div className="inspection-word-form">
          <dt className="text-(--reader-text-muted)">{t('Dictionary form')}</dt>
          <dd data-testid="inspect-dictionary-form" lang={lang} dir={readingDirection(lang, dictionaryForm)}>{dictionaryForm}</dd>
        </div>
      )}
    </dl>
  );
}
