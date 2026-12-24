/** What a hunt download shows beside the hunts, read here because the worker thread that builds the file has no database. */
import type { BookletProfile } from '../config/profile.js';
import { areaParam, areaPath } from '../domain/addresses.js';
import type { HuntExportFacts } from '../domain/hunt-export.js';
import { NOTICE_TITLES } from '../domain/notices.js';
import type { StoredHunt, Stores } from '../domain/stores.js';
import { huntAntlers } from './antlers.js';
import { huntNotices } from './notices.js';
import { huntRuts } from './rut.js';

/** `siteUrl`: the site's public origin, null when it has none (the area pages are then left out). */
export async function exportFacts(
  stores: Stores,
  hunts: readonly StoredHunt[],
  profile: Pick<BookletProfile, 'trophy' | 'webName'>,
  siteUrl: string | null,
): Promise<HuntExportFacts> {
  const [antlers, ruts, notices, areaPages] = await Promise.all([
    huntAntlers(stores, hunts, profile.trophy),
    huntRuts(stores, hunts),
    huntNotices(stores, hunts),
    siteUrl === null ? new Map<number, string>() : areaPageUrls(stores, hunts, siteUrl, profile.webName),
  ]);
  const titles = new Map<number, readonly string[]>();
  for (const [id, list] of notices) {
    if (list.length > 0)
      titles.set(
        id,
        list.map((n) => NOTICE_TITLES[n.kind]),
      );
  }
  return { antlers, ruts, notices: titles, areaPages };
}

/** Each hunt's public land → its page's full address, with the land's name as it is now. */
async function areaPageUrls(
  stores: Stores,
  hunts: readonly StoredHunt[],
  siteUrl: string,
  webName: string,
): Promise<Map<number, string>> {
  const ids = new Set(hunts.flatMap((h) => (h.publicLandId === null ? [] : [h.publicLandId])));
  const lands = ids.size === 0 ? [] : await stores.publicLands.listDetailed();
  return new Map(
    lands.filter((l) => ids.has(l.id)).map((l) => [l.id, `${siteUrl}${areaPath(webName, areaParam(l.id, l.name))}`]),
  );
}
