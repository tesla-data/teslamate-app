export type Theme = 'light' | 'dark';

export function preferredTheme(): Theme {
  try {
    const saved = localStorage.getItem('tm-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Fall back to the system setting when browser storage is unavailable.
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
