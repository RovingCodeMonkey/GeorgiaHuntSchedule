/**
 * Sunrise and sunset for one day at one place (pure), by the sunrise equation (NOAA's simplified form, within a
 * minute or two in Georgia), and how the page says them in Georgia's time.
 */

const RAD = Math.PI / 180;
const J2000 = 2451545;
const UNIX_EPOCH_JD = 2440587.5;
const DAY_MS = 86_400_000;

export interface SunTimes {
  readonly rise: Date;
  readonly set: Date;
}

/** Sunrise and sunset on `day` (ISO) at `lat`, `lon` (east positive); null where the sun doesn't rise or set. */
export function sunTimes(day: string, lat: number, lon: number): SunTimes | null {
  const [y = 2000, m = 1, d = 1] = day.split('-').map(Number);
  const noonJd = Date.UTC(y, m - 1, d, 12) / DAY_MS + UNIX_EPOCH_JD;
  const n = Math.round(noonJd - J2000 - 0.0009 + lon / 360);
  const meanNoon = n + 0.0009 - lon / 360;
  const anomaly = (357.5291 + 0.98560028 * meanNoon) % 360;
  const centre =
    1.9148 * Math.sin(anomaly * RAD) + 0.02 * Math.sin(2 * anomaly * RAD) + 0.0003 * Math.sin(3 * anomaly * RAD);
  const longitude = (anomaly + centre + 180 + 102.9372) % 360;
  const transit = J2000 + meanNoon + 0.0053 * Math.sin(anomaly * RAD) - 0.0069 * Math.sin(2 * longitude * RAD);
  const declination = Math.asin(Math.sin(longitude * RAD) * Math.sin(23.4397 * RAD));
  const cosHour =
    (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * Math.sin(declination)) /
    (Math.cos(lat * RAD) * Math.cos(declination));
  if (cosHour < -1 || cosHour > 1) return null;
  const hour = Math.acos(cosHour) / RAD / 360;
  const toDate = (jd: number): Date => new Date((jd - UNIX_EPOCH_JD) * DAY_MS);
  return { rise: toDate(transit - hour), set: toDate(transit + hour) };
}

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });

/** "Sunrise 7:36 AM · Sunset 5:45 PM" in Georgia's time, or null. */
export function sunLabel(day: string, lat: number, lon: number): string | null {
  const times = sunTimes(day, lat, lon);
  return times ? `Sunrise ${clock.format(times.rise)} · Sunset ${clock.format(times.set)}` : null;
}
