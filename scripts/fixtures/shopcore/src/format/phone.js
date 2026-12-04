// Normalizes US phone numbers to (555) 123-4567; returns '' for anything else.
export function formatPhone(s) {
  const d = String(s || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : '';
}
