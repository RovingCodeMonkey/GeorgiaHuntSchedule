/** Today's calendar date in Georgia (ISO `YYYY-MM-DD`): "has this hunt ended?" is a local question. */
export function georgiaToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
}
