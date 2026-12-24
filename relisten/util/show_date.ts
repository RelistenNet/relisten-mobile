// A partial date represents every day in the known month or year.
export function showDateRange(date: string) {
  const parts = date.split('-');
  if (parts.length > 3) return null;

  while (parts.length > 1 && ['XX', 'xx', '00'].includes(parts[parts.length - 1])) {
    parts.pop();
  }

  const [year, month = '01', day = '01'] = parts;
  const first = `${year}-${month}-${day}`;
  // Round-trip in UTC so invalid dates cannot roll into the next month.
  const parsed = new Date(`${first}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== first) {
    return null;
  }

  if (parts.length === 1) return { first, last: `${year}-12-31` };
  if (parts.length === 2) {
    parsed.setUTCMonth(parsed.getUTCMonth() + 1, 0);
    return { first, last: parsed.toISOString().slice(0, 10) };
  }
  return { first, last: first };
}
