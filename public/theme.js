// Theme (Settings -> Theme): light by default; "dark" or "auto" (follow the device) if chosen.
try { document.documentElement.dataset.theme = localStorage.getItem('as-theme') || 'light'; } catch { document.documentElement.dataset.theme = 'light'; }
