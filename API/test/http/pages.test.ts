import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { georgiaProfile } from '../../src/config/profiles/georgia.js';
import { ASSISTANT_CHANGE_RETENTION_DAYS } from '../../src/domain/assistants.js';
import type { SharePictures, SharePictureText } from '../../src/domain/share-picture.js';
import { TOLD_AFTER_MS } from '../../src/domain/trip-due.js';
import {
  FOLLOWERS_KEPT_DAYS,
  PHONE_PLACES_KEPT_MS,
  PHONE_TRIP_DAYS,
  TRIP_LOG_KEPT_DAYS,
} from '../../src/domain/trip-events.js';
import { UNVERIFIED_KEEP_DAYS } from '../../src/infra/auth/unverified.js';
import { createLogger } from '../../src/lib/logger.js';
import { SIGN_INS_KEEP_MONTHS } from '../../src/services/housekeeping.js';
import { seedHunts } from '../helpers/hunt-fixture.js';
import { memoryStores } from '../helpers/stores.js';

const SITE = 'https://hunts.example.org';
const ACTOR = { userId: null, label: 'test', requestId: null };

let dist = '';
beforeAll(() => {
  dist = mkdtempSync(join(tmpdir(), 'web-pages-'));
  // The real page, so a mark or a tag the server fills in can't go missing from it unnoticed.
  copyFileSync(resolve(import.meta.dirname, '../../../Web/index.html'), join(dist, 'index.html'));
});
afterAll(() => {
  rmSync(dist, { recursive: true, force: true });
});

async function site(env: Record<string, string> = { APP_URL: SITE }) {
  const stores = memoryStores();
  await seedHunts(stores);
  const drawn: SharePictureText[] = [];
  const sharePictures: SharePictures = {
    draw: (text) => {
      drawn.push(text);
      return Promise.resolve(Buffer.from('png'));
    },
  };
  const app = createApp({
    config: loadConfig({ LLM_PROVIDER: 'none', WEB_DIST: dist, ...env }),
    logger: createLogger('error'),
    profile: georgiaProfile,
    llm: null,
    stores,
    sharePictures,
  });
  const land = async (name: string) => {
    const found = (await stores.publicLands.listDetailed()).find((l) => l.name === name);
    if (!found) throw new Error(`no ${name}`);
    return found;
  };
  const html = async (path: string) => (await app.request(path)).text();
  return { app, stores, drawn, land, html };
}

const one = (html: string, pattern: RegExp): string => {
  const found = [...html.matchAll(new RegExp(pattern, 'g'))];
  expect(found, String(pattern)).toHaveLength(1);
  return found[0]?.[1] ?? '';
};
const headOf = (html: string) => ({
  title: one(html, /<title>([^<]*)<\/title>/),
  description: one(html, /<meta name="description" content="([^"]*)"/),
  canonical: one(html, /<link rel="canonical" href="([^"]*)"/),
  h1: one(html, /<h1>([^<]*)<\/h1>/),
});

describe('the public pages', () => {
  it('have their own title, description, canonical address and heading', async () => {
    const { html, land } = await site();
    const { id } = await land('Near WMA');

    expect(headOf(await html('/hunt/georgia?animal=Bear'))).toMatchObject({
      title: 'Georgia Hunting Seasons 2026–27: Map and Dates',
      canonical: `${SITE}/hunt/georgia`,
      h1: 'Georgia hunting seasons 2026–27',
    });
    expect(headOf(await html('/hunt/georgia/harvest'))).toMatchObject({
      title: 'Georgia WMA Harvest Results',
      canonical: `${SITE}/hunt/georgia/harvest`,
      h1: 'Georgia WMA harvest results',
    });
    expect(headOf(await html('/ai-assistant'))).toMatchObject({
      title: 'Plan Georgia Hunts with an AI Assistant',
      canonical: `${SITE}/ai-assistant`,
      h1: 'Plan your season with an AI assistant',
    });
    const path = `/hunt/georgia/area/${String(id)}-near-wma`;
    const area = await html(`${path}?season=2025`);
    expect(headOf(area)).toEqual({
      title: 'Near WMA Hunting Seasons 2026–27',
      description:
        // Not the archery hunt from Sep 12, which is for youth only.
        '2026–27 hunt dates for Near WMA. First dates: deer firearms Oct 17, turkey Apr 1. With a map and the rules for each hunt.',
      canonical: `${SITE}${path}`,
      h1: 'Near WMA hunting seasons 2026–27',
    });
    expect(one(area, /property="og:image" content="([^"]*)"/)).toBe(`${SITE}/og/area/${String(id)}.png`);
    expect(area).toContain('<meta name="twitter:card" content="summary_large_image" />');
    const data = JSON.parse(one(area, /<script type="application\/ld\+json">([^<]*)<\/script>/)) as object;
    expect(data).toMatchObject({
      '@type': 'BreadcrumbList',
      itemListElement: [{ item: `${SITE}/hunt/georgia` }, { name: 'Near WMA', item: `${SITE}${path}` }],
    });
    // The header strip shown before the app stays.
    expect(area).toContain('class="boot-bar"');
  });

  it('say on the search page that a season has ended, or what opens first, from the day it is so', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { html, stores } = await site();
      const dates = await stores.hunts.latestSeasonDates();
      expect(dates).toEqual({ season: 2026, opens: '2026-09-01', closes: '2027-05-15' });
      const on = async (day: string): Promise<string> => {
        vi.setSystemTime(new Date(`${day}T16:00:00Z`));
        return html('/hunt/georgia');
      };
      const before = await on('2026-08-28');
      expect(before).toContain('<h2>The 2026–27 dates are in</h2>');
      expect(before).toContain('The first hunt opens Tue, Sep 1');
      expect(await on('2026-09-01')).not.toContain('<h2>');
      expect(await on('2027-05-15')).not.toContain('<h2>');
      const ended = await on('2027-05-16');
      expect(ended).toContain('<h2>The 2026–27 season has ended</h2>');
      expect(ended).toContain('Public-land hunting closed May 15. Georgia DNR usually releases');
    } finally {
      vi.useRealTimers();
    }
  });

  it("list each of the area's hunts, with its own rules, dates and part of the land", async () => {
    const { html, land } = await site();
    const area = await html(`/hunt/georgia/area/${String((await land('Near WMA')).id)}-near-wma`);
    const rows = [...area.matchAll(/<tr><td>(.*?)<\/td><td>(.*?)<\/td><td>(.*?)<\/td><\/tr>/g)].map((m) => m.slice(1));
    expect(rows).toEqual([
      ['Deer · Archery', 'Sep 12 – Oct 16, 2026', expect.stringMatching(/^(?=.*Youth)(?=.*Quota: 30)(?!.*Quota;)/)],
      ['Deer · Firearms', 'Oct 17 – Oct 31, 2026', 'Quota'],
      ['Turkey', 'Apr 1 – May 15, 2027', 'Near WMA (Sub Area)'],
    ]);
    const other = await html(`/hunt/georgia/area/${String((await land('Other WMA')).id)}-other-wma`);
    expect(other).toContain('<tr><td>Dove</td><td>Dates not published</td><td></td></tr>');
  });

  it("give the booklet's own words for a land whose entry is only text", async () => {
    const { stores, html, land } = await site();
    await stores.hunts.importSeason({
      seasonStartYear: 2027,
      sourceFile: '2027.pdf',
      fileSha256: '2027',
      llmCalls: 0,
      warnings: [],
      records: [
        {
          location_type: 'Federal Land',
          location_name: 'Other WMA',
          counties: [],
          animal: 'Not Specified',
          weapon_type: 'Not Specified',
          start_date: null,
          end_date: null,
          specifications: ['Dates Not Published'],
          bag_limit_notes: 'All hunters must acquire a permit at the gate.',
          source_page: 1,
          source_text: '',
          publicLandKey: 'OTHER WMA',
        },
      ],
    });
    const page = await html(`/hunt/georgia/area/${String((await land('Other WMA')).id)}-other-wma`);
    expect(page).toContain(
      '<tr><td>All hunting</td><td>Dates not published</td><td>All hunters must acquire a permit at the gate.</td></tr>',
    );
    expect(page).not.toMatch(/Not Specified|1 season/);
  });

  it("give an animal's season, its areas and the other animals, each linked", async () => {
    const { html, land } = await site();
    const { id } = await land('Near WMA');
    const deer = await html('/hunt/georgia/seasons/deer?season=2025');
    expect(headOf(deer)).toMatchObject({
      title: 'Georgia Deer Season 2026–27: Dates by WMA',
      canonical: `${SITE}/hunt/georgia/seasons/deer`,
      h1: 'Georgia deer season 2026–27',
    });
    expect(one(deer, /property="og:image" content="([^"]*)"/)).toBe(`${SITE}/og/season/deer.png`);
    expect(deer).toContain(`<a href="/hunt/georgia/area/${String(id)}-near-wma">Near WMA</a>`);
    // Every hunt keeps its own rules.
    expect(deer).toContain('Deer · Archery: Sep 12 – Oct 16, 2026 (Youth, Quota: 30)');
    expect(deer).toContain('Deer · Firearms: Oct 17 – Oct 31, 2026 (Quota)');
    expect(deer).toContain('<a href="/hunt/georgia/seasons/turkey">Turkey season</a>');
    expect(deer).not.toContain('<a href="/hunt/georgia/seasons/deer">');
    const squirrel = await html('/hunt/georgia/seasons/Squirrel');
    expect(squirrel).toContain('Squirrel season runs August 15, 2026 to February 28, 2027 statewide.');
    expect(headOf(squirrel).canonical).toBe(`${SITE}/hunt/georgia/seasons/squirrel`);
  });

  it('list the animals and every area, and are linked from the search and area pages', async () => {
    const { html, land, stores } = await site();
    const { id } = await land('Near WMA');
    const list = await html('/hunt/georgia/seasons');
    expect(headOf(list).title).toBe('Georgia Hunting Seasons by Animal 2026–27');
    for (const { id: area, name } of await stores.publicLands.listDetailed()) {
      const path = `/hunt/georgia/area/${String(area)}-${name.toLowerCase().replace(' ', '-')}`;
      expect(list).toContain(`<li><a href="${path}">${name}</a></li>`);
    }
    expect(list).toContain('<a href="/hunt/georgia/seasons/feral-hog">Feral hog season</a>');
    for (const path of ['/hunt/georgia', `/hunt/georgia/area/${String(id)}-near-wma`]) {
      const page = await html(path);
      expect(page, path).toContain('href="/hunt/georgia/seasons"');
      expect(page, path).toContain('href="/hunt/georgia/seasons/turkey"');
    }
  });

  it('say on an animal’s page that the season has ended, with its dates in the past', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { html } = await site();
      vi.setSystemTime(new Date('2027-05-15T16:00:00Z'));
      expect(await html('/hunt/georgia/seasons/squirrel')).toContain('Squirrel season runs');
      vi.setSystemTime(new Date('2027-05-16T16:00:00Z'));
      const ended = await html('/hunt/georgia/seasons/squirrel');
      expect(ended).toContain('<h2>The 2026–27 season has ended</h2>');
      expect(ended).toContain('Georgia DNR usually releases the new booklet in August');
      expect(ended).toContain('Squirrel season ran August 15, 2026');
    } finally {
      vi.useRealTimers();
    }
  });

  it('come out escaped, whatever a land is called', async () => {
    const { app, stores, land, html } = await site();
    const { id, version } = await land('Near WMA');
    const name = `</script><script>alert("1")</script> $& 'WMA'`;
    await stores.publicLands.update(
      id,
      { name, locationType: 'WMA', zones: [], counties: ['Bibb'], position: null },
      version,
      ACTOR,
    );
    const moved = await app.request(`/hunt/georgia/area/${String(id)}`);
    const page = await (await app.request(moved.headers.get('location') ?? '')).text();
    expect(page).not.toContain('<script>alert');
    expect(headOf(page).title).toContain('&lt;/script&gt;&lt;script&gt;alert(&quot;1&quot;)&lt;/script&gt; $&amp;');
    const data = one(page, /<script type="application\/ld\+json">([^<]*)<\/script>/);
    expect(data).toContain(String.raw`\u003c/script>`);
    expect(await html('/hunt/georgia/seasons')).not.toContain('<script>alert');
    expect(await html('/hunt/georgia/seasons/deer')).not.toContain('<script>alert');
    expect((JSON.parse(data) as { itemListElement: { name: string }[] }).itemListElement[1]?.name).toBe(name);
  });

  it('follow a staff rename without a restart', async () => {
    const { app, stores, land, html } = await site();
    const { id, version } = await land('Far WMA');
    const old = `/hunt/georgia/area/${String(id)}-far-wma`;
    expect(headOf(await html(old)).title).toBe('Far WMA Hunting Seasons 2026–27');
    await stores.publicLands.update(
      id,
      { name: 'Farther WMA', locationType: 'WMA', zones: [], counties: [], position: null },
      version,
      ACTOR,
    );
    const moved = await app.request(old);
    expect([moved.status, moved.headers.get('location')]).toEqual([
      301,
      `/hunt/georgia/area/${String(id)}-farther-wma`,
    ]);
    expect(headOf(await html(`/hunt/georgia/area/${String(id)}-farther-wma`)).title).toBe(
      'Farther WMA Hunting Seasons 2026–27',
    );
  });

  it('are compressed and revalidated, and answer 304 to a browser that has them', async () => {
    const { app } = await site();
    const first = await app.request('/hunt/georgia', { headers: { 'Accept-Encoding': 'gzip' } });
    expect(first.headers.get('content-encoding')).toBe('gzip');
    expect(first.headers.get('cache-control')).toBe('no-cache');
    expect(first.headers.get('content-type')).toContain('text/html');
    expect(first.headers.get('content-security-policy')).toContain("script-src 'self' 'sha256-");
    const etag = first.headers.get('etag') ?? '';
    expect((await app.request('/hunt/georgia', { headers: { 'If-None-Match': etag } })).status).toBe(304);
  });

  it('answer 404 with the app’s page for addresses that lead nowhere, and keep private pages out of search results', async () => {
    const { app, land } = await site();
    const { id } = await land('Near WMA');
    for (const path of [
      '/nonsense',
      '/hunt',
      '/hunt/georgia/nonsense',
      '/hunt/georgia/seasons/unicorn',
      '/hunt/florida/seasons/deer',
      '/hunt/florida',
      `/hunt/florida/area/${String(id)}-near-wma`,
      '/hunt/georgia/area/999999',
      '/hunt/georgia/area/abc',
      '/admin/nonsense',
    ]) {
      const res = await app.request(path);
      expect(res.status, path).toBe(404);
      expect(await res.text(), path).toContain('<div id="root">');
    }
    for (const path of ['/login', '/account', '/friends', '/trips/5', '/admin', '/admin/hunts/12']) {
      const res = await app.request(path);
      expect([res.status, res.headers.get('x-robots-tag')], path).toEqual([200, 'noindex']);
    }
    expect((await app.request('/hunt/georgia')).headers.get('x-robots-tag')).toBeNull();
  });

  it('a private link to follow a trip says only that when a phone shows it, whoever’s trip it is', async () => {
    const { app } = await site({ APP_URL: `${SITE}/` });
    const res = await app.request('/t');
    expect([res.status, res.headers.get('x-robots-tag'), res.headers.get('cache-control')]).toEqual([
      200,
      'noindex',
      'no-cache',
    ]);
    const html = await res.text();
    expect(html).toContain('<title>Follow a trip · Georgia Hunts</title>');
    expect(html).not.toContain('og:image');
    expect(html).toContain('<div id="root">');
  });
});

describe('robots.txt and sitemap.xml', () => {
  it('open the site to every crawler and list every page worth finding, each of which answers', async () => {
    const { app } = await site({ APP_URL: `${SITE}/` });
    const robots = await app.request('/robots.txt');
    expect(robots.headers.get('content-type')).toContain('text/plain');
    const text = await robots.text();
    expect(text).toContain(`Sitemap: ${SITE}/sitemap.xml`);
    expect(text).not.toContain('Disallow');

    const sitemap = await app.request('/sitemap.xml');
    expect(sitemap.headers.get('content-type')).toContain('application/xml');
    const paths = [...(await sitemap.text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map(
      (m) => m[1]?.replace(SITE, '') ?? '',
    );
    expect(paths.map((p) => p.replace(/\d+/, 'N')).sort()).toEqual([
      '/about',
      '/help',
      '/hunt/georgia',
      '/hunt/georgia/area/N-far-wma',
      '/hunt/georgia/area/N-near-wma',
      '/hunt/georgia/area/N-other-wma',
      '/hunt/georgia/harvest',
      '/hunt/georgia/seasons',
      ...georgiaProfile.seasonAnimals.map((a) => `/hunt/georgia/seasons/${a.key}`).sort(),
      '/privacy',
      '/terms',
    ]);
    for (const path of paths) expect((await app.request(path)).status, path).toBe(200);

    const withAssistants = await site({ APP_URL: `${SITE}/`, ASSISTANTS: 'on' });
    const assistantSitemap = await (await withAssistants.app.request('/sitemap.xml')).text();
    expect(assistantSitemap).toContain(`<loc>${SITE}/ai-assistant</loc>`);
  });

  it.each<Record<string, string>>([{}, { APP_URL: 'http://localhost:3000' }])(
    'keep a site without a public address out of search results (%o)',
    async (env) => {
      const { app, html } = await site(env);
      expect(await (await app.request('/robots.txt')).text()).toBe('User-agent: *\nDisallow: /\n');
      expect((await app.request('/sitemap.xml')).status).toBe(404);
      const page = await html('/hunt/georgia');
      expect(page).not.toMatch(/canonical|og:url|og:image|ld\+json/);
      expect(page).toContain('Map and Dates</title>');
    },
  );
});

describe('the Help and FAQ page', () => {
  it('has its own title, address and one heading, and an id at every question for a link to it', async () => {
    const { html } = await site();
    const help = await html('/help');
    expect(headOf(help)).toMatchObject({
      title: 'Help and FAQ · Georgia Hunting Seasons',
      canonical: `${SITE}/help`,
      h1: 'Help and FAQ',
    });
    expect(help).toContain('<a href="#specialty">');
    expect(help).toContain('<h2 id="specialty">');
    expect(help).toContain('<h3 id="faq-quota-hunts">Why don’t I see quota hunts?</h3>');
  });

  it('tells of assistants and of reporting a wrong date only where the site has them', async () => {
    const bare = await (await site()).html('/help');
    expect(bare).not.toMatch(/id="assistant"|id="faq-report"|\/ai-assistant/);
    const full = await (
      await site({ APP_URL: SITE, ASSISTANTS: 'on', CONTACT_EMAIL: 'help@hunts.example.org' })
    ).html('/help');
    expect(full).toContain('<h2 id="assistant">');
    expect(full).toContain('<h3 id="faq-report">');
  });
});

describe('the About, Privacy and Terms pages', () => {
  it('have their own title, address and one heading, and link to each other', async () => {
    const { html } = await site();
    expect(headOf(await html('/about'))).toMatchObject({
      title: 'About Georgia Hunting Seasons',
      canonical: `${SITE}/about`,
      h1: 'About this site',
    });
    const privacy = await html('/privacy');
    expect(headOf(privacy)).toMatchObject({ canonical: `${SITE}/privacy`, h1: 'Privacy' });
    expect(privacy).toContain('<a href="/about">About this site</a>');
    expect(privacy).toContain('<a href="/terms">Terms</a>');
    const terms = await html('/terms');
    expect(headOf(terms)).toMatchObject({ canonical: `${SITE}/terms`, h1: 'Terms' });
    expect(terms).toContain('<a href="/privacy">privacy page</a>');
    expect(terms).toContain('<a href="https://georgiawildlife.com/regulations">read the official regulations</a>');
  });

  it('say only what this site has: an address, a counter, assistants', async () => {
    const bare = await site();
    const privacy = await bare.html('/privacy');
    expect(privacy).not.toMatch(/mailto:|Counting visits|AI assistants/);
    expect(await bare.html('/about')).not.toMatch(/mailto:|Something wrong/);

    const full = await site({
      APP_URL: SITE,
      CONTACT_EMAIL: 'help@hunts.example.org',
      STATS_URL: 'https://stats.example.org',
      ASSISTANTS: 'on',
    });
    const all = await full.html('/privacy');
    expect(all).toContain('<a href="mailto:help@hunts.example.org">help@hunts.example.org</a>');
    expect(all).toContain('<h2>Counting visits</h2>');
    expect(all).toContain('<h2>AI assistants</h2>');
    expect(await full.html('/about')).toContain('We have the booklet');
  });

  it('give the periods the site really keeps to', async () => {
    const { html } = await site({ APP_URL: SITE, ASSISTANTS: 'on' });
    const privacy = await html('/privacy');
    expect(privacy).toContain(`deleted after ${String(SIGN_INS_KEEP_MONTHS)} months`);
    expect(privacy).toContain(`deleted ${String(TRIP_LOG_KEPT_DAYS)} days after everyone is home safe`);
    expect(privacy).toContain(`changes for ${String(ASSISTANT_CHANGE_RETENTION_DAYS)} days`);
    expect(privacy).toContain(`deleted after ${String(UNVERIFIED_KEEP_DAYS)} days`);
    // "an hour after everyone is home safe", "3 hours overdue" and "a week after": change the words with these.
    expect([PHONE_PLACES_KEPT_MS, TOLD_AFTER_MS].map((ms) => ms / 3_600_000)).toEqual([1, 3]);
    expect([FOLLOWERS_KEPT_DAYS, PHONE_TRIP_DAYS]).toEqual([7, 7]);
  });
});

describe('the pictures of shared links', () => {
  it('are drawn once for each land we have', async () => {
    const { app, drawn, land } = await site();
    const { id } = await land('Near WMA');
    for (let i = 0; i < 2; i++) {
      const res = await app.request(`/og/area/${String(id)}.png`);
      expect([res.status, res.headers.get('content-type')]).toEqual([200, 'image/png']);
      expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
      // Forums and chats show the picture in their own pages.
      expect(res.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    }
    expect((await app.request('/og/site.png')).status).toBe(200);
    expect(drawn).toEqual([
      { title: 'Near WMA', lines: ['2026–27 hunting seasons'] },
      { title: 'Georgia Hunting Seasons', lines: ['2026–27: map and dates'] },
    ]);
  });

  it('give the season on an animal’s', async () => {
    const { app, drawn } = await site();
    expect((await app.request('/og/season/squirrel.png')).status).toBe(200);
    expect(drawn).toEqual([{ title: 'Georgia squirrel season 2026–27', lines: ['Statewide: Aug 15 – Feb 28'] }]);
  });

  it('are refused for anything else, without drawing', async () => {
    const { app, drawn, land } = await site();
    const { id } = await land('Near WMA');
    for (const file of [
      '999999.png',
      '0.png',
      `0${String(id)}.png`,
      `${String(id)}.jpg`,
      String(id),
      '-1.png',
      '1e1.png',
    ])
      expect((await app.request(`/og/area/${file}`)).status, file).toBe(404);
    expect((await app.request('/og/nonsense')).status).toBe(404);
    expect((await app.request('/og/season/fox.png')).status).toBe(404);
    expect(drawn).toEqual([]);
  });

  it('count towards a limit for each visitor', async () => {
    const { app } = await site({ APP_URL: SITE, PUBLIC_REQUESTS_PER_MINUTE: '2' });
    const codes: number[] = [];
    for (let i = 0; i < 3; i++) codes.push((await app.request('/og/site.png')).status);
    expect(codes).toEqual([200, 200, 429]);
    expect((await app.request('/hunt/georgia')).status).toBe(200);
  });
});
