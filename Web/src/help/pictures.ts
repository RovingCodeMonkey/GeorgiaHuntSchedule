import type { HelpPicture } from '@ga-hunts/api/help-page';

/** Each picture (`Web/public/help/<name>.png`): what it shows, and its size, so the page doesn't jump as it loads. */
export const HELP_PICTURES: Readonly<
  Record<HelpPicture, { readonly alt: string; readonly width: number; readonly height: number }>
> = {
  filters: {
    alt: 'The filters on a phone: Animal and When at the top, then one line for each other filter with what is picked in it.',
    width: 390,
    height: 844,
  },
  'hunt-card': {
    alt: 'A deer hunt’s card with Details open: the area, dates and rules at the top, then past harvest, and the booklet’s own words with this hunt’s line marked.',
    width: 390,
    height: 844,
  },
  'calendar-week': {
    alt: 'A week of the calendar on a phone: a heading for each animal, and under it coloured bars from the first to the last day its hunts are open.',
    width: 390,
    height: 844,
  },
  'area-page': {
    alt: 'The top of an area’s page on a phone: its outline on a map, its counties and links, and the Seasons, Harvest and Notes tabs.',
    width: 390,
    height: 600,
  },
};
