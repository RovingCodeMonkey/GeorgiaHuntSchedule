import { describe, expect, it } from 'vitest';
import { UpstreamError } from '../../../src/domain/errors.js';
import { ArcgisTurkeySource } from '../../../src/infra/harvest/turkey-arcgis.js';
import { createLogger } from '../../../src/lib/logger.js';

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const rows = (...attributes: Record<string, unknown>[]) =>
  json({ features: attributes.map((a) => ({ attributes: a })) });

function harness(responses: (() => Response)[]) {
  let now = 0;
  const urls: URL[] = [];
  const source = new ArcgisTurkeySource({
    rpm: 4,
    harvestUrl: 'https://example.test/Turkey/FeatureServer/',
    broodUrl: 'https://example.test/Brood/FeatureServer/0',
    logger: createLogger('error'),
    now: () => now,
    sleep: (ms) => {
      now += ms;
      return Promise.resolve();
    },
    random: () => 0,
    fetchFn: (input) => {
      urls.push(new URL(input instanceof Request ? input.url : input.toString()));
      const next = responses.shift();
      if (!next) throw new Error('unexpected request');
      return Promise.resolve(next());
    },
  });
  return { source, urls };
}

describe('ArcgisTurkeySource', () => {
  it('reads a spring’s counties, WMAs and brood survey, slowly, as one seed', async () => {
    const { source, urls } = harness([
      () =>
        rows(
          { County: 'Polk ', Gobblers: 242, Physio_Region: '1' },
          { County: 'Atkinson', Gobblers: null, Physio_Region: null },
        ),
      () =>
        rows(
          { PropName: 'Berry College WMA', Tract_Name: null, Gobblers: 23, AreaSqMi: 20.8123 },
          { PropName: 'Altamaha  WMA', Tract_Name: 'WEST', Gobblers: null, AreaSqMi: 29.83 },
        ),
      () =>
        rows(
          { PhysioRegion: '3', SUM_hen_total: 375, SUM_NumPoults: 451 },
          { PhysioRegion: '9', SUM_hen_total: 1, SUM_NumPoults: 1 },
        ),
    ]);
    const spring = await source.fetchSpring(2025);

    expect(urls.map((u) => [u.pathname, u.searchParams.get('where')])).toEqual([
      ['/Turkey/FeatureServer/0/query', 'Year=2025'],
      ['/Turkey/FeatureServer/1/query', 'SeasonYear=2025'],
      ['/Brood/FeatureServer/0/query', "survey_year='2025'"],
    ]);
    expect(urls[0]?.searchParams.get('outFields')).toBe('OBJECTID,County,Gobblers,Physio_Region');
    expect(urls.every((u) => u.searchParams.get('returnGeometry') === 'false')).toBe(true);
    expect(spring).toMatchObject({
      spring: 2025,
      season: 2024,
      counties: [
        { county: 'Atkinson', gobblers: 0, physio_region: null },
        { county: 'Polk', gobblers: 242, physio_region: '1' },
      ],
      wmas: [
        { name: 'Altamaha WMA', tract: 'WEST', gobblers: 0, area_sq_mi: 29.83 },
        { name: 'Berry College WMA', tract: null, gobblers: 23, area_sq_mi: 20.81 },
      ],
      brood: [{ region: '3', hens: 375, poults: 451 }],
    });
  });

  it('refuses a spring DNR hasn’t published', async () => {
    const { source } = harness([() => rows(), () => rows(), () => rows()]);
    await expect(source.fetchSpring(2027)).rejects.toThrow(UpstreamError);
  });
});
