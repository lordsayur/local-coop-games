export type Theme = "dark" | "light";

const SKY: Record<Theme, string> = { dark: "#26233b", light: "#fbefdc" };

/** Current theme. index.html sets `data-theme` before first paint (saved choice, else dark). */
export const theme = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

/** Switch theme, remember it on this device, and tell listeners (the 3D arena recolours itself). */
export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem("lcg-theme", t);
  } catch {
    /* private mode: just not remembered */
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", SKY[t]);
  dispatchEvent(new Event("themechange"));
}

/** The floating sun/moon button, on every screen except the phone controller. */
export function themeButton(): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = "theme";
  const sync = () => {
    b.textContent = theme() === "dark" ? "☀️" : "🌙";
    b.setAttribute("aria-label", theme() === "dark" ? "Switch to light theme" : "Switch to dark theme");
  };
  b.onclick = () => setTheme(theme() === "dark" ? "light" : "dark");
  addEventListener("themechange", sync);
  sync();
  return b;
}
