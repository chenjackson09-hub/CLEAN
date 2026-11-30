// "Maybe later" on the notifications invitation, remembered on this device:
// ask again after 7 days, then after 30, then never.

const KEY = "cindyPushInvite";
const DAY = 24 * 60 * 60 * 1000;
const WAIT_DAYS = [7, 30];

type Saved = { times: number; until: number };

function read(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    if (saved && typeof saved.times === "number" && typeof saved.until === "number") return saved;
  } catch {
    /* unreadable: treat as never asked */
  }
  return { times: 0, until: 0 };
}

export function inviteSnoozed(now: number = Date.now()): boolean {
  const { times, until } = read();
  return times > WAIT_DAYS.length || now < until;
}

export function snoozeInvite(now: number = Date.now()): void {
  const times = read().times + 1;
  const until = now + (WAIT_DAYS[times - 1] ?? 0) * DAY;
  try {
    localStorage.setItem(KEY, JSON.stringify({ times, until }));
  } catch {
    /* storage unavailable: it will be offered again */
  }
}
