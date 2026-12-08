import { IconDeer, IconFeather, IconPaw, IconPig } from '@tabler/icons-react';
import type { ComponentType, JSX } from 'react';
import type { AnimalIconKey } from '../../api/client';

/** What every animal icon takes (Tabler's own icons take the same). */
export interface AnimalIconProps {
  readonly size?: number;
  readonly stroke?: number;
  readonly className?: string;
}

/**
 * A line icon in Tabler's style: 24 px grid, 2 px round stroke, `currentColor`. Decorative: the
 * animal's name is always beside it.
 */
function lineIcon(paths: readonly string[]): ComponentType<AnimalIconProps> {
  return function LineIcon({ size = 24, stroke = 2, className }: AnimalIconProps): JSX.Element {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden
        focusable="false"
      >
        {paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    );
  };
}

/** A bear walking right: back, head with an ear, four legs. */
const IconBear = lineIcon([
  'M3 15c0 -3 2 -6 6 -6h4.5c1 -1.5 2.5 -2.5 4 -2.5c1.5 0 3.5 1.5 3.5 3c0 1 -.7 1.5 -1.5 1.5h-1.5c-.5 1 -1 2 -1 3.5v4.5h-2.5v-3.5h-5.5v3.5h-2.5v-3.5c-2 -.5 -3 -1.5 -3 -3.5z',
  'M16.5 6.5l.5 -1.5',
]);

/** A tom turkey facing you: the fanned tail, the body, head and legs. */
const IconTurkey = lineIcon([
  'M4 14a8 8 0 0 1 16 0',
  'M12 6v4',
  'M7 8.5l2.5 3',
  'M17 8.5l-2.5 3',
  'M9 15a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
  'M12 12v-2',
  'M11 18v3',
  'M13 18v3',
]);

/** A duck swimming right: head and bill, the body on the water. */
const IconDuck = lineIcon([
  'M14 7.5a2.5 2.5 0 1 1 5 0v1.5l2.5 .5l-2.5 1c-.5 1 -1.5 1.5 -1.5 2.5c3 .5 4 2 4 3.5c0 2 -2 3.5 -5 3.5h-6c-4 0 -7 -2.5 -7 -6c2 1 4 1 6 .5c2 -.5 3 -2 4 -3.5c.5 -1 .5 -2 0 -3.5z',
  'M10 15.5h4',
]);

/** A squirrel sitting, facing right, with its tail curled up behind it. */
const IconSquirrel = lineIcon([
  'M16 20h-6a3 3 0 0 1 -3 -3c0 -2 1.5 -3 3 -4.5c1.5 -1.5 2 -3 2 -4.5a2 2 0 0 1 4 0c0 2 -1 3 -1 5c0 1.5 1 2.5 2 3.5c1 1 1 3.5 -1 3.5z',
  'M12 8c-1 -3 -4 -4.5 -6.5 -3.5c-2.5 1 -3 4 -1.5 6c1 1.5 3 2 3 4',
  'M15 6l.5 -1.5',
  'M16 13l2 -1',
]);

/** The icon drawn for each key the API sends (`CalendarSpanDto.icon`). */
export const ANIMAL_ICONS: Readonly<Record<AnimalIconKey, ComponentType<AnimalIconProps>>> = {
  deer: IconDeer,
  bear: IconBear,
  turkey: IconTurkey,
  duck: IconDuck,
  bird: IconFeather,
  squirrel: IconSquirrel,
  paw: IconPaw,
  hog: IconPig,
};
