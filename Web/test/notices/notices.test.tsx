import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { HuntCard } from '../../src/components/results/HuntCard';
import { HuntsTable } from '../../src/components/results/HuntsTable';
import { cwdCounties, cwdLayer, showsCwdOn } from '../../src/map/notices';
import {
  countiesPhrase,
  noticePlaceOf,
  noticeSentence,
  noticesForAnimals,
  CWD_RULES_URL,
} from '../../src/notices/notices';
import { huntDto } from '../msw/hunts';
import { InRouter } from '../router';

const cwd = (...counties: string[]) => ({ kind: 'cwd' as const, counties });

describe('notice wording', () => {
  it('names the counties', () => {
    expect(countiesPhrase(['Lowndes'])).toBe('Lowndes County');
    expect(countiesPhrase(['Lanier', 'Lowndes'])).toBe('Lanier and Lowndes counties');
    expect(countiesPhrase(['Cook', 'Lanier', 'Lowndes'])).toBe('Cook, Lanier and Lowndes counties');
  });

  it('says what part of the place is in the CWD area', () => {
    expect(noticePlaceOf('WMA')).toBe('area');
    expect(noticePlaceOf('County Zone')).toBe('zone');
    expect(noticePlaceOf('Statewide')).toBe('state');
    expect(noticeSentence(cwd('Lowndes'), 'area')).toBe(
      "Part of this area is in Georgia's Chronic Wasting Disease Management Area (Lowndes County). Carcass transport and testing rules apply.",
    );
    expect(noticeSentence(cwd('Cook'), 'zone')).toMatch(/^Part of this zone is in/);
    expect(noticeSentence(cwd('Cook', 'Lowndes'), 'state')).toMatch(
      /^This hunt includes Georgia's Chronic Wasting Disease Management Area \(Cook and Lowndes counties\)/,
    );
  });

  it('keeps CWD for deer only', () => {
    expect(noticesForAnimals([cwd('Lowndes')], ['Bear', 'Deer'])).toEqual([cwd('Lowndes')]);
    expect(noticesForAnimals([cwd('Lowndes')], ['Bear'])).toEqual([]);
  });
});

describe('CWD on the county map', () => {
  it('outlines the counties on every layer but bear zones', () => {
    const counties = cwdCounties({
      notices: [{ kind: 'cwd', source_url: CWD_RULES_URL, counties: [{ county: 'Cook', since: null }] }],
    });
    expect(counties).toEqual(['Cook']);
    expect(cwdLayer(counties)).toMatchObject({ type: 'line', filter: ['in', ['get', 'name'], ['literal', ['Cook']]] });
    expect(cwdCounties(undefined)).toEqual([]);
    expect(showsCwdOn('deer-zones')).toBe(true);
    expect(showsCwdOn('county-list:Extended Archery Counties')).toBe(true);
    expect(showsCwdOn('bear-zones')).toBe(false);
  });
});

describe('CWD badge', () => {
  it('shows on a card and opens the rule with DNR’s link', async () => {
    render(
      <InRouter>
        <HuntCard hunt={huntDto({ notices: [cwd('Lowndes')] })} />
      </InRouter>,
    );
    const badge = await screen.findByRole('button', { name: /^CWD area: Part of this area is in/ });
    await userEvent.setup().click(badge);
    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(within(dialog).getByText(/Lowndes County\)\. Carcass transport/)).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: /DNR's CWD rules/, hidden: true })).toHaveAttribute(
      'href',
      CWD_RULES_URL,
    );
  });

  it('shows in the table’s location cell, and not on a hunt without notices', async () => {
    render(
      <InRouter>
        <HuntsTable
          hunts={[
            huntDto({
              location_type: 'County Zone',
              location_name: 'Zone Cyan',
              public_land_id: null,
              notices: [cwd('Cook')],
            }),
            huntDto({ location_name: 'Cedar Creek WMA' }),
          ]}
          sort={[]}
          showDistance={false}
          showRut={false}
          showBear={false}
          dates={{}}
          onSort={() => undefined}
        />
      </InRouter>,
    );
    expect(await screen.findByRole('button', { name: /^CWD area: Part of this zone is in/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^CWD area/ })).toHaveLength(1);
  });
});
