/**
 * Returns YYYY-MM-DD in the user's local timezone (avoids UTC rollover after 20:00 VE / 21:00 BR).
 */
export function localIsoDate(d: Date = new Date()): string {
  const offsetMs = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 10);
}
