import { describe, expect, it } from 'vitest';
import { isCwdList } from '../../src/admin/cwd';
import {
  blankSurvey,
  isMastRoutes,
  isMastSurvey,
  pasteRatings,
  ratingsTyped,
  routeChanges,
  routeDrafts,
  routesBody,
  withRating,
} from '../../src/admin/mast';
import { isRutMap } from '../../src/admin/rut';

const TAB = String.fromCharCode(9);
const row = (...cells: string[]): string => cells.join(TAB);

describe('acorn survey form helpers', () => {
  it('tells each form’s input apart', () => {
    const survey = blankSurvey(2027, ['Allatoona']);
    const table = { routes: [{ route: 'Allatoona', wma: 'Allatoona WMA', counties: [] }] };
    expect([isMastSurvey(survey), isMastRoutes(survey), isRutMap(survey), isCwdList(survey)]).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect([isMastSurvey(table), isMastRoutes(table)]).toEqual([false, true]);
  });

  it('starts a new year from the routes with nothing rated, and counts what is typed', () => {
    const survey = blankSurvey(2027, ['Allatoona', 'Berry College']);
    expect(survey.routes.map((r) => r.route)).toEqual(['Allatoona', 'Berry College']);
    expect(survey.ecoregions.map((r) => r.ecoregion)).toEqual(['blue_ridge', 'ridge_valley', 'upper_piedmont']);
    expect(ratingsTyped(survey)).toBe('0 of 30 ratings typed');
    const typed = withRating(withRating(survey, 'route:Allatoona', 'total_oak', 'Good'), 'total', 'hickory', 'Poor');
    expect(typed.routes[0]?.total_oak).toBe('Good');
    expect(typed.north_georgia.hickory).toBe('Poor');
    expect(ratingsTyped(typed)).toBe('2 of 30 ratings typed');
    expect(withRating(typed, 'region:ridge_valley', 'red_oak', 'Fair').ecoregions[1]?.red_oak).toBe('Fair');
  });

  it('fills the grid from spreadsheet rows, skipping the header and naming rows it doesn’t know', () => {
    const survey = blankSurvey(2027, ['Allatoona', 'Chestatee, Neels Gap']);
    const text = [
      row('Route', 'White Oak', 'Red Oak', 'Chestnut Oak', 'Total Oak', 'Hickory'),
      row('allatoona', 'Good', 'g', 'FAIR', 'p', ''),
      row('Chestatee Neels Gap', 'Poor', 'Poor', '-', 'Poor', 'Fair'),
      row('Blue Ridge ("Mountain Region")', 'Good', 'Fair', 'Fair', 'Good', 'Fair'),
      row('North Georgia', 'Good', 'Fair', 'Fair', 'Good', 'Fair'),
      row('Atlantis', 'Good', 'Good', 'Good', 'Good', 'Good'),
      '',
    ].join('\r\n');
    const result = pasteRatings(survey, text);
    expect(result.filled).toBe(4);
    expect(result.unknown).toEqual(['Atlantis']);
    expect(result.survey.routes).toEqual([
      {
        route: 'Allatoona',
        white_oak: 'Good',
        red_oak: 'Good',
        chestnut_oak: 'Fair',
        total_oak: 'Poor',
        hickory: null,
      },
      {
        route: 'Chestatee, Neels Gap',
        white_oak: 'Poor',
        red_oak: 'Poor',
        chestnut_oak: null,
        total_oak: 'Poor',
        hickory: 'Fair',
      },
    ]);
    expect(result.survey.ecoregions[0]?.total_oak).toBe('Good');
    expect(result.survey.north_georgia.red_oak).toBe('Fair');
    expect(pasteRatings(survey, 'Allatoona,Good,Bad,Good,Good,Good').unknown).toEqual(['Allatoona']);
  });

  it('turns typed routes into the table: counties make a region route', () => {
    const drafts = routeDrafts({
      routes: [
        { route: 'Allatoona', wma: 'Allatoona WMA', counties: [] },
        { route: 'Blue Ridge Lake', wma: null, counties: ['Fannin'] },
      ],
    });
    expect(drafts[1]).toEqual({ id: 2, route: 'Blue Ridge Lake', wma: '', counties: 'Fannin' });
    const edited = [
      { ...drafts[0], id: 1, route: ' Allatoona ', wma: 'Allatoona WMA', counties: '' },
      { id: 2, route: 'Blue Ridge Lake', wma: '', counties: 'Fannin, Gilmer,' },
      { id: 3, route: 'Grassy Mountain', wma: ' Cohutta WMA ', counties: '' },
    ];
    expect(routesBody(edited)).toEqual({
      routes: [
        { route: 'Allatoona', wma: 'Allatoona WMA', counties: [] },
        { route: 'Blue Ridge Lake', wma: null, counties: ['Fannin', 'Gilmer'] },
        { route: 'Grassy Mountain', wma: 'Cohutta WMA', counties: [] },
      ],
    });
    expect(routeChanges(drafts, edited)).toBe('+ Grassy Mountain · 1 changed');
    expect(routeChanges(drafts, edited.slice(1, 2))).toBe('− Allatoona · 1 changed');
    expect(routeChanges(drafts, drafts)).toBe('No routes changed');
  });
});
