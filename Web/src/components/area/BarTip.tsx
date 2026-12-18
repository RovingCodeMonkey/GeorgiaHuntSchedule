import { Tooltip } from '@mantine/core';
import { useClickOutside } from '@mantine/hooks';
import { useState, type CSSProperties, type JSX } from 'react';

/**
 * One bar on a timeline strip (a season, a rut stage) as a button whose dates show in a tooltip. The
 * tooltip opens on hover, on keyboard focus and on a tap, so phones can read it too; Escape, moving
 * away or tapping elsewhere closes it. The label is also the button's accessible name.
 */
export function BarTip({
  label,
  className,
  style,
}: {
  readonly label: string;
  readonly className: string | undefined;
  readonly style: CSSProperties;
}): JSX.Element {
  const [opened, setOpened] = useState(false);
  const show = (): void => {
    setOpened(true);
  };
  const hide = (): void => {
    setOpened(false);
  };
  // iOS doesn't move focus off a tapped button, so a tap elsewhere has to close it.
  const ref = useClickOutside<HTMLButtonElement>(hide, ['mousedown', 'touchstart']);
  return (
    <Tooltip label={label} withArrow opened={opened}>
      <button
        ref={ref}
        type="button"
        className={className}
        style={style}
        aria-label={label}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={show}
        onKeyDown={(event) => {
          if (event.key === 'Escape') hide();
        }}
      />
    </Tooltip>
  );
}
