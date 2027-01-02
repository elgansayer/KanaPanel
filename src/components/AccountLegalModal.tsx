import React, { useEffect, useId, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookOpen,
  FileText,
  LogIn,
  Shield,
  Trash2,
  UserCircle2,
} from 'lucide-react';

import { StorePrivacyText, StoreTermsText } from '../native/StoreLegalText';
import { STORE_BUILD } from '../native/storeBuild';
import { getFirebaseAuthHeaders } from '../firebase';
import type { MonthlyPlanInfo } from '../types/reader';
import { resolveApiUrl } from '../utils/profileStorage';
import { ConfirmButton } from './ConfirmButton';
import { MonthlyPlan } from './MonthlyPlan';
import { PronunciationAcknowledgements } from './PronunciationAcknowledgements';
import { Sheet } from './Sheet';
import { EnglishText } from '../i18n/EnglishText';
import { t } from '../i18n/messages';
import { rich } from '../i18n/rich';
import { CAN_REPORT } from '../utils/improve';
import { Button, Tab, TabList, TextField } from '../ui/components';

export type AccountLegalTab = 'account' | 'privacy' | 'terms' | 'acknowledgements';

interface AccountLegalModalProps {
  initialTab?: AccountLegalTab;
  user: User | null;
  activeProfileId: string;
  onSignIn: () => void;
  onClearLocalProfileData: () => Promise<void> | void;
  onDeleteAccountAndCloudData: () => Promise<void>;
  onClose: () => void;
}

/** The page is longer than a phone screen, so bring a new message to the reader. */
const showMessage = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' });

export const AccountLegalModal: React.FC<AccountLegalModalProps> = ({
  initialTab = 'account',
  user,
  activeProfileId,
  onSignIn,
  onClearLocalProfileData,
  onDeleteAccountAndCloudData,
  onClose,
}) => {
  const tabsId = useId();
  const [activeTab, setActiveTab] = useState<AccountLegalTab>(initialTab);
  const [confirmDeleteText, setConfirmDeleteText] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [clearMessage, setClearMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [plan, setPlan] = useState<MonthlyPlanInfo | null>(null);

  useEffect(() => {
    if (STORE_BUILD || !user) {
      setPlan(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const res = await fetch(resolveApiUrl('/api/upload/quota'), { headers: await getFirebaseAuthHeaders() });
      const data = (await res.json()) as { monthlyPlan?: MonthlyPlanInfo };
      if (!cancelled) setPlan(data.monthlyPlan ?? null);
    })().catch(() => {
      // The upload window shows the plan too
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleClearLocal = async () => {
    setClearMessage(t('Clearing...'));
    try {
      await onClearLocalProfileData();
      setClearMessage(t('This device is cleared.'));
    } catch (err) {
      setClearMessage(err instanceof Error ? err.message : t('This device could not be cleared. Try again.'));
    }
  };

  const handleConfirmDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (confirmDeleteText.trim().toUpperCase() !== 'DELETE') {
      setErrorMessage(t('Type DELETE in capital letters to confirm permanent account deletion.'));
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setDeleting(true);
    try {
      await onDeleteAccountAndCloudData();
      setShowDeleteConfirm(false);
      setConfirmDeleteText('');
      setStatusMessage(t('Your account and all its data, online and on this device, have been deleted for good.'));
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : t('Unable to complete account deletion. Please sign in again and retry.')
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Sheet bar label={t('Account')} testId="account-legal-modal" busy={deleting} onClose={onClose}>
        {/* Tab Bar */}
        <TabList
          aria-label={t('Account and legal sections')}
          className="flex flex-wrap border-b gap-1.5"
          style={{ borderColor: 'var(--reader-border)' }}
        >
          {(
            [
              { id: 'account', label: t('Profile'), icon: UserCircle2 },
              { id: 'privacy', label: t('Privacy'), icon: Shield },
              { id: 'terms', label: t('Terms'), icon: FileText },
              { id: 'acknowledgements', label: t('Acknowledgements'), icon: BookOpen },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <Tab
                key={tab.id}
                type="button"
                selected={active}
                id={`${tabsId}-${tab.id}`}
                aria-controls={active ? `${tabsId}-content` : undefined}
                data-testid={`account-legal-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className="flex-1 min-h-[48px] px-2 text-sm font-bold border-b-2 inline-flex items-center justify-center gap-1.5 en:whitespace-nowrap"
                style={{
                  borderBottomColor: active ? 'var(--reader-accent)' : 'transparent',
                  color: active ? 'var(--reader-text)' : 'var(--reader-text-muted)',
                }}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </Tab>
            );
          })}
        </TabList>

        <div className="space-y-5 text-sm leading-relaxed" role="tabpanel" tabIndex={0} id={`${tabsId}-content`} aria-labelledby={`${tabsId}-${activeTab}`}>
          {activeTab === 'account' && (
            <div className="space-y-5">
              {/* Active Profile Summary */}
              <div
                className="rounded-2xl border p-4 space-y-3"
                style={{
                  borderColor: 'var(--reader-border)',
                  backgroundColor: 'var(--reader-surface)',
                }}
              >
                <div className="flex items-center gap-3">
                  {user?.photoURL && (
                    <img
                      src={user.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 rounded-full object-cover shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-lg font-bold break-words">{user ? user.displayName || t('Signed in') : t('Not signed in')}</div>
                    <div className="text-sm break-words" style={{ color: 'var(--reader-text-muted)' }}>
                      {user ? user.email || t('Profile ID: {activeProfileId}', { activeProfileId }) : t('Everything is saved only on this device')}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2.5 pt-1">
                  {!user && (
                    <Button type="button" onClick={onSignIn} variant="primary">
                      <LogIn aria-hidden="true" />
                      {t('Sign in with Google')}
                    </Button>
                  )}

                  <ConfirmButton
                    icon={Trash2}
                    label={t('Clear this device')}
                    question={
                      user
                        ? STORE_BUILD
                          ? t('Remove the comics and copies saved on this device? What is in your account stays.')
                          : t('Remove the copies saved on this device? What is in your account stays.')
                        : t('Remove the comics, saved words, favourites and settings from this device? This cannot be undone.')
                    }
                    yes={t('Clear')}
                    testId="clear-local-profile-btn"
                    disabled={clearMessage === t('Clearing...') || deleting}
                    onConfirm={() => void handleClearLocal()}
                  />
                </div>
                <p role="status" data-testid="clear-local-status" className="text-base font-bold">
                  {t(clearMessage ?? '')}
                </p>
              </div>

              {plan?.current && (
                <div
                  className="rounded-2xl border p-4"
                  style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
                >
                  <MonthlyPlan plan={plan.current} credits={plan.credits} onChange={(current) => setPlan({ ...plan, current })} />
                </div>
              )}

              {/* Permanent Account & Cloud Data Deletion (Google Play data deletion requirement) */}
              {user && (
                <div
                  className="rounded-2xl border p-4 space-y-3"
                  style={{
                    borderColor: 'var(--reader-border)',
                    backgroundColor: 'var(--reader-surface)',
                  }}
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <h3 className="text-base font-bold">{t('Delete my account')}</h3>
                      <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                        {t('This deletes your account, settings, reading places, favourites, Language Island words and the comics you uploaded, from our servers and from this device. It cannot be undone.')}
                      </p>
                    </div>
                  </div>

                  {!showDeleteConfirm ? (
                    <Button
                      type="button"
                      onPress={() => {
                        setShowDeleteConfirm(true);
                        setErrorMessage(null);
                      }}
                      data-testid="start-delete-account-btn"
                    >
                      <Trash2 aria-hidden="true" />
                      {t('Delete my account')}
                    </Button>
                  ) : (
                    <form onSubmit={handleConfirmDeleteAccount} className="space-y-3 pt-1">
                      <label htmlFor="confirm-delete-input" className="block text-sm font-bold">
                        {rich('Type <code>DELETE</code> to permanently erase your account:', {
                          code: (inner) => <span className="font-mono-code">{inner}</span>,
                        })}
                      </label>
                      <TextField
                        id="confirm-delete-input"
                        type="text"
                        value={confirmDeleteText}
                        onChange={(e) => setConfirmDeleteText(e.target.value)}
                        placeholder="DELETE"
                        autoComplete="off"
                        className="w-full min-h-[48px] px-3.5 rounded-xl border text-sm font-mono-code"
                        style={{
                          backgroundColor: 'var(--reader-bg)',
                          borderColor: 'var(--reader-text-muted)',
                          color: 'var(--reader-text)',
                        }}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="submit"
                          disabled={deleting}
                          data-testid="confirm-delete-account-btn"
                          variant="primary"
                        >
                          {deleting ? t('Deleting...') : t('Delete my account forever')}
                        </Button>
                        <Button
                          type="button"
                          disabled={deleting}
                          onPress={() => {
                            setShowDeleteConfirm(false);
                            setConfirmDeleteText('');
                          }}
                        >
                          {t('Cancel')}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {statusMessage && (
                <p ref={showMessage} role="status" className="text-base font-bold">
                  {t(statusMessage)}
                </p>
              )}
              {errorMessage && (
                <p ref={showMessage} role="alert" className="text-base font-bold">
                  {t(errorMessage)}
                </p>
              )}
            </div>
          )}

          {activeTab === 'acknowledgements' && <PronunciationAcknowledgements />}

          {STORE_BUILD && activeTab === 'privacy' && <StorePrivacyText />}
          {STORE_BUILD && activeTab === 'terms' && <StoreTermsText />}

          {!STORE_BUILD && activeTab === 'privacy' && (
            <EnglishText label={t('Privacy policy')}>
              <h3 className="text-base font-bold">KanaPanel Privacy Policy, in short</h3>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">Your account</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  When you sign in with Google, we receive your name, email address, profile photo and account ID. Your settings, reading places, bookmarks and saved words are kept in your account, where only you can read them.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">Your comics</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  Comics you upload are kept on our server at unpublished addresses until you delete them in My comics or delete your account. Signed-in readers can find an upload only if “Share with other readers” was ticked. The people who run KanaPanel can open every upload and see who uploaded it, to keep KanaPanel safe and lawful. Pages fetched from a publisher link are cached without your account details.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">Translation, voices and AI</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  When you tap a word, switch on the translation under the comic, ask for speech or convert a comic, those words or pages go to our server and to Google Gemini. In Options you can choose another company or your own computer instead.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">Payments</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  Stripe takes the payment for packs and tips, so we never see your card. We keep which pack was bought and when.
                </p>
              </section>

              {CAN_REPORT && (
                <section className="space-y-1.5">
                  <h4 className="text-sm font-bold">Error reports and usage counts</h4>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                    These are sent only if you say yes, and you can change that in Options at any time. They never contain your comics, their words or your account. PostHog stores them for us in the EU.
                  </p>
                </section>
              )}

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">No ads, no selling</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  KanaPanel has no advertising and never sells your data. You can delete your account and its data at any time under Profile.
                </p>
              </section>

              <p className="text-sm font-bold">
                <a href="/privacy" className="underline">Read the full privacy policy</a>
              </p>
            </EnglishText>
          )}

          {!STORE_BUILD && activeTab === 'terms' && (
            <EnglishText label={t('Terms of service')}>
              <h3 className="text-base font-bold">Terms of Use & Content Notice</h3>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">1. Accessible Reading & Study Tool</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  KanaPanel is an accessibility-focused comic reader and vocabulary study tool with large text, high-contrast themes, translation, audio pronunciation, and personal vocabulary cards.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">2. User-Imported Content, Community Moderation & DMCA</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  You are responsible for ensuring you have the right to import, convert, and share any manga PDFs, images, or files you upload. If you publish an upload to the shared Community Gallery, only your display name, series metadata, and creator credits are shown (never your email address). You may delete your own community uploads at any time, and any signed-in reader can submit a Report / DMCA takedown request directly on a community card for moderator review and removal. Administrators can also open uploads that are not shared, and remove those that break these terms.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">3. Cloud AI Credits & Refunds on Failed Jobs</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  Pre-processed Python uploads are unlimited and free forever. Cloud AI PDF/image processing includes 1 free conversion per account. We are not trying to make money, but we pay for the AI and the server each time a comic is converted. Optional one-time credit packs help pay for that. A tip is optional and adds nothing to your account. If a Cloud AI conversion fails due to a server or OCR error, your credit is automatically refunded to your account balance. If a payment is refunded, or your bank takes it back, the unused credits it paid for are removed.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">4. Service Availability</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  Offline reading of cached chapters and dictionary lookups works locally on your device. Cloud sync, on-demand AI translations, studio voice synthesis, and Cloud AI PDF conversion require an active internet connection.
                </p>
              </section>
            </EnglishText>
          )}
        </div>
    </Sheet>
  );
};
