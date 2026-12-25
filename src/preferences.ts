// Display preferences stay separate from the saved manuscript.
export type Theme = 'light' | 'dark';
const THEME_KEY = 'lighttale-forge.theme';
export const preferences = {
  loadTheme(): Theme {
    try {
      return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  },
  saveTheme(theme: Theme): void {
    try { localStorage.setItem(THEME_KEY, theme); } catch {
      // The toggle still works for this session when browser storage is unavailable.
    }
  },
};
