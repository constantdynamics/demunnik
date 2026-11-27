/** Is the dev panel on? (dev server, or ?dev=1 once in this tab). */
export function devEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    const on = /[?&]dev=1/.test(location.search) || /[?&]dev=1/.test(location.hash);
    if (on) sessionStorage.setItem('demunnik-dev', '1');
    return on || sessionStorage.getItem('demunnik-dev') === '1';
  } catch {
    return /[?&]dev=1/.test(location.search) || /[?&]dev=1/.test(location.hash);
  }
}
