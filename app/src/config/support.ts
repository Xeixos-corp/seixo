// App Store Review Guideline 1.2 requires "published contact information so
// users can easily reach you" for any app with user-to-user communication —
// see docs/threat-model.md "App Store compliance" section. SettingsScreen.tsx
// and the report-abuse flow in ConversationScreen.tsx both hide their
// contact-dependent UI while this is null instead of shipping a fake
// address; now that a real one exists, both surface it.
export const SUPPORT_CONTACT_EMAIL: string | null = 'seixo.app@proton.me';

// App Store Guideline 5.1.1 and Google Play both require a hosted privacy
// policy URL, linked both in the app and in the respective developer
// console. Source content lives at docs/privacy-policy.md (this repo) and
// is published at seixo.net (repo Xeixos-corp/seixo.net) since 2.2. Up to 2.1
// the app opened xeixos-corp.github.io/Seixo-Legal, always in Portuguese;
// those addresses must keep forwarding for as long as those versions exist.
const PAGES = {
  pt: { privacy: 'privacidade', terms: 'termos', faq: 'perguntas' },
  en: { privacy: 'privacy', terms: 'terms', faq: 'faq' },
  es: { privacy: 'privacidad', terms: 'terminos', faq: 'preguntas' },
};

/** A published page, in the language the app is shown in. */
export function publishedPage(page: 'privacy' | 'terms' | 'faq', language: string): string {
  const lang = language === 'pt' || language === 'es' ? language : 'en';
  return `https://seixo.net/${PAGES[lang][page]}`;
}

// Terms of use, published beside the privacy policy with the source at
// docs/terms-of-use.md. TermsGate asks for acceptance once
// per version: raise TERMS_VERSION when the terms change significantly and
// every device asks again.
export const TERMS_VERSION = 2;

// The frequently asked questions (publishedPage('faq')) are published beside
// the privacy policy and the terms with the source at docs/faq.md. Also the
// answer to App Store Connect's mandatory "Support URL" field, which is why
// it exists as a page rather than only as an email address.
//
// Deliberately small, and deliberately only the questions that cannot be
// answered inside the app at the moment they come up -- what an account is
// without a phone number, what happens when a phone is lost, what the server
// can see. Anything explainable in place belongs in place; a growing FAQ is
// where documentation goes to rot.

// The automatic demo account (supabase/migrations/0032_demo_account.sql): an
// ordinary account whose replies come from the server, so someone with nobody
// to invite yet -- App Review, above all -- can see the filter, photos,
// reporting and blocking work. Offered only on the empty conversation list.
// Unlike any person, it is read by our server; the app says so before
// starting it, and the privacy policy says so too.
export const DEMO_ACCOUNT_ID = '72e983a1-ea2b-474a-a416-08c178f2bb7f';

/**
 * Seixo is licensed under the AGPL-3.0, because it includes libsignal, which
 * is (see LICENSE and the README's License section). The licence asks that
 * the app show it and point to the complete source: OpenSourceScreen.tsx.
 */
export const SOURCE_CODE_URL = 'https://github.com/Xeixos-corp/seixo';
export const LICENSE_URL = 'https://github.com/Xeixos-corp/seixo/blob/main/LICENSE';
export const LIBSIGNAL_URL = 'https://github.com/signalapp/libsignal';
