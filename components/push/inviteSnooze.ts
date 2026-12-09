// "Maybe later" on the notifications pop-up, remembered on this device for each account:
// ask again after 7 days, then after 30, then never.

const DAY = 24 * 60 * 60 * 1000;
const WAIT_DAYS = [7, 30];
const keyFor = (userId: string) => `cindyPushInvite:${userId}`;

type Saved = { times: number; until: number };

function read(userId: string): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(userId)) ?? "null") as Saved | null;
    if (saved && typeof saved.times === "number" && typeof saved.until === "number") return saved;
  } catch {
    /* unreadable: treat as never asked */
  }
  return { times: 0, until: 0 };
}

function write(userId: string, saved: Saved) {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(saved));
  } catch {
    /* storage unavailable: it will be offered again */
  }
}

export function inviteSnoozed(userId: string, now: number = Date.now()): boolean {
  const { times, until } = read(userId);
  return times > WAIT_DAYS.length || now < until;
}

export function snoozeInvite(userId: string, now: number = Date.now()): void {
  const times = read(userId).times + 1;
  write(userId, { times, until: now + (WAIT_DAYS[times - 1] ?? 0) * DAY });
}

// For someone who switched this device off themselves: don't ask them here again.
export function neverInvite(userId: string): void {
  write(userId, { times: WAIT_DAYS.length + 1, until: 0 });
}
