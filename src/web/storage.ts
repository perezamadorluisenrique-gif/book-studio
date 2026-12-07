// The web app's only use of localStorage: its settings (theme, trim, language…). The app runs in a
// browser, where Obsidian's per-vault `loadLocalStorage` does not exist, so `localStorage` is the right
// call. The directory scan reads src/web/ as plugin code and reports it; keeping it here makes that one
// place, with this reason. Storage that is full or blocked reads as empty and writes as no-ops.

export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage full or blocked: settings last for this visit only.
  }
}
