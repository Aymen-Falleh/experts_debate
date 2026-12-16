const KEY = "experts-debate:ids";

export function loadIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function rememberId(id: string): void {
  try {
    const ids = [id, ...loadIds().filter((x) => x !== id)].slice(0, 20);
    localStorage.setItem(KEY, JSON.stringify(ids));
    window.dispatchEvent(new Event("debates-changed"));
  } catch {
    /* storage unavailable (private mode): history just won't persist */
  }
}

export function forgetId(id: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(loadIds().filter((x) => x !== id)));
    window.dispatchEvent(new Event("debates-changed"));
  } catch {
    /* storage unavailable: there is no saved history to change */
  }
}

/** "Today", "Yesterday", "Last 7 days" or "Older", by the viewer's calendar day. */
export function dayGroup(iso: string, now = new Date()): string {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(new Date(iso))) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return days <= 7 ? "Last 7 days" : "Older";
}
