(() => {
  if (document.documentElement.dataset.theme) return;
  let theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  try {
    const stored = localStorage.getItem('investigate-theme');
    if (stored === 'light' || stored === 'dark') theme = stored;
  } catch {
    // Storage may be unavailable. Keep the system preference.
  }
  document.documentElement.dataset.theme = theme;
})();
