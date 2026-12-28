import React from 'react';
import { t } from '../i18n/messages';
import { CAN_REPORT, reportError } from '../utils/improve';
import { ReportProblemForm } from './ReportProblem';

interface ErrorBoundaryState {
  hasError: boolean;
  reporting: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, reporting: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      reporting: false,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('KanaPanel ErrorBoundary caught:', error, info);
    reportError('screen', error, { handled: false });
  }

  render() {
    if (this.state.hasError) {
      const isQuota = this.state.message.toLowerCase().includes('quota exceeded');
      return (
        <div
          className="min-h-dvh flex items-center justify-center p-6"
          style={{ backgroundColor: 'var(--reader-bg, #000)', color: 'var(--reader-text, #fff)' }}
        >
          <div
            className="max-w-lg w-full rounded-2xl border p-6 space-y-4"
            style={{
              borderColor: 'var(--reader-border, #444)',
              backgroundColor: 'var(--reader-surface, #111)',
            }}
          >
            <div role="alert" className="space-y-4">
              <h1 className="text-xl font-bold">
                {t('Something went wrong')}
              </h1>
              <p className="text-sm leading-relaxed opacity-85">
                {isQuota
                  ? t('KanaPanel had too many readers today. Please try again tomorrow. Saved comics still open.')
                  : t('KanaPanel ran into an error. Loading it again usually helps.')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[48px] px-5 rounded-xl font-bold text-sm"
              style={{
                backgroundColor: 'var(--reader-accent, #fff)',
                color: 'var(--reader-accent-fg, #000)',
              }}
            >
              {t('Load KanaPanel again')}
            </button>
            {CAN_REPORT &&
              (this.state.reporting ? (
                <ReportProblemForm autoFocus />
              ) : (
                <button type="button" data-testid="report-problem-btn" onClick={() => this.setState({ reporting: true })} className="button">
                  {t('Report a problem')}
                </button>
              ))}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
