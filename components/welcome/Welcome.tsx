"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import AlreadyInstalledConfirm from "@/components/AlreadyInstalledConfirm";
import InstallGuide from "@/components/InstallGuide";
import WelcomeSlides from "@/components/welcome/WelcomeSlides";
import { useLanguage } from "@/lib/i18n/LanguageContext";
import { LanguageToggle } from "@/lib/i18n/LanguageToggle";
import { markInstalledHere, useInstall, wasInstalledHere } from "@/lib/installState";

// The first screen at the website's address:
//   1. a splash with the logo (public/brand/cindy-open-middle.svg) and the name, on cream,
//   2. for someone not signed in, three screens that introduce Cindy (WelcomeSlides): Get started
//      → sign-up, Sign in → login. NOT remembered: they show again on every visit to the address.
//      On a phone that can install the app there is also an "Install the app" link; once the
//      install steps are done, the person is told to open Cindy from the Home Screen and sign up /
//      log in THERE (on iPhone the installed app keeps its own login, separate from Safari).
// Someone already signed in skips step 2 and goes on to /login, which sends them to their own home.
// For them the splash does NOT fade out: it stays on screen until their own page is ready to
// replace it, so there is never an empty screen in between.
//
// Signed out, the splash stays for a few seconds, then fades out (FADE_MS) before the welcome
// screens appear, so the change of screen is a soft one instead of a jump.
const SPLASH_BROWSER_MS = 4600; // browser: splash, then the welcome screens
const SPLASH_APP_MS = 2900; // installed app: a shorter splash
const SPLASH_SIGNED_IN_MS = 2000; // signed in: when their page starts loading, behind the splash
const FADE_MS = 500;
const PHOTOS = ["/welcome/cleaner-example.jpg", "/welcome/family-example.jpg"];

export default function Welcome({ signedIn = false }: { signedIn?: boolean }) {
  const router = useRouter();
  const { t, lang } = useLanguage();
  const inst = useInstall();
  const [phase, setPhase] = useState<"splash" | "slides" | "installed">("splash");
  const [guide, setGuide] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [leaving, setLeaving] = useState(false); // the splash is fading out

  const { ready, standalone, ios, android, installed } = inst;
  useEffect(() => {
    if (!signedIn && !ready) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    // wait, fade the splash out, then do the next thing
    const after = (wait: number, next: () => void) => {
      timers.push(
        setTimeout(() => {
          setLeaving(true);
          timers.push(setTimeout(next, FADE_MS));
        }, wait),
      );
    };
    if (signedIn) {
      // splash, then /login (which sends a signed-in person to their own home)
      timers.push(setTimeout(() => router.replace("/login"), SPLASH_SIGNED_IN_MS));
    } else {
      // fetch the pictures for the first screen while the splash is up
      PHOTOS.forEach((src) => {
        new window.Image().src = src;
      });
      after(standalone ? SPLASH_APP_MS : SPLASH_BROWSER_MS, () => {
        setPhase("slides");
        setLeaving(false);
      });
    }
    return () => timers.forEach(clearTimeout);
  }, [signedIn, ready, standalone, router]);

  // The browser told us the install really happened (Android/Chrome).
  useEffect(() => {
    if (installed) setPhase("installed");
  }, [installed]);

  const continueOnline = () => {
    router.push("/login");
  };

  const install = async () => {
    // already went through the steps on this phone? ask first (see AlreadyInstalledConfirm)
    if (wasInstalledHere()) {
      setConfirm(true);
      return;
    }
    await startInstall();
  };
  const startInstall = async () => {
    if (inst.canPrompt) {
      const outcome = await inst.promptInstall();
      if (outcome === "accepted") setPhase("installed");
      return;
    }
    setGuide(true); // iPhone (and Android without the browser's dialog): the on-screen steps
  };

  return (
    <div className="min-h-screen bg-cream flex flex-col items-center justify-center px-6">
      {phase === "installed" && (
        <div className="absolute top-4 end-4">
          <LanguageToggle />
        </div>
      )}

      {phase === "splash" && (
        <div
          className={`flex flex-col items-center gap-6 transition-all duration-500 ease-out motion-reduce:transition-none ${leaving ? "scale-95 opacity-0" : "scale-100 opacity-100"}`}
          aria-label="Cindy"
        >
          <Image src="/brand/cindy-open-middle.svg" alt="" width={120} height={120} priority className="cindy-pop" />
          <p className="cindy-fade text-[38px] leading-none font-bold tracking-tight text-gray-900">Cindy</p>
        </div>
      )}

      {phase === "slides" && <WelcomeSlides showInstall={(ios || android) && !standalone} onInstall={install} />}

      {phase === "installed" && (
        <div className="cindy-rise w-full max-w-sm text-center">
          <Image src="/brand/cindy-open-middle.svg" alt="" width={80} height={80} priority className="mx-auto mb-7" />
          <h1 className="text-2xl font-bold text-gray-900">{t("welcome.installedTitle")}</h1>
          <p className="mt-3 text-base text-gray-700">{t("welcome.installedBody")}</p>
          <button type="button" onClick={continueOnline} className="mt-8 text-sm text-gray-500 underline">
            {t("welcome.installedOnline")}
          </button>
        </div>
      )}

      {guide && (
        <InstallGuide
          lang={lang === "he" ? "he" : "en"}
          onClose={(finished) => {
            setGuide(false);
            if (finished) {
              markInstalledHere();
              setPhase("installed");
            }
          }}
        />
      )}
      {confirm && (
        <AlreadyInstalledConfirm
          lang={lang === "he" ? "he" : "en"}
          onNo={() => setConfirm(false)}
          onYes={() => {
            setConfirm(false);
            void startInstall();
          }}
        />
      )}
    </div>
  );
}
