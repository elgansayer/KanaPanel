import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Cloud,
  FileText,
  GitBranch,
  LogIn,
  LogOut,
  Shield,
  Terminal,
  Trash2,
  UserCircle2,
} from 'lucide-react';

import { StorePrivacyText, StoreTermsText } from '../native/StoreLegalText';
import { STORE_BUILD } from '../native/storeBuild';
import { ConfirmButton } from './ConfirmButton';
import { Sheet } from './Sheet';

export type AccountLegalTab = 'account' | 'privacy' | 'terms';

interface AccountLegalModalProps {
  initialTab?: AccountLegalTab;
  user: User | null;
  activeProfileId: string;
  onSignIn: () => void;
  onSignOut: () => void;
  onClearLocalProfileData: () => Promise<void> | void;
  onDeleteAccountAndCloudData: () => Promise<void>;
  /** Absent in the phone app, which has no pipeline guide. */
  onOpenPipelineGuide?: () => void;
  onClose: () => void;
}

/** The page is longer than a phone screen, so bring a new message to the reader. */
const showMessage = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' });

export const AccountLegalModal: React.FC<AccountLegalModalProps> = ({
  initialTab = 'account',
  user,
  activeProfileId,
  onSignIn,
  onSignOut,
  onClearLocalProfileData,
  onDeleteAccountAndCloudData,
  onOpenPipelineGuide,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<AccountLegalTab>(initialTab);
  const [confirmDeleteText, setConfirmDeleteText] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [clearMessage, setClearMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleClearLocal = async () => {
    setClearMessage('Clearing...');
    try {
      await onClearLocalProfileData();
      setClearMessage('This device is cleared.');
    } catch (err) {
      setClearMessage(err instanceof Error ? err.message : 'This device could not be cleared. Try again.');
    }
  };

  const handleConfirmDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (confirmDeleteText.trim().toUpperCase() !== 'DELETE') {
      setErrorMessage('Type DELETE in capital letters to confirm permanent account deletion.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setDeleting(true);
    try {
      await onDeleteAccountAndCloudData();
      setShowDeleteConfirm(false);
      setConfirmDeleteText('');
      setStatusMessage('Your account and all associated cloud and local profile data have been permanently deleted.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to complete account deletion. Please sign in again and retry.'
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Sheet bar label="Account" testId="account-legal-modal" busy={deleting} onClose={onClose}>
        {/* Tab Bar */}
        <div
          role="tablist"
          aria-label="Account and legal sections"
          className="flex flex-wrap border-b gap-1.5"
          style={{ borderColor: 'var(--reader-border)' }}
        >
          {(
            [
              { id: 'account', label: 'Profile', icon: UserCircle2 },
              { id: 'privacy', label: 'Privacy', icon: Shield },
              { id: 'terms', label: 'Terms', icon: FileText },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`account-legal-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className="flex-1 min-h-[48px] px-2 text-sm font-bold border-b-2 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                style={{
                  borderBottomColor: active ? 'var(--reader-accent)' : 'transparent',
                  color: active ? 'var(--reader-text)' : 'var(--reader-text-muted)',
                }}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="space-y-5 text-sm leading-relaxed">
          {activeTab === 'account' && (
            <div className="space-y-5" role="tabpanel" aria-label="Profile settings">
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
                    <div className="text-lg font-bold break-words">{user ? user.displayName || 'Signed in' : 'Not signed in'}</div>
                    <div className="text-sm break-words" style={{ color: 'var(--reader-text-muted)' }}>
                      {user ? user.email || `Profile ID: ${activeProfileId}` : 'Everything is saved only on this device'}
                    </div>
                  </div>
                </div>
                {user && (
                  <p className="text-sm leading-relaxed inline-flex items-center gap-2" style={{ color: 'var(--reader-text-muted)' }}>
                    <Cloud className="w-5 h-5 shrink-0" aria-hidden="true" />
                    Your place, bookmarks, saved words and settings are kept in your account.
                  </p>
                )}

                <div className="flex flex-wrap gap-2.5 pt-1">
                  {user ? (
                    <button
                      type="button"
                      onClick={() => {
                        onSignOut();
                      }}
                      className="min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center gap-2"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-bg)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="min-h-[48px] px-4 rounded-xl text-sm font-bold inline-flex items-center gap-2"
                      style={{
                        backgroundColor: 'var(--reader-accent)',
                        color: 'var(--reader-accent-fg)',
                      }}
                    >
                      <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Sign in with Google</span>
                    </button>
                  )}

                  <ConfirmButton
                    icon={Trash2}
                    label="Clear this device"
                    question={
                      user
                        ? `Remove the ${STORE_BUILD ? 'comics and copies' : 'copies'} saved on this device? What is in your account stays.`
                        : 'Remove the comics, saved words, bookmarks and settings from this device? This cannot be undone.'
                    }
                    yes="Clear"
                    testId="clear-local-profile-btn"
                    disabled={clearMessage === 'Clearing...' || deleting}
                    onConfirm={() => void handleClearLocal()}
                  />
                </div>
                <p role="status" data-testid="clear-local-status" className="text-base font-bold">
                  {clearMessage}
                </p>
              </div>

              {onOpenPipelineGuide && (
                <nav aria-label="Help" className="grid sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="open-pipeline-guide"
                    onClick={onOpenPipelineGuide}
                    className="min-h-[52px] px-4 rounded-xl border text-base font-bold inline-flex items-center gap-2.5 text-left"
                    style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
                  >
                    <Terminal className="w-5 h-5 shrink-0" aria-hidden="true" />
                    Make comics on a computer
                  </button>
                  <a
                    href="https://github.com/elgansayer/KanaPanel"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[52px] px-4 rounded-xl border text-base font-bold inline-flex items-center gap-2.5"
                    style={{ borderColor: 'var(--reader-border)', backgroundColor: 'var(--reader-surface)' }}
                  >
                    <GitBranch className="w-5 h-5 shrink-0" aria-hidden="true" />
                    Source code on GitHub
                  </a>
                </nav>
              )}

              {/* Permanent Account & Cloud Data Deletion (App Store Requirement 5.1.1(v)) */}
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
                      <h3 className="text-sm font-bold">Delete Account &amp; All Cloud Data</h3>
                      <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                        Permanently removes your KanaPanel account, display settings, reading progress,
                        bookmarks, Language Island cards, and private uploaded comics from our servers and this device.
                        This action cannot be undone.
                      </p>
                    </div>
                  </div>

                  {!showDeleteConfirm ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteConfirm(true);
                        setErrorMessage(null);
                      }}
                      data-testid="start-delete-account-btn"
                      className="min-h-[48px] px-4 rounded-xl border text-sm font-bold inline-flex items-center gap-2"
                      style={{
                        borderColor: 'var(--reader-border)',
                        backgroundColor: 'var(--reader-bg)',
                        color: 'var(--reader-text)',
                      }}
                    >
                      <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Delete My Account</span>
                    </button>
                  ) : (
                    <form onSubmit={handleConfirmDeleteAccount} className="space-y-3 pt-1">
                      <label htmlFor="confirm-delete-input" className="block text-sm font-bold">
                        Type <span className="font-mono-code">DELETE</span> to permanently erase your account:
                      </label>
                      <input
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
                        <button
                          type="submit"
                          disabled={deleting}
                          data-testid="confirm-delete-account-btn"
                          className="min-h-[48px] px-4 rounded-xl font-bold text-sm disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--reader-accent)',
                            color: 'var(--reader-accent-fg)',
                          }}
                        >
                          {deleting ? 'Deleting Account...' : 'Permanently Delete Account'}
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => {
                            setShowDeleteConfirm(false);
                            setConfirmDeleteText('');
                          }}
                          className="min-h-[48px] px-4 rounded-xl border font-bold text-sm"
                          style={{
                            borderColor: 'var(--reader-border)',
                            backgroundColor: 'var(--reader-bg)',
                            color: 'var(--reader-text)',
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {statusMessage && (
                <p ref={showMessage} role="status" className="text-base font-bold">
                  {statusMessage}
                </p>
              )}
              {errorMessage && (
                <p ref={showMessage} role="alert" className="text-base font-bold">
                  {errorMessage}
                </p>
              )}
            </div>
          )}

          {STORE_BUILD && activeTab === 'privacy' && <StorePrivacyText />}
          {STORE_BUILD && activeTab === 'terms' && <StoreTermsText />}

          {!STORE_BUILD && activeTab === 'privacy' && (
            <div className="space-y-4" role="tabpanel" aria-label="Privacy policy">
              <h3 className="text-base font-bold">KanaPanel Privacy Policy</h3>
              <p className="text-sm" style={{ color: 'var(--reader-text-muted)' }}>
                Effective Date: December 2026
              </p>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">1. Data We Collect &amp; Per-Profile Isolation</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  You can use KanaPanel without an account in Guest mode, where all reading settings, bookmarks,
                  reading progress, and Language Island vocabulary remain strictly on your device. If you choose to
                  sign in, we store your display name, optional profile photo URL, and personal reader data under a
                  private user-scoped database path accessible only by your authenticated profile.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">2. On-Demand Translation &amp; Speech Processing</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  When you tap an uncached Japanese word or request Japanese speech playback, only the selected word
                  or dialogue text is sent to our backend service for translation or audio synthesis. Common word
                  translations and pronunciation audio are cached to minimize repeat requests and work offline. No
                  personal profile identifiers are attached to dictionary or audio lookups.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">3. Cloud AI Credits &amp; Payment Processing</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  Every account includes 1 free Cloud AI conversion, and unlimited pre-processed
                  Python uploads for free. If you optionally purchase a Cloud AI credit pack (+2, +5, +10, or +20
                  comics) to help cover server and AI costs, payment is processed exclusively by Google Play Billing
                  (on Android) or Stripe (on web). KanaPanel never sees or stores your payment card numbers — we only
                  record a verified transaction ID and your updated credit balance.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">Uploaded and Linked Comics</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  Comics you upload are kept on our server at unpublished addresses until you delete them in My comics
                  or delete your account. Pages fetched from a publisher link are cached without your account details.
                  Read the <a href="/privacy" className="underline">full privacy policy</a>.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">4. No Ads, No Data Selling &amp; Deletion Rights</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  KanaPanel does not sell personal information, display third-party behavioral advertising, or track
                  you across other apps or websites. You may clear your local device cache or permanently delete your
                  signed-in account and all synced cloud data at any time from the Profile tab of this dialog.
                </p>
              </section>
            </div>
          )}

          {!STORE_BUILD && activeTab === 'terms' && (
            <div className="space-y-4" role="tabpanel" aria-label="Terms of service">
              <h3 className="text-base font-bold">Terms of Use &amp; Content Notice</h3>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">1. Accessible Reading &amp; Study Tool</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  KanaPanel is an accessibility-focused Japanese reading and vocabulary study reader featuring spaced
                  kana typography, high-contrast themes, audio pronunciation, and personal vocabulary cards.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">2. User-Imported Content, Community Moderation &amp; DMCA</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  You are responsible for ensuring you have the right to import, convert, and share any manga PDFs,
                  images, or files you upload. If you publish an upload to the shared Community Gallery, only your
                  display name, series metadata, and creator credits are shown (never your email address). You may
                  delete your own community uploads at any time, and any signed-in reader can submit a Report / DMCA
                  takedown request directly on a community card for moderator review and removal.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">3. Cloud AI Credits &amp; Refunds on Failed Jobs</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  Pre-processed Python uploads are unlimited and free forever. Cloud AI PDF/image processing includes
                  1 free conversion per account, with optional one-time credit packs strictly to cover server and AI
                  processing costs. If a Cloud AI conversion fails due to a server or OCR error, your credit is
                  automatically refunded to your account balance.
                </p>
              </section>

              <section className="space-y-1.5">
                <h4 className="text-sm font-bold">4. Service Availability</h4>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--reader-text-muted)' }}>
                  Offline reading of cached chapters and dictionary lookups works locally on your device. Cloud sync,
                  on-demand AI translations, studio voice synthesis, and Cloud AI PDF conversion require an active
                  internet connection.
                </p>
              </section>
            </div>
          )}
        </div>
    </Sheet>
  );
};
