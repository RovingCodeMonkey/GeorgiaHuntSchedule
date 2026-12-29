/**
 * The public pages as the server sends them: `Web/index.html` with the page's own head and text, which React replaces
 * when the app has loaded (docs/architecture/api-search-and-ranking.md, "Pages for search engines"). With them,
 * `robots.txt`, `sitemap.xml` and the pictures of shared links.
 *
 * Everything here is kept in the server cache, which empties itself when the public data changes, so a staff edit or an
 * import shows at once.
 */
import { every } from 'hono/combine';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import {
  ASSISTANT_GUIDE_PATH,
  areaParam,
  areaPath,
  harvestPath,
  HELP_PATH,
  parseLandId,
  searchPath,
  seasonPath,
  seasonsPath,
  type PageMatch,
} from '../../domain/addresses.js';
import type { SeasonAnimal } from '../../domain/season-pages.js';
import { isOffSeason, seasonPhase, type OffSeason, type SeasonDates } from '../../domain/season-phase.js';
import { beforeText, endedText, seasonHeading } from '../../domain/season-words.js';
import type { SharePictureText } from '../../domain/share-picture.js';
import { SITE_PAGE_PATHS, type SitePagePath } from '../../domain/site-pages.js';
import { georgiaToday } from '../../lib/georgia-today.js';
import { areaFacts, latestSeason, listedAreas } from '../../services/public-pages.js';
import { latestSeasonOverview } from '../../services/season-overview.js';
import { seasonAnimal, seasonPage } from '../../services/season-pages.js';
import { EncodedJson } from '../encoded-json.js';
import { apiSecurityHeaders, publicBodyAndTimeout } from '../middleware/api-defaults.js';
import type { AppDeps, AppEnv } from '../types.js';
import {
  areaContent,
  areaPictureText,
  assistantGuideContent,
  harvestContent,
  searchContent,
  siteName,
  sitePictureText,
  type SeasonNotice,
} from './content.js';
import { helpContent } from './help-content.js';
import { fillPage, type PageContent } from './html.js';
import { seasonContent, seasonPictureText, seasonsContent } from './season-content.js';
import { siteContent } from './site-content.js';

/** The page filled in for its address; null when there is no such state or land. */
export async function publicPage(c: Context<AppEnv>, template: string, match: PageMatch): Promise<EncodedJson | null> {
  const { deps, responseCache } = c.var;
  const { stores, profile, config } = deps;
  if (match.params.state !== undefined && match.params.state.toLowerCase() !== profile.webName) return null;

  const kept = (key: string, build: () => Promise<PageContent>): Promise<EncodedJson> =>
    responseCache.keepWhileUsed(
      `page:${key}`,
      async () => {
        const content = await build();
        // Without a drawer there is no picture to name.
        const page = deps.sharePictures ? content : { ...content, picture: null };
        return EncodedJson.html(fillPage(template, page, config.siteUrl, siteName(profile)));
      },
      (body) => body.pack(),
    );

  switch (match.route) {
    case '/ai-assistant':
      return kept('assistant-guide', async () => assistantGuideContent(profile, await latestSeason(stores)));
    case '/help':
      return kept('help', () =>
        Promise.resolve(
          helpContent(profile, {
            stateName: profile.stateName,
            regulationsUrl: profile.regulations.url,
            contact: config.contactEmail !== null,
            assistants: config.assistants,
          }),
        ),
      );
    case '/about':
    case '/privacy':
    case '/terms':
      return kept(match.route, () => aboutSite(deps, match.route as SitePagePath));
    case '/hunt/$state': {
      const dates = await responseCache.keep('season-dates', () => stores.hunts.latestSeasonDates());
      const phase = seasonPhase(dates, georgiaToday());
      // One copy per phase, so the page changes on the day a season opens or has closed.
      return kept(`search:${phase}`, async () =>
        searchContent(
          profile,
          await latestSeason(stores),
          dates && isOffSeason(phase) ? await seasonNotice(deps, phase, dates) : null,
          profile.seasonAnimals,
        ),
      );
    }
    case '/hunt/$state/harvest':
      return kept('harvest', async () => harvestContent(profile, await stores.harvestStats.seasons()));
    case '/hunt/$state/seasons':
      return kept('seasons', async () =>
        seasonsContent(profile, await latestSeason(stores), profile.seasonAnimals, await listedAreas(stores)),
      );
    case '/hunt/$state/seasons/$animal': {
      const animal = seasonAnimal(profile, match.params.animal ?? '');
      if (!animal) return null;
      const dates = await responseCache.keep('season-dates', () => stores.hunts.latestSeasonDates());
      const ended = dates !== null && seasonPhase(dates, georgiaToday()) === 'ended';
      return kept(`season:${animal.key}:${ended ? 'ended' : 'current'}`, () => animalContent(deps, animal, ended));
    }
    case '/hunt/$state/area/$area': {
      const id = parseLandId(match.params.area ?? '');
      // Asked first, so made-up numbers never take room in the cache.
      if (id === null || (await stores.publicLands.nameOf(id)) === null) return null;
      return kept(`area:${String(id)}`, async () => {
        const area = await areaFacts(stores, id);
        if (!area) throw new Error(`Land ${String(id)} was deleted while its page was made`);
        return areaContent(profile, area, profile.seasonAnimals);
      });
    }
    default:
      return null;
  }
}

async function aboutSite({ stores, profile, config }: AppDeps, path: SitePagePath): Promise<PageContent> {
  return siteContent(profile, path, {
    stateName: profile.stateName,
    contactEmail: config.contactEmail,
    regulationsUrl: profile.regulations.url,
    seasons: await stores.hunts.seasons(),
    counts: config.statsUrl !== null,
    assistants: config.assistants,
  });
}

async function animalContent(deps: AppDeps, animal: SeasonAnimal, ended: boolean): Promise<PageContent> {
  const { stores, profile } = deps;
  const season = await latestSeason(stores);
  // Nothing imported yet: only the list of animals can be shown.
  if (season === null) return seasonsContent(profile, season, profile.seasonAnimals, []);
  const [facts, dates] = await Promise.all([
    seasonPage(stores, profile, animal, season),
    stores.hunts.latestSeasonDates(),
  ]);
  const notice = ended && dates ? await seasonNotice(deps, 'ended', dates) : null;
  return seasonContent(profile, animal, facts, profile.seasonAnimals, notice);
}

async function seasonNotice(
  { stores, profile }: Pick<AppDeps, 'stores' | 'profile'>,
  phase: OffSeason,
  dates: SeasonDates,
): Promise<SeasonNotice | null> {
  const heading = seasonHeading(phase, dates.season);
  if (phase === 'ended') return { heading, text: endedText(profile.stateName, dates, profile.regulations) };
  const overview = await latestSeasonOverview(stores, profile);
  // The page is kept for the whole phase, so it names the first day but not how many days are left.
  return overview && { heading, text: beforeText(overview.first, null) };
}

/** A day: links keep their picture for longer than that anyway. */
const PICTURE_CACHE = 'public, max-age=86400';

/** `robots.txt`, `sitemap.xml` and `/og/*`. `limit` is the public limit per visitor. */
export function mountSiteFiles(app: Hono<AppEnv>, limit: MiddlewareHandler<AppEnv>): void {
  const guard = every(apiSecurityHeaders(), publicBodyAndTimeout(), limit);

  app.get('/robots.txt', (c) => {
    const { siteUrl } = c.var.deps.config;
    // `/api/` stays open: Google needs it to draw the pages. AI crawlers are welcome too (owner, Dec 22, 2026).
    return c.text(
      siteUrl === null
        ? 'User-agent: *\nDisallow: /\n'
        : `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap.xml\n`,
      200,
      { 'Cache-Control': 'no-cache' },
    );
  });

  app.get('/sitemap.xml', guard, async (c) => {
    const { config, profile, stores } = c.var.deps;
    const { siteUrl } = config;
    if (siteUrl === null) return c.notFound();
    const xml = await c.var.responseCache.keep('sitemap', async () => {
      const state = profile.webName;
      const areas = await listedAreas(stores);
      const paths = [
        searchPath(state),
        harvestPath(state),
        seasonsPath(state),
        ...profile.seasonAnimals.map((a) => seasonPath(state, a.key)),
        ...(config.assistants ? [ASSISTANT_GUIDE_PATH] : []),
        HELP_PATH,
        ...SITE_PAGE_PATHS,
        ...areas.map(({ id, name }) => areaPath(state, areaParam(id, name))),
      ];
      // Addresses are lower-case letters, digits, "-" and "/", so there is nothing to escape.
      const urls = paths.map((path) => `  <url><loc>${siteUrl}${path}</loc></url>`);
      return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...urls,
        '</urlset>',
        '',
      ].join('\n');
    });
    return c.body(xml, 200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-cache' });
  });

  app.get('/og/site.png', guard, (c) => {
    const { profile, stores } = c.var.deps;
    return picture(c, 'site', async () => sitePictureText(profile, await latestSeason(stores)));
  });
  app.get('/og/area/:file', guard, async (c) => {
    const { stores } = c.var.deps;
    const id = Number(/^([1-9]\d{0,8})\.png$/.exec(c.req.param('file'))?.[1]);
    if (Number.isNaN(id) || (await stores.publicLands.nameOf(id)) === null) return c.notFound();
    return picture(c, `area:${String(id)}`, async () => {
      const area = await areaFacts(stores, id);
      if (!area) throw new Error(`Land ${String(id)} was deleted while its picture was made`);
      return areaPictureText(area);
    });
  });
  app.get('/og/season/:file', guard, async (c) => {
    const { profile, stores } = c.var.deps;
    const file = c.req.param('file');
    const animal = profile.seasonAnimals.find((a) => file === `${a.key}.png`);
    const season = await latestSeason(stores);
    if (!animal || season === null) return c.notFound();
    return picture(c, `season:${animal.key}`, async () =>
      seasonPictureText(profile, animal, await seasonPage(stores, profile, animal, season)),
    );
  });
  // Any other: a 404, not the app's page.
  app.get('/og/*', (c) => c.notFound());
}

async function picture(c: Context<AppEnv>, key: string, text: () => Promise<SharePictureText>): Promise<Response> {
  const { sharePictures } = c.var.deps;
  if (!sharePictures) return c.notFound();
  const png = await c.var.responseCache.keepWhileUsed(
    `picture:${key}`,
    async () => sharePictures.draw(await text()),
    (body) => body.byteLength,
  );
  return c.body(png, 200, { 'Content-Type': 'image/png', 'Cache-Control': PICTURE_CACHE });
}
