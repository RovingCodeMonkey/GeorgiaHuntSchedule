import type { GEORGIA_SEASON_ANIMALS } from '@ga-hunts/api/season-animals';
import type { JSX } from 'react';
import { seasonPageLink } from '../../app/addresses';
import classes from '../../pages/Seasons.module.css';
import { AnchorLink } from '../AnchorLink';

/** Links to animals' season pages. */
export function SeasonPills({
  label,
  animals,
}: {
  readonly label: string;
  readonly animals: typeof GEORGIA_SEASON_ANIMALS;
}): JSX.Element {
  return (
    <ul className={classes.pills} aria-label={label}>
      {animals.map((animal) => (
        <li key={animal.key}>
          <AnchorLink {...seasonPageLink(animal.key)} className={classes.pill} underline="never">
            {animal.label}
          </AnchorLink>
        </li>
      ))}
    </ul>
  );
}
