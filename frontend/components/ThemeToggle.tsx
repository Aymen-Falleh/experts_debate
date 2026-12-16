"use client";

import { UiIcon } from "./icons";

/** Follows the system theme until used; then the choice is remembered in this browser. */
export function ThemeToggle() {
  function toggle() {
    const root = document.documentElement;
    const system = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const next = (root.dataset.theme ?? system) === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try {
      localStorage.setItem("experts-debate:theme", next);
    } catch {
      /* not remembered in private mode */
    }
  }
  return (
    <button type="button" onClick={toggle} className="cover-icon" aria-label="Switch between light and dark">
      <span className="theme-sun"><UiIcon name="sun" /></span>
      <span className="theme-moon"><UiIcon name="moon" /></span>
    </button>
  );
}
