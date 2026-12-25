import type { SeasonAnimal } from '../../domain/season-pages.js';

/**
 * The animals with a season page (`/hunt/georgia/seasons/<key>`), in the order the site lists them. On its own so the Web
 * can import it without the whole profile. An animal joins only when enough areas have it to make a useful page.
 */
export const GEORGIA_SEASON_ANIMALS: readonly SeasonAnimal[] = [
  { key: 'deer', label: 'Deer', word: 'deer', animals: ['Deer'] },
  { key: 'turkey', label: 'Turkey', word: 'turkey', animals: ['Turkey'] },
  { key: 'bear', label: 'Bear', word: 'bear', animals: ['Bear'] },
  { key: 'dove', label: 'Dove', word: 'dove', animals: ['Dove'] },
  // Some areas list only "Waterfowl", which is ducks and geese.
  { key: 'ducks', label: 'Ducks', word: 'duck', animals: ['Duck', 'Merganser', 'Coot', 'Waterfowl'] },
  { key: 'quail', label: 'Quail', word: 'quail', animals: ['Quail'] },
  { key: 'rabbit', label: 'Rabbit', word: 'rabbit', animals: ['Rabbit'] },
  { key: 'squirrel', label: 'Squirrel', word: 'squirrel', animals: ['Squirrel'] },
  // No statewide dates: hogs may be taken during an area's other seasons.
  { key: 'feral-hog', label: 'Feral hog', word: 'feral hog', animals: ['Feral Hog'] },
];
