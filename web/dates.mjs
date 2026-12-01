// Compare calendar days in the source's jurisdiction; do not infer a closing time.
export function dateHasPassed(date, now = new Date(), timeZone = 'America/New_York') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(now.valueOf())) return false;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type,part.value]));
  return date < `${parts.year}-${parts.month}-${parts.day}`;
}
