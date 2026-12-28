import React from 'react';
import { t } from '../i18n/messages';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('KanaPanel ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      const isQuota = this.state.message.toLowerCase().includes('quota exceeded');
      return (
        <div
          role="alert"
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
            <h1 className="text-xl font-bold">
              {t('Something went wrong')}
            </h1>
            <p className="text-sm leading-relaxed opacity-85">
              {isQuota
                ? t('KanaPanel had too many readers today. Please try again tomorrow. Saved comics still open.')
                : t('KanaPanel ran into an error. Loading it again usually helps.')}
            </p>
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
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
