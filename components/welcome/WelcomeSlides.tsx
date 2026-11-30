"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { CalendarArt, ProfilesArt } from "@/components/welcome/WelcomeArt";
import { useLanguage } from "@/lib/i18n/LanguageContext";
import { LanguageToggle } from "@/lib/i18n/LanguageToggle";

const COUNT = 3;

// The three screens that introduce Cindy to someone who is not signed in. They swipe sideways (or
// tap a dot); the buttons stay put underneath: Get started / Let's start! → sign-up, Sign in → login,
// and on a phone that can install the app, a small "Install the app" link.
export default function WelcomeSlides({ showInstall, onInstall }: { showInstall: boolean; onInstall: () => void }) {
  const { t, lang } = useLanguage();
  const rtl = lang === "he";
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  indexRef.current = index;

  const scrollToSlide = (i: number, behavior: ScrollBehavior) => {
    const el = track.current;
    // in right-to-left the track scrolls towards negative values
    const sign = document.documentElement.dir === "rtl" ? -1 : 1;
    el?.scrollTo?.({ left: sign * i * el.clientWidth, behavior });
  };

  // Switching language flips the direction; stay on the same screen. (Next frame: the page's
  // direction is set just after this.)
  useEffect(() => {
    const frame = requestAnimationFrame(() => scrollToSlide(indexRef.current, "auto"));
    return () => cancelAnimationFrame(frame);
  }, [lang]);

  const onScroll = () => {
    const el = track.current;
    if (!el || !el.clientWidth) return;
    setIndex(Math.min(COUNT - 1, Math.round(Math.abs(el.scrollLeft) / el.clientWidth)));
  };

  const slide = "flex w-full shrink-0 snap-center snap-always flex-col overflow-y-auto px-5";
  const title = "text-balance text-[26px] font-bold leading-tight tracking-tight text-gray-900";
  const body = "mt-2 text-[15px] leading-snug text-gray-700";
  const art = "relative min-h-[190px] flex-1 mb-3";

  return (
    <div className="cindy-rise fixed inset-0 bg-cream pb-[var(--sab)]">
      <div className="mx-auto flex h-full w-full max-w-md flex-col">
        <header className="flex shrink-0 items-center justify-between px-5 pt-4">
          <BrandLogo size="lg" />
          <LanguageToggle />
        </header>

        <div
          ref={track}
          onScroll={onScroll}
          className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <section className={slide} aria-label={t("welcome.screenOf", { n: 1 })}>
            <div className={art}>
              <ProfilesArt t={t} rtl={rtl} />
            </div>
            <h1 className={title}>{t("welcome.knowTitle")}</h1>
            <p className={body}>{t("welcome.knowBody")}</p>
          </section>

          <section className={slide} aria-label={t("welcome.screenOf", { n: 2 })}>
            <div className={art}>
              <CalendarArt t={t} rtl={rtl} />
            </div>
            <h2 className={title}>{t("welcome.flexTitle")}</h2>
            <p className={body}>{t("welcome.flexBody")}</p>
          </section>

          <section className={`${slide} justify-center`} aria-label={t("welcome.screenOf", { n: 3 })}>
            <h2 className="max-w-[7.2em] text-balance text-[42px] font-bold leading-[1.14] tracking-tight text-gray-900">{t("welcome.stepsTitle")}</h2>
            <p className="mt-8 text-[17px] leading-snug text-gray-700">{t("welcome.stepsBody")}</p>
          </section>
        </div>

        <footer className="shrink-0 px-4 pb-3 text-center">
          <div className="flex justify-center py-2">
            {Array.from({ length: COUNT }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setIndex(i);
                  scrollToSlide(i, "smooth");
                }}
                aria-label={t("welcome.screenOf", { n: i + 1 })}
                aria-current={i === index ? "step" : undefined}
                className="p-1"
              >
                <span className={`block h-[7px] rounded-full transition-all ${i === index ? "w-5 bg-gray-900" : "w-[7px] bg-gray-300"}`} />
              </button>
            ))}
          </div>
          <Link href="/register" className="block w-full rounded-xl bg-blue-600 px-4 py-3.5 text-[17px] font-bold text-white hover:bg-blue-700">
            {index === COUNT - 1 ? t("welcome.letsStart") : t("welcome.getStarted")}
          </Link>
          <Link href="/login" className="mt-1 block py-2.5 text-base font-bold text-gray-900">
            {t("welcome.signIn")}
          </Link>
          {showInstall && (
            <button type="button" onClick={onInstall} className="py-1 text-sm text-gray-700 underline">
              {t("welcome.installLink")}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
