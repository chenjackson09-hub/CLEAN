# To-do list before the pilot — updated 2026-11-24

## Done
- GitHub: pushing works through GitHub Desktop (repo folder `~/Documents/CLEAN`, NOT the old `~/Documents/GitHub/CLEAN`). Live site deploys from `main` on Vercel.
- Auto-refresh every 2 minutes on host and cleaner pages.
- Pushing now works over SSH (I can push when you say so). Migration 0045 applied. All fake hosts/cleaners deleted (only the admin account remains).
- Hebrew pass: "מארח" is the single word for host everywhere; plural/gender/terminology fixes across the app (still needs a native read, see A3).
- Improved host profile: household and cleaning-needs questions, generated "About us" paragraph (EN/HE), Typical needs block, 7-screen host wizard, bell notification asking existing hosts to fill in the new answers.

- Email-code sign-up is LIVE (Supabase Confirm email ON, Gmail SMTP, sender "Cindy") and tested end to end by the owner. Google sign-in tested on the live site. New host flow tested in a browser.
- "Cancel registration" in the sign-up wizards (deletes your own unfinished account, back to /register).
- `scripts/delete-test-users.mjs --only <email>` removes one unfinished account (refuses admins and submitted sign-ups). The unfinished test account taibh050@gmail.com was deleted.
- Forgot password is LIVE and tested by the owner (code by email: /forgot-password → /reset-password; Supabase "Reset password" template shows the code). Issues #8 / #28 can be closed.
- Admin accounts: the owner's own admin is `chenjackson09+admin@gmail.com` (reset codes arrive in the personal inbox), spare admin `cindyclean.noreply@gmail.com`. The old `dror@admin` account (no real inbox, password once shared) was deleted, which also closes the "reset the owner's password" item.
- The three old GitHub Personal Access Tokens were deleted.
- Emails for the core loop (new request, accepted / declined / no answer, account decisions, admin alerts, cancellations), a scheduled housekeeping job (GitHub Actions, every half hour), friendly error pages, "Host" wording in English, app name on the signed-out screens, 8-character minimum password, dead code removed.
- Admin Availability Calendar (2026-11-27): read-only month / day / person views and a "Without upcoming dates" list. Built and tested with made-up data; **still to check:** the owner signed in as admin on the live site, and the Hebrew wording.

## A. Needs you
1. **Turn on the app's emails (built, waiting for you):** in Vercel → the CLEAN project → Settings → Environment Variables add `SMTP_USER` (the Gmail address that sends the codes) and `SMTP_PASS` (a Gmail app password), then push/redeploy. Check by opening `/api/admin/mail-test` while signed in as an admin. This switches on: cancellation emails, new request → cleaner, accepted / declined / no answer → host, account approved / not approved → the person, and admin alerts for new sign-ups and support messages.
3. **Hebrew review:** a native speaker should read all new Hebrew text (host questions, generated paragraph, notifications, the email-code and cancel-registration text, legal pages).
6. **Attach the final agreement** — send the real Terms / Privacy text (lawyer-reviewed) → replace `lib/legal/content.ts` and set `LEGAL_DRAFT = false`.

## B. Not built yet — decide
- **Email sender:** the code emails currently go out through the owner's own Gmail. Before real users: move to a dedicated sender (a Gmail account made for the app, or a domain + Resend). SMS not built (needs Twilio).
- **Areas:** do NOT open the Northern Hula Valley region without an explicit go-ahead.

## C. Open GitHub issues — what they are
Still real:
- #12 Legality of the website — terms/privacy are a DRAFT; a lawyer / Israeli-law check is still needed.
- #11 Translate — Hebrew exists everywhere new; needs native review (A3).
- #41 Gallery on the customer profile too — gallery is off for now (`GALLERY_ENABLED=false`); host home photos exist (private).
- #33 Languages in the filter, #29 Update filter — the browse filters were removed in the one-calendar redesign; decide if wanted.
- #23 "Talked / haven't yet talked" on the cleaner home — not built.
- #20 CLEANER – HOME (2 of 3 sub-issues done) — #23 is the open one.
Probably can be closed: #40 (written reviews exist on both sides), #25 (marked invalid), #1–#4 (old "Foundation / Cleaner domain / Customer domain" epics).

## D. Later features (asked for, NOT started — don't build until the owner says so)
1. **Admin can send a message in the Chat.** An admin should be able to write in the in-app chat (to a host and/or a cleaner). Open questions for when it is picked up: is it a private admin ↔ person thread, or can the admin also join an existing host ↔ cleaner chat (e.g. a dispute)? What does the person see as the sender (e.g. "Cindy team")? Bell notification + email for an admin message? Today a conversation is strictly one (host, cleaner) pair (`conversations unique (host_id, cleaner_id)`, read-only RLS), so this needs a new kind of conversation and new access rules.
2. **A time calculator "on the side".** A small calculator for working out time (e.g. start time + duration = end time, or hours between two times). Open questions: who uses it (admin panel, cleaners, hosts — or inside the chat/booking screens) and where "on the side" means (a side panel on desktop? a floating button on the phone?).
3. **Welcome / onboarding carousel (NEXT thing the owner wants built; draft shown 2026-11-24, nothing built).** Three swipeable screens after the "C" splash, online and in the app, each with the Cindy name, overlapping shapes, a headline, a short line, 3 dots, **Get started** and **Sign in**. Owner's sketch: (1) "Find peace of mind with a trusted cleaner. Know who you are inviting into your home." (2) "Flexibility…" (3) "Find your perfect match! Find who you want to work with, many options, it is a win win situation, on your time." Draft copy for 2 and 3: "Flexibility, on your terms" / "Find your perfect match" (see the draft; Hebrew not written). Open questions for the owner: (a) hosts only, or a separate set for cleaners? (b) it would replace the current "Welcome to Cindy!" install-or-online choice, so where does the install offer go (after sign-up? small card under the buttons?) (c) swipe left/right with the buttons always visible? blue/white placeholder shapes OK until the real logo exists? Get started → `/register`, Sign in → `/login`, shown only to signed-out people.
4. **Phone push notifications (asked for, NOT started).** Today the bell inside the app is the only notification; this would also pop up on the phone when the app is closed. Needs the service worker (also on the "not built" list in E), a table of each person's phone subscriptions, and a hook in `lib/notifications.ts` `notify()` so every existing bell event can also push. iPhone only allows it once the app is installed on the Home Screen (iOS 16.4+). Open questions: which events push (all, or only requests, accepted/declined, chat messages, tomorrow's clean)? Can people switch it off per type? Hebrew text for the push messages.

## E. The phone app (PWA) — where it stands (2026-11-24)
- **Done:** installable (manifest, placeholder "C" icon, name "Cindy"), on-screen install steps for iPhone and Android, "Install the app" in both account menus, welcome screen at the website's address (install on Home Screen vs continue online), safe-area fixes for the phone's bottom bar.
- **Confirmed on the owner's iPhone (2026-11-24):** the install steps work, the installed app opens full screen with no Safari bars and nothing cut off, Google sign-in and logging out work inside the installed app. (The "Open Share for me" experiment failed and was removed.)
- **Still to test:** a brand-new Google SIGN-UP inside the installed app; every screen's full-screen look (chat box, sign-up wizards); the welcome screen as a brand-new visitor; Android.
- **Not built yet:** offline screen + service worker (also makes Android's install button reliable); phone push notifications (iPhone needs the app installed, iOS 16.4+); App Store / Google Play versions (a Capacitor wrapper, later); the real logo / icon / splash (the "C" is a placeholder: replace the four PNGs in `public/icons`, update the colours in `app/manifest.ts` and `app/layout.tsx`).

