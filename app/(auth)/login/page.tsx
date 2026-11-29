"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "../actions";
import Link from "next/link";
import { useLanguage } from "@/lib/i18n/LanguageContext";
import { LanguageToggle } from "@/lib/i18n/LanguageToggle";
import { BrandMark } from "@/components/BrandMark";
import { createClient } from "@/lib/supabase/client";
import { safeNextPath, POST_LOGIN_COOKIE } from "@/lib/safeRedirect";
import { isNewUserRejected } from "@/lib/registrationErrors";

function GoogleIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg className="animate-spin h-4 w-4 text-white inline-block me-2" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
    </svg>
  );
}

export default function LoginPage() {
  const { t } = useLanguage();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Where to go after signing in (set by the middleware when a link needed a login).
  const [next, setNext] = useState<string | null>(null);
  // Shown after a password was just changed (?reset=1).
  const [notice, setNotice] = useState<string | null>(null);

  // Surface an error passed back from the OAuth callback (?error=...).
  useEffect(() => {
    const err = new URLSearchParams(window.location.search).get("error");
    if (err) setError(isNewUserRejected(err) ? t("auth.register.cannotRegister") : err);
    if (new URLSearchParams(window.location.search).get("reset") === "1") setNotice(t("auth.login.resetDone"));
    setNext(safeNextPath(new URLSearchParams(window.location.search).get("next")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const formData = new FormData(e.currentTarget);
    const result = await signIn(formData);
    // Signed up by email but never entered the emailed code: send a fresh code and ask for it.
    if (result && "needsVerification" in result && result.needsVerification) {
      router.push(`/register/verify?resend=1&email=${encodeURIComponent(result.email)}`);
      return;
    }
    if (result?.error) {
      setError(result.error);
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setLoading(true);
    setError(null);
    // The Google round trip can't carry a query string safely (the redirect URL must
    // match the allow-list exactly), so remember the destination for 10 minutes instead.
    if (next) document.cookie = `${POST_LOGIN_COOKIE}=${encodeURIComponent(next)}; path=/; max-age=600; samesite=lax`;
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    // On success the browser navigates to Google, so we only land here on error.
    if (error) {
      setError(error.message);
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-white px-7 py-8">
      {loading && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-white/80 backdrop-blur-sm">
          <svg className="animate-spin h-10 w-10 text-blue-600 mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
          <p className="text-sm font-medium text-gray-600">{t("auth.login.signingIn")}</p>
        </div>
      )}
      <div className="w-full max-w-sm">
        <div className="flex items-center justify-between mb-9">
          <BrandMark />
          <LanguageToggle />
        </div>
        <h1 className="text-[26px] leading-tight font-bold text-gray-900 mb-0.5">{t("auth.login.title")}</h1>
        <p className="text-[15.5px] text-gray-500 mb-6">{t("auth.login.subtitle")}</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {next && <input type="hidden" name="next" value={next} />}
          <div>
            <label htmlFor="email" className="block text-[14.5px] font-semibold text-gray-900 mb-1">
            {t("auth.login.email")}
            </label>
            <input
              id="email"
              type="email"
              name="email"
              autoComplete="email"
              required
              className="w-full h-12 border border-gray-300 rounded-xl px-3.5 text-base focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label htmlFor="password" className="block text-[14.5px] font-semibold text-gray-900 mb-1">
              {t("auth.login.password")}
            </label>
            <input
              id="password"
              type="password"
              name="password"
              autoComplete="current-password"
              required
              className="w-full h-12 border border-gray-300 rounded-xl px-3.5 text-base focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <p className="text-end -mt-2">
            <Link href="/forgot-password" className="text-[13.5px] text-blue-700 underline underline-offset-2">{t("auth.login.forgot")}</Link>
          </p>

          {notice && !error && (
            <p className="text-sm text-green-700 bg-green-50 rounded-xl px-3 py-2">{notice}</p>
          )}

          {error && (
            <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-[50px] bg-blue-600 text-white rounded-xl text-[16.5px] font-bold hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center justify-center"
          >
            {loading ? <><Spinner />{t("auth.login.signingIn")}</> : t("auth.login.signIn")}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <span className="h-px flex-1 bg-gray-200" />
          <span className="text-[13px] text-gray-500">{t("auth.login.or")}</span>
          <span className="h-px flex-1 bg-gray-200" />
        </div>

        <button
          type="button"
          onClick={handleGoogle}
          disabled={loading}
          className="w-full h-[50px] flex items-center justify-center gap-3 border border-field bg-white rounded-xl text-base font-bold text-gray-900 hover:bg-gray-100 disabled:opacity-50 transition-colors"
        >
          <GoogleIcon />
          {t("auth.login.google")}
        </button>

        <p className="mt-5 text-[15px] text-center text-gray-700">
          {t("auth.login.noAccount")}{" "}
          <Link href="/register" className="font-bold text-blue-700 underline underline-offset-2">
            {t("auth.login.register")}
          </Link>
        </p>
        <p className="mt-3.5 flex justify-center gap-4 text-[13px] text-gray-500">
          <Link href="/terms" className="hover:underline">{t("legal.termsTitle")}</Link>
          <Link href="/privacy" className="hover:underline">{t("legal.privacyTitle")}</Link>
        </p>
      </div>
    </div>
  );
}
