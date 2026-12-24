/**
 * How many requests a running server can answer: people opening the site, searching, moving the map and paging the
 * calendar, half of the searches "near me" (the mix of the test in docs/history/2026-12-caching.md). Reads only; it
 * makes no accounts and changes nothing.
 *
 *   node scripts/load-test.mjs --url http://localhost:3000 [--warm-up 10] [--seconds 12]
 *     [--users 16] [--near 0.5] [--seed 1]
 *
 * The warm-up isn't counted: a server that just started has nothing in its cache and compresses the map's outlines once.
 * Start the server with PUBLIC_REQUESTS_PER_MINUTE=1000000 and LOG_LEVEL=warn first, or its rate limit answers (429).
 * Hold the server to one core to compare with the plan's numbers, and never aim this at a site people are using.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** Choices as people make them: the first ones far more often than the last. */
const ANIMALS = [['Deer'], ['Deer'], ['Deer'], [], ['Turkey'], ['Bear'], ['Dove'], ['Squirrel', 'Rabbit']];
const WEAPONS = [[], [], [], ['Archery'], ['Firearms'], ['Primitive Weapons']];
const SEASON = 2026;
const DAY_MS = 86_400_000;

/** A small seeded generator (mulberry32), so two runs ask for the same things. */
export function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** One thing a person does: its name and the requests it makes at once. */
export function nextAction(random, { near, assets = [] }) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  const isoDay = (offset) => new Date(Date.UTC(SEASON, 9, 17) + offset * DAY_MS).toISOString().slice(0, 10);
  const get = (path) => ({ path });
  const post = (path, body) => ({ path: `/api/hunts/${path}`, body });

  const base = { scope: 'public', season: SEASON, animal: pick(ANIMALS), weapon: pick(WEAPONS), hide_specialty: true };
  const week = Math.floor(random() * 3) * 7;
  const day = isoDay(week);
  const place =
    random() < near
      ? {
          // Anywhere in Georgia: nobody shares a finished answer.
          lat: 31 + random() * 3.5,
          lon: -85 + random() * 3,
          ...(random() < 0.5 ? { radius_miles: pick([25, 50, 100]) } : {}),
        }
      : {};
  const search = { ...base, ...place, start_date: day, end_date: day };
  const sort = 'lat' in place ? ['distance', 'start_date'] : ['start_date'];

  const roll = random();
  if (roll < 0.15) {
    return {
      name: 'open the site',
      requests: [
        get('/'),
        ...assets.map(get),
        get(`/api/hunts/filters?scope=public&season=${String(SEASON)}`),
        get('/api/public-lands/outlines'),
        post('quick-filters/search', { ...search, animal: undefined }),
      ],
    };
  }
  if (roll < 0.65) {
    const name = 'lat' in place ? 'search near me' : 'search';
    return {
      name,
      requests: [post('search', { ...search, sort, limit: 25 }), post('locations/search', search)],
    };
  }
  if (roll < 0.75) return { name: 'next page', requests: [post('search', { ...search, sort, limit: 25, offset: 25 })] };
  if (roll < 0.9) {
    return { name: 'calendar week', requests: [post('calendar/search', { ...base, from: day, to: isoDay(week + 6) })] };
  }
  return {
    name: 'calendar month',
    requests: [
      post('calendar/month/search', { ...base, from: isoDay(-19), to: isoDay(22) }),
      post('calendar/months/search', base),
    ],
  };
}

/** The value below which `share` of the sorted numbers fall. */
export const percentile = (sorted, share) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;

async function send(url, { path, body }) {
  const started = performance.now();
  const res = await fetch(new URL(path, url), {
    method: body ? 'POST' : 'GET',
    headers: { 'Accept-Encoding': 'gzip, br', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  await res.arrayBuffer();
  return { status: res.status, ms: performance.now() - started };
}

/** Runs `users` people at once for `seconds`; returns requests, failures and the times of each action. */
export async function loadTest({ url, seconds, users, near, seed }) {
  // The files the page itself names; the browser asks for the rest as it needs them.
  const page = await (await fetch(url)).text();
  const assets = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  const times = new Map();
  const statuses = new Map();
  const started = performance.now();
  const end = started + seconds * 1000;
  let requests = 0;
  await Promise.all(
    Array.from({ length: users }, async (_, i) => {
      const random = randomFrom(seed * 1000 + i);
      while (performance.now() < end) {
        const action = nextAction(random, { near, assets });
        const answers = await Promise.all(action.requests.map((r) => send(url, r)));
        requests += answers.length;
        for (const { status } of answers) statuses.set(status, (statuses.get(status) ?? 0) + 1);
        const slowest = Math.max(...answers.map((a) => a.ms));
        times.set(action.name, [...(times.get(action.name) ?? []), slowest]);
      }
    }),
  );
  return { requests, perSecond: requests / ((performance.now() - started) / 1000), statuses, times };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      url: { type: 'string' },
      'warm-up': { type: 'string', default: '10' },
      seconds: { type: 'string', default: '12' },
      users: { type: 'string', default: '16' },
      near: { type: 'string', default: '0.5' },
      seed: { type: 'string', default: '1' },
    },
  });
  if (!values.url) {
    console.error('Give the server to test: --url http://localhost:3000');
    process.exit(1);
  }
  const { url, 'warm-up': warmUp, ...numbers } = values;
  const options = Object.fromEntries(Object.entries(numbers).map(([key, value]) => [key, Number(value)]));
  if (Number(warmUp) > 0) await loadTest({ url, ...options, seconds: Number(warmUp), seed: options.seed + 1 });
  const { requests, perSecond, statuses, times } = await loadTest({ url, ...options });
  console.log(`${String(requests)} requests, ${perSecond.toFixed(0)} a second`);
  for (const [name, list] of [...times].sort(([a], [b]) => a.localeCompare(b))) {
    const sorted = [...list].sort((a, b) => a - b);
    const ms = (share) => `${percentile(sorted, share).toFixed(0)} ms`;
    console.log(
      `  ${name.padEnd(16)} ${String(list.length).padStart(5)} times, half within ${ms(0.5)}, 95% within ${ms(0.95)}`,
    );
  }
  const failed = [...statuses].filter(([status]) => status !== 200);
  for (const [status, count] of failed) console.log(`  ${String(count)} answers were ${String(status)}`);
  if (statuses.has(429)) console.log('  429 is the rate limit: raise PUBLIC_REQUESTS_PER_MINUTE on the server');
  if (failed.length > 0) process.exitCode = 1;
}
