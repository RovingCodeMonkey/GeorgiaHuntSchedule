import type { TripItemKind } from '@ga-hunts/api/rpc';
import {
  IconBed,
  IconBuildingCottage,
  IconCaravan,
  IconParking,
  IconTarget,
  IconTent,
  IconTrekking,
  IconUsersGroup,
  type Icon,
} from '@tabler/icons-react';
import type { JSX } from 'react';

const ICONS: Readonly<Record<TripItemKind, Icon>> = {
  hunt: IconTarget,
  tent: IconTent,
  rv: IconCaravan,
  hotel: IconBed,
  cabin: IconBuildingCottage,
  spot: IconTarget,
  hike: IconTrekking,
  parking: IconParking,
  meet: IconUsersGroup,
};

/** A plan's kind as a small picture (never its only label). */
export function PinIcon({ kind, size = 16 }: { readonly kind: TripItemKind; readonly size?: number }): JSX.Element {
  const KindIcon = ICONS[kind];
  return <KindIcon size={size} stroke={2} aria-hidden />;
}
