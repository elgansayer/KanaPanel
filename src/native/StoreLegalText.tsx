import React from 'react';
import { hasPlayBilling } from './playBilling';
import { HOSTED_DELETION_URL, HOSTED_PRIVACY_URL, SUPPORT_EMAIL } from './storeBuild';
import { EnglishText } from '../i18n/EnglishText';
import { t } from '../i18n/messages';
import { CAN_REPORT } from '../utils/improve';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-1.5">
    <h4 className="text-base font-bold">{title}</h4>
    <div className="text-sm leading-relaxed space-y-1.5">{children}</div>
  </section>
);

const Link: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="underline font-bold">
    {children}
  </a>
);

export const StorePrivacyText: React.FC = () => (
  <EnglishText label={t('Privacy policy')}>
    <h3 className="text-lg font-bold">Privacy</h3>
    <Section title="Without an account">
      <p>Your comics, settings, bookmarks and saved words stay on this device.</p>
    </Section>
    <Section title="When you sign in with Google">
      <p>
        We receive your name, email address, profile photo and account ID. Your settings, reading progress, bookmarks and saved words sync to your private account. Comics you add here stay on this device. Your own comics already in your account can be read here too.
      </p>
    </Section>
    <Section title="AI features">
      <p>
        When you ask KanaPanel for a translation, a voice or AI reading, that text or those pages go to the KanaPanel server and to Google Gemini. AI-read pages are saved to this device, then deleted from the server. In Options you can choose your phone, another company or your own computer instead.
      </p>
    </Section>
    {CAN_REPORT && (
      <Section title="Error reports and usage counts">
        <p>
          These are sent only if you say yes, and you can change that in Options at any time. They never contain your comics, their words or your account. PostHog stores them for us in the EU.
        </p>
      </Section>
    )}
    <Section title="No ads, no selling">
      <p>KanaPanel has no advertising and never sells your data.</p>
    </Section>
    {hasPlayBilling && (
      <Section title="Buying AI conversions">
        <p>
          Packs are optional. Google Play takes the payment, so we never see your card. We keep which pack you bought and when, with a code made from your account.
        </p>
      </Section>
    )}
    <p className="text-sm">
      <Link href={HOSTED_PRIVACY_URL}>Read the full privacy policy</Link>
      {' · '}
      <Link href={HOSTED_DELETION_URL}>Delete your account</Link>
    </p>
    <p className="text-sm">
      Questions: <Link href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</Link>
    </p>
  </EnglishText>
);

export const StoreTermsText: React.FC = () => (
  <EnglishText label={t('Terms of use')}>
    <h3 className="text-lg font-bold">Terms of use</h3>
    <Section title="Your comics">
      <p>Only add comics you own or have permission to use. They are never shared with other people.</p>
    </Section>
    <Section title="Age">
      <p>KanaPanel is for people aged 18 and over, because the AI services it uses ask for that.</p>
    </Section>
    <Section title="AI results">
      <p>
        AI can misread or mistranslate. Use the Report button (a flag) under a translation to tell us about an offensive or wrong one.
      </p>
    </Section>
    <Section title="AI allowance">
      <p>
        Each account can convert a small number of comics with AI for free. A failed conversion does not count. We are not trying to make money, but we pay for the AI and the server each time a comic is converted.
      </p>
      {hasPlayBilling && (
        <p>
          Packs bought with Google Play add conversions to your account. They do not run out with time. Google Play handles refunds, and a refund takes back the conversions that you have not used.
        </p>
      )}
    </Section>
    <Section title="Availability">
      <p>KanaPanel is an independent open-source project, provided as is.</p>
    </Section>
  </EnglishText>
);
