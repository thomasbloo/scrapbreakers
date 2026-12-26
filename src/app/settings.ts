export interface Settings { low: boolean; calm: boolean; diagnostics: boolean; sound: boolean; shake: boolean; /** Less sliding in hard turns. */ grip: boolean }

const KEY = 'scrapbreakers.settings';

export function loadSettings(): Settings {
  const base: Settings = {
    low: false, diagnostics: false, sound: true, shake: true, grip: false, calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Settings, unknown>>;
    for (const k of Object.keys(base) as (keyof Settings)[]) if (typeof raw[k] === 'boolean') base[k] = raw[k];
  } catch {
    // Storage may be blocked in private or embedded views. Defaults are fine.
  }
  return base;
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // See above.
  }
}
