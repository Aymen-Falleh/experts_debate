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
