import React, { useId } from "react";
import { ArrowUpRight, FileSignature } from "lucide-react";
import { isAvowPrintCompanyHost } from "@/lib/avowCompanyHost";
import { AvowBrand } from "./AvowBrand";
import { CompanyAvowBeta } from "./CompanyAvowBeta";
import "./CompanyAvowIntro.css";

export type CompanyAvowIntroProps = {
  loginUrl: string;
  error?: string | null;
  busy?: boolean;
};

/** Google's official four-color G, kept at its native button-icon proportions. */
function GoogleMark() {
  return (
    <svg
      className="company-avow-intro__google-mark"
      width="18"
      height="18"
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/** Decorative stationery only: no sample company file, recipient, or live status. */
function Stationery() {
  return (
    <div className="company-avow-intro__art" aria-hidden="true">
      <div className="company-avow-intro__arch" />
      <span className="company-avow-intro__spark company-avow-intro__spark--top" />
      <span className="company-avow-intro__spark company-avow-intro__spark--bottom" />
      <div className="company-avow-intro__back-sheet" />
      <div className="company-avow-intro__paper">
        <span className="company-avow-intro__paper-fold" />
        <div className="company-avow-intro__paper-heading">
          <FileSignature size={27} strokeWidth={1.5} />
          <span />
        </div>
        <div className="company-avow-intro__paper-lines">
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
        <div className="company-avow-intro__signature">
          <svg viewBox="0 0 200 65" focusable="false">
            <path d="M12 45c21-35 35-36 29-14-7 26-20 24-10 7C48 9 67 9 60 29c-8 22-11 21-2 12 15-17 16-5 24-12 12-10 5 22 20 5 11-13 14 6 24 0 8-5 7 7 20 1l32-6M41 54l120-8" />
          </svg>
        </div>
        <span className="company-avow-intro__paper-dot" />
      </div>
      <span className="company-avow-intro__paperclip" />
      <div className="company-avow-intro__sticker">
        <FileSignature size={29} strokeWidth={1.5} />
      </div>
      <p className="company-avow-intro__art-note">
        a little room to make it official
      </p>
    </div>
  );
}

export function CompanyAvowIntro({
  loginUrl,
  error = null,
  busy = false,
}: CompanyAvowIntroProps) {
  const companyLoginUrl = isAvowPrintCompanyHost()
    ? "/api/avowprint/google/company-start"
    : loginUrl;
  const id = useId();
  const headingId = `${id}-heading`;
  const accountId = `${id}-account`;
  const accessId = `${id}-access`;
  const errorId = `${id}-error`;
  const statusId = `${id}-status`;
  const descriptionIds = [
    accountId,
    accessId,
    error ? errorId : null,
    busy ? statusId : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="company-avow-intro">
      <div className="company-avow-intro__shell">
        <header className="company-avow-intro__header">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <AvowBrand publicMode />
            <CompanyAvowBeta publicMode />
          </div>
          <span className="company-avow-intro__workspace-label">
            Company workspace
          </span>
        </header>

        <main className="company-avow-intro__hero" aria-labelledby={headingId}>
          <section className="company-avow-intro__copy">
            <p className="company-avow-intro__eyebrow">
              <FileSignature size={16} strokeWidth={1.75} aria-hidden="true" />A
              little less paperwork.
            </p>
            <h1 id={headingId} className="company-avow-intro__heading">
              Big plans.
              <br />
              <span>Neat paperwork.</span>
            </h1>
            <p className="company-avow-intro__description">
              Your company’s documents and signatures, together in AvowPrint. A
              shared space to get the details in order.
            </p>

            <div className="company-avow-intro__signin">
              <a
                className="company-avow-intro__google-link"
                href={busy ? undefined : companyLoginUrl}
                role={busy ? "link" : undefined}
                tabIndex={busy ? -1 : undefined}
                aria-disabled={busy || undefined}
                aria-busy={busy || undefined}
                aria-describedby={descriptionIds}
                onClick={event => {
                  if (busy) event.preventDefault();
                }}
              >
                <GoogleMark />
                <span>Continue with Google</span>
                <ArrowUpRight size={18} strokeWidth={1.75} aria-hidden="true" />
              </a>

              {busy && (
                <p
                  id={statusId}
                  className="company-avow-intro__status"
                  role="status"
                >
                  Preparing Google sign-in…
                </p>
              )}
              {error && (
                <p
                  id={errorId}
                  className="company-avow-intro__error"
                  role="alert"
                >
                  {error}
                </p>
              )}

              <p id={accountId} className="company-avow-intro__account">
                Use your work Google account at
                <br />
                <span>drivewhip.com</span> or <span>drivewhip.page</span>.
              </p>
              <p id={accessId} className="company-avow-intro__invitation">
                Verified company Google accounts are admitted automatically. No
                invitation or administrator approval is needed.
              </p>
            </div>
          </section>

          <Stationery />
        </main>

        <footer className="company-avow-intro__footer">
          <img
            src="/manus-storage/public/whip-official-email_e2c32253.png"
            alt="Whip"
            referrerPolicy="no-referrer"
            draggable={false}
            className="company-avow-intro__whip-logo"
          />
          <span>Made for the Whip team.</span>
        </footer>
      </div>
    </div>
  );
}
