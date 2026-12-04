import type { JSX } from 'react';
import type { HarvestStatDto } from '../../api/client';
import { placeLink } from '../../harvest/links';
import { AnchorLink } from '../AnchorLink';

/** A harvest row's link: its area page (public lands), else this year's hunts there in the search. */
export function PlaceLink({
  row,
}: {
  readonly row: Pick<HarvestStatDto, 'publicLandId' | 'locationName' | 'animal'>;
}): JSX.Element {
  const link = placeLink(row);
  return link.kind === 'area' ? (
    <AnchorLink
      to="/area/$publicLandId"
      params={{ publicLandId: String(link.publicLandId) }}
      search={link.search}
      size="xs"
    >
      Area page
    </AnchorLink>
  ) : (
    <AnchorLink to="/" search={link.search} size="xs">
      Hunts here this year
    </AnchorLink>
  );
}
