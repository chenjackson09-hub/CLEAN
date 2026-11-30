// The two pictures on the welcome screens, drawn as SVG so they shrink to fit any phone.
// Everything shown here is an example (sample profiles, sample calendar), not data from the app.
// In Hebrew the layout is mirrored; photos are not.

type Art = { t: (key: string) => string; rtl: boolean };

const WIDTH = 300;

/** Where something `w` wide that starts at `x` sits once the layout is mirrored. */
const place = (rtl: boolean, x: number, w = 0) => (rtl ? WIDTH - x - w : x);

/** Latin text or digits that must keep their own order, lined up with the start of the layout. */
const ltrAtStart = (rtl: boolean) => ({ direction: "ltr" as const, textAnchor: rtl ? ("end" as const) : ("start" as const) });

function ProfileCard({ rtl, x, y, w, h, photo, size, id, children }: { rtl: boolean; x: number; y: number; w: number; h: number; photo: string; size: number; id: string; children: (start: number) => React.ReactNode }) {
  const left = place(rtl, x, w);
  return (
    <g>
      <rect x={left} y={y} width={w} height={h} rx={12} className="fill-white" style={{ filter: "drop-shadow(0 6px 10px rgb(15 23 42 / 0.12))" }} />
      <clipPath id={id}>
        <rect x={left + 8} y={y + 8} width={size} height={size} rx={8} />
      </clipPath>
      <image href={photo} x={left + 8} y={y + 8} width={size} height={size} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} />
      {children(rtl ? left + w - 8 : left + 8)}
    </g>
  );
}

function Rating({ rtl, x, y, value }: { rtl: boolean; x: number; y: number; value: string }) {
  return (
    <text x={x} y={y} fontSize={13} fontWeight={700} className="fill-gray-900" {...ltrAtStart(rtl)}>
      <tspan className="fill-amber-400">★</tspan> {value}
    </text>
  );
}

export function ProfilesArt({ t, rtl }: Art) {
  return (
    <svg viewBox="8 96 284 288" role="img" aria-label={t("welcome.knowArt")} className="absolute inset-0 h-full w-full">
      <ProfileCard rtl={rtl} x={20} y={108} w={158} h={243} photo="/welcome/cleaner-example.jpg" size={142} id="welcome-cleaner">
        {(start) => (
          <>
            <text x={start} y={274} fontSize={14} fontWeight={700} className="fill-gray-900" {...ltrAtStart(rtl)}>{t("welcome.cleanerName")}</text>
            <text x={start} y={292} fontSize={12} className="fill-gray-500">{t("welcome.cleanerTown")}</text>
            <Rating rtl={rtl} x={start} y={314} value="4.9" />
            <text x={start} y={333} fontSize={12} className="fill-gray-500">{t("welcome.cleanerCount")}</text>
          </>
        )}
      </ProfileCard>
      <ProfileCard rtl={rtl} x={140} y={166} w={140} h={205} photo="/welcome/family-example.jpg" size={124} id="welcome-family">
        {(start) => (
          <>
            <text x={start} y={318} fontSize={14} fontWeight={700} className="fill-gray-900">{t("welcome.familyName")}</text>
            <text x={start} y={336} fontSize={12} className="fill-gray-500">{t("welcome.familyTown")}</text>
            <Rating rtl={rtl} x={start} y={358} value="5.0" />
          </>
        )}
      </ProfileCard>
      <text x={place(rtl, 24)} y={370} fontSize={11} className="fill-gray-500">{t("welcome.example")}</text>
    </svg>
  );
}

// December 2026 starts on a Tuesday (the two empty days before the 1st).
const DAYS: (number | null)[] = [null, null, ...Array.from({ length: 31 }, (_, i) => i + 1)];
const BOOKED: Record<number, string> = { 8: "9-12", 29: "10-13" };
const ASKED = 31;
const FREE: Record<number, number> = { 3: 2, 6: 3, 7: 1, 10: 2, 13: 3, 14: 2, 15: 1, 17: 2, 20: 2, 21: 3, 22: 1, 24: 1, 27: 2, 28: 3 };
const CELL = { w: 34, h: 36, gap: 4, x: 19, y: 158 };

function Note({ rtl, x, y, w, text, border }: { rtl: boolean; x: number; y: number; w: number; text: string; border: string }) {
  const left = place(rtl, x, w);
  const lines = text.split("|");
  return (
    <g>
      <rect x={left} y={y} width={w} height={lines.length * 14 + 13} rx={8} strokeWidth={1.6} className={`fill-white ${border}`} />
      {lines.map((line, i) => (
        <text key={line} x={left + w / 2} y={y + 18 + i * 14} fontSize={11.5} fontWeight={600} textAnchor="middle" className="fill-gray-900">{line}</text>
      ))}
    </g>
  );
}

export function CalendarArt({ t, rtl }: Art) {
  const weekdays = t("welcome.weekdays").split(",");
  return (
    <svg viewBox="10 60 280 358" role="img" aria-label={t("welcome.flexArt")} className="absolute inset-0 h-full w-full">
      <text x={WIDTH / 2} y={126} fontSize={14} fontWeight={700} textAnchor="middle" className="fill-gray-900">{t("welcome.month")}</text>
      {weekdays.map((day, i) => (
        <text key={i} x={place(rtl, CELL.x + i * (CELL.w + CELL.gap), CELL.w) + CELL.w / 2} y={148} fontSize={10} fontWeight={700} textAnchor="middle" className="fill-gray-500">{day}</text>
      ))}
      {DAYS.map((d, n) => {
        if (!d) return null;
        const x = place(rtl, CELL.x + (n % 7) * (CELL.w + CELL.gap), CELL.w);
        const y = CELL.y + Math.floor(n / 7) * (CELL.h + CELL.gap);
        const middle = x + CELL.w / 2;
        const fill = BOOKED[d] ? "fill-green-100" : d === ASKED ? "fill-amber-100" : "fill-white";
        const free = FREE[d] ?? 0;
        return (
          <g key={d}>
            <rect x={x} y={y} width={CELL.w} height={CELL.h} rx={8} className={`${fill} stroke-gray-200`} />
            <text x={middle} y={y + 15} fontSize={11} fontWeight={700} textAnchor="middle" className="fill-gray-900">{d}</text>
            {BOOKED[d] && <text x={middle} y={y + 28} fontSize={8} fontWeight={700} textAnchor="middle" direction="ltr" className="fill-green-800">{BOOKED[d]}</text>}
            {d === ASKED && <text x={middle} y={y + 28} fontSize={8} fontWeight={700} textAnchor="middle" className="fill-amber-700">{t("welcome.asked")}</text>}
            {Array.from({ length: free }, (_, i) => (
              <circle key={i} cx={middle + (i - (free - 1) / 2) * 4.6} cy={y + 27} r={1.7} className="fill-blue-500" />
            ))}
          </g>
        );
      })}
      {/* the lines from each note to its day: drawn once, mirrored with the layout */}
      <g fill="none" strokeWidth={1.8} strokeLinecap="round" transform={rtl ? `translate(${WIDTH} 0) scale(-1 1)` : undefined}>
        <path d="M238 94 C250 118 220 128 196 158" className="stroke-blue-500" />
        <path d="M80 372 C82 360 112 372 112 355" className="stroke-green-500" />
        <path d="M225 372 C224 360 188 372 188 355" className="stroke-amber-500" />
      </g>
      <Note rtl={rtl} x={120} y={66} w={160} text={t("welcome.noteFree")} border="stroke-blue-500" />
      <Note rtl={rtl} x={18} y={372} w={108} text={t("welcome.noteBooked")} border="stroke-green-500" />
      <Note rtl={rtl} x={168} y={372} w={114} text={t("welcome.noteWaiting")} border="stroke-amber-500" />
    </svg>
  );
}
