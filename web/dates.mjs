const formatters = new Map();

// Compare calendar days in the source's jurisdiction; do not infer a closing time.
export function daysUntilDate(date, now = new Date(), timeZone = 'America/New_York') {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !(now instanceof Date) || Number.isNaN(now.valueOf())) return null;
  const [year,month,day] = date.split('-').map(Number);
  const target = new Date(Date.UTC(year,month-1,day));
  if (year < 1900 || year > 2200 || target.getUTCFullYear() !== year || target.getUTCMonth() !== month-1 || target.getUTCDate() !== day) return null;
  if (!formatters.has(timeZone)) formatters.set(timeZone,new Intl.DateTimeFormat('en-US', {timeZone,year:'numeric',month:'2-digit',day:'2-digit'}));
  const parts = Object.fromEntries(formatters.get(timeZone).formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type,part.value]));
  const today = Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day));
  return (target.valueOf() - today) / 86400000;
}
export function dateHasPassed(date, now = new Date(), timeZone = 'America/New_York') {
  const days = daysUntilDate(date,now,timeZone);
  return days !== null && days < 0;
}
export function dateIsUpcoming(date, now = new Date(), timeZone = 'America/New_York') {
  const days = daysUntilDate(date,now,timeZone);
  return days !== null && days >= 0 && days <= 7;
}
