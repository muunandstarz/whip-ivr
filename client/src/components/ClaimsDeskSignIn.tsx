import React from "react";
import { ArrowUpRight, BookOpen, FileText, Phone, Sparkles } from "lucide-react";
import { ClaimsDeskBrand } from "./ClaimsDeskBrand";
import { ClaimsDeskInstall } from "./ClaimsDeskInstall";
import "./ClaimsDeskSignIn.css";

type ClaimsDeskSignInProps = { loginUrl: string; error?: string };

const GOOGLE_SIGN_IN_ERRORS: Readonly<Record<string, string>> = {
  invalid: "This sign-in attempt expired or could not be verified. Start a new sign-in.",
  denied: "Google sign-in was not completed. Try again with your Whip work account.",
  account_conflict: "Your Google work account matches more than one Claims Desk account. Ask your administrator to confirm which account to use.",
  not_authorized: "Your Google work account does not have active Claims Desk access. Ask your administrator to check your access.",
  unavailable: "Google sign-in is temporarily unavailable. Please try again.",
};

/** Only server-owned fixed status codes become public recovery text. */
export function getClaimsGoogleError(search: string): string | undefined {
  const errors = new URLSearchParams(search).getAll("claimsGoogleError");
  return errors.length === 1 && Object.hasOwn(GOOGLE_SIGN_IN_ERRORS, errors[0])
    ? GOOGLE_SIGN_IN_ERRORS[errors[0]]
    : undefined;
}

/** Public presentation only. Account identity and Claims admission stay server-owned. */
export function ClaimsDeskSignIn({ loginUrl, error }: ClaimsDeskSignInProps) {
  return (
    <main className="claims-signin" aria-labelledby="claims-signin-title">
      <header className="claims-signin__header">
        <div className="claims-signin__brand" aria-label="Claims Desk by Whip">
          <ClaimsDeskBrand className="claims-signin__logo" contrastSurface />
        </div>
        <span className="claims-signin__header-note">A little clarity for your workday.</span>
      </header>
      <div className="claims-signin__content">
        <section className="claims-signin__intro" aria-labelledby="claims-signin-intro">
          <p className="claims-signin__eyebrow"><Sparkles size={15} aria-hidden="true" /> YOUR WORKDAY, CONNECTED</p>
          <h2 id="claims-signin-intro">Claims Desk.<br />Built to move <span>claims forward.</span></h2>
          <p className="claims-signin__description">Your calls, claim tools, and team knowledge.<br className="claims-signin__desktop-break" /> Together in one thoughtful workspace.</p>
          <ul className="claims-signin__features" aria-label="Inside Claims Desk">
            <li><span className="claims-signin__feature-icon claims-signin__feature-icon--blue"><Phone size={20} aria-hidden="true" /></span><span><strong>Keep the conversation moving</strong><span>Calls, intake, and follow-ups.</span></span></li>
            <li><span className="claims-signin__feature-icon claims-signin__feature-icon--violet"><FileText size={20} aria-hidden="true" /></span><span><strong>The right tools, within reach</strong><span>Documents, calculators, and claim resources.</span></span></li>
            <li><span className="claims-signin__feature-icon claims-signin__feature-icon--mint"><BookOpen size={20} aria-hidden="true" /></span><span><strong>A little support goes a long way</strong><span>Team knowledge and Claims Academy.</span></span></li>
          </ul>
          <p className="claims-signin__closing">Built for the people behind every claim.</p>
        </section>
        <section className="claims-signin__card" aria-labelledby="claims-signin-title">
          <div className="claims-signin__welcome-mark" aria-hidden="true"><ArrowUpRight size={26} /></div>
          <p className="claims-signin__card-eyebrow">WELCOME TO YOUR DESK</p>
          <h1 id="claims-signin-title">Sign in to continue</h1>
          <p className="claims-signin__card-description">Pick up where you left off.<br />Use your Whip Google work account to get started.</p>
          {error && <p role="alert" className="claims-signin__error">{error}</p>}
          <a className="claims-signin__google" href={loginUrl} target="_blank" rel="noopener noreferrer" aria-label="Sign in with Google" aria-describedby="claims-signin-account-help">
            <img src="/google-signin-light.png" width="360" height="80" alt="" />
          </a>
          <p id="claims-signin-account-help" className="claims-signin__account-help">Use your @drivewhip.com or @drivewhip.page account.</p>
          <p className="claims-signin__help">Need Claims access? Contact your administrator.</p>
          <ClaimsDeskInstall className="claims-signin__install" />
        </section>
      </div>
      <footer className="claims-signin__footer"><span>Claims Desk · by Whip</span><span>One workspace. A more connected team.</span></footer>
    </main>
  );
}
