import { openWebPage } from '../components/WebPageHost';

/**
 * Wayraa's Privacy Policy and Terms of Use live on the website (one copy for
 * the app, the website, Google's sign-in screen and the store listings). The
 * app shows them as its own pages (WebPageHost): our header and back arrow,
 * the website's text without its navbar and footer.
 */
export const PRIVACY_URL = 'https://wayraa.com/privacy';
export const TERMS_URL = 'https://wayraa.com/terms';

export function openLegalPage(url, title) {
  openWebPage({ url, title });
}

export const ABOUT_URL = 'https://wayraa.com/about';
export const DOWNLOAD_URL = 'https://wayraa.com/download';
export const SUPPORT_EMAIL = 'support@wayraa.com';

export const openPrivacyPolicy = () => openLegalPage(PRIVACY_URL, 'Privacy policy');
/** The story behind Wayraa (the website's About page). */
export const openAbout = () => openLegalPage(ABOUT_URL, 'About Wayraa');
export const openTerms = () => openLegalPage(TERMS_URL, 'Terms of use');

/** What's welcome in Community, and how reporting and blocking work. */
export const GUIDELINES_URL = 'https://wayraa.com/community-guidelines';
export const openCommunityGuidelines = () => openLegalPage(GUIDELINES_URL, 'Community guidelines');
