import React, { useId, useMemo, useState } from 'react';
import { menuLanguage, msg, t } from '../i18n/messages';
import { rich } from '../i18n/rich';
import { STORE_BUILD, SUPPORT_EMAIL } from '../native/storeBuild';
import { APP_VERSION, recentProblems, sendProblemReport } from '../utils/improve';
import { getLastActiveProfileId } from '../utils/profileStorage';
import { loadInitialSettings } from '../utils/startSettings';
import { takeFocus } from './ImproveKanaPanel';
import { Sheet } from './Sheet';
import { Button, TextArea } from '../ui/components';

/** What we would ask anyway. Each line is shown to the reader and sent exactly as it is shown. */
function collectDetails(): string[] {
  const settings = loadInitialSettings(getLastActiveProfileId(window.localStorage));
  const line = (label: string, value: string) => `${t(label)}: ${value}`;
  return [
    line(msg('Version'), `${APP_VERSION}, ${STORE_BUILD ? 'app' : 'website'}`),
    line(msg('Device'), navigator.userAgent),
    line(msg('Languages'), `${menuLanguage()}, ${settings.readerLanguage}`),
    line(msg('Text size'), `${settings.fontSize}px`),
    line(msg('Colours'), settings.theme),
    ...recentProblems().map(({ place, name, code, at }) =>
      line(msg('Error'), `${place}, ${name}${code && ` ${code}`}, ${new Date(at).toISOString().slice(11, 16)} UTC`)
    ),
  ];
}

/** Lets the reader say in their own words what went wrong, without an account. */
export const ReportProblemForm: React.FC<{ autoFocus?: boolean }> = ({ autoFocus }) => {
  const id = useId();
  const [text, setText] = useState('');
  const [state, setState] = useState<'writing' | 'sending' | 'failed' | 'sent'>('writing');
  // Does not change while the reader looks at it
  const details = useMemo(collectDetails, []);

  const send = async (withDetails: boolean) => {
    if (state === 'sending') return;
    setState('sending');
    try {
      await sendProblemReport(text.trim(), withDetails ? details : []);
      setState('sent');
    } catch {
      setState('failed');
    }
  };

  if (state === 'sent') {
    return (
      <p ref={takeFocus} tabIndex={-1} data-testid="problem-sent" className="text-lg font-bold">
        {t('Thank you. Your report was sent.')}
      </p>
    );
  }

  // Not while it is sent: a button that is switched off loses the focus
  const canSend = text.trim() !== '';
  return (
    <form
      data-testid="problem-form"
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) void send(true);
      }}
    >
      <label htmlFor={id} className="block text-lg font-bold">
        {t('What happened?')}
      </label>
      <TextArea
        id={id}
        value={text}
        rows={4}
        autoFocus={autoFocus}
        maxLength={4000}
        aria-describedby={`${id}-about`}
        onChange={(e) => setText(e.target.value)}
        className="w-full px-3.5 py-3 rounded-xl border text-base leading-relaxed"
        style={{ backgroundColor: 'var(--reader-bg)', borderColor: 'var(--reader-text-muted)', color: 'var(--reader-text)' }}
      />
      <p id={`${id}-about`} className="text-base leading-relaxed">
        {rich('Please leave out names and other private things. We cannot answer here. If you want an answer, <a>send an email</a>.', {
          a: (inner) => (
            <a href={`mailto:${SUPPORT_EMAIL}`} className="underline font-bold">
              {inner}
            </a>
          ),
        })}
      </p>
      <div>
        <h3 className="text-base font-bold">{t('These details help us to find it:')}</h3>
        <ul data-testid="problem-details" className="mt-1 text-sm leading-relaxed space-y-1 break-words" style={{ color: 'var(--reader-text-muted)' }}>
          {details.map((detail, i) => (
            <li key={i}>{detail}</li>
          ))}
        </ul>
      </div>
      {state === 'failed' && (
        <p role="alert" className="text-base font-bold">
          {t('The report was not sent. Check your connection and try again.')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" data-testid="problem-send" disabled={!canSend} variant="primary">
          {state === 'sending' ? t('Sending...') : t('Send')}
        </Button>
        <Button type="button" data-testid="problem-send-plain" disabled={!canSend} onPress={() => void send(false)}>
          {t('Send without the details')}
        </Button>
      </div>
    </form>
  );
};

export const ReportProblem: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <Sheet bar form label={t('Report a problem')} testId="report-problem" onClose={onClose}>
    <ReportProblemForm />
  </Sheet>
);
