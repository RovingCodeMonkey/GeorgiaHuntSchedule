import type { FriendDto } from '@ga-hunts/api/rpc';
import { Drawer, Loader, Popover, UnstyledButton } from '@mantine/core';
import { IconCalendarEvent } from '@tabler/icons-react';
import { lazy, Suspense, type JSX, type ReactNode } from 'react';
import { myBarAccessibleName, myBarDetail, myBarLink, planBarKey, type MyBar } from '../../calendar/mine';
import { namesLabel } from '../../calendar/highlights';
import { spanColumns } from '../../calendar/spans';
import { weaponColor, weaponStyle } from '../../calendar/weapons';
import type { CalendarRange } from '../../calendar/window';
import { MARK_LABELS } from '../../marks/marks';
import type { SearchState } from '../../search/schema';
import { useCalendarReturn } from '../../state/calendarReturn';
import { AnchorLink } from '../AnchorLink';
import classes from './Calendar.module.css';
import type { PlanRequest } from './usePlanSheet';

const PlanPopover = lazy(() => import('./PlanPopover'));

export interface MyHuntBarProps {
  readonly bar: MyBar;
  readonly week: CalendarRange;
  /** Today's column (1–7) when today is in the week, for its tint. */
  readonly todayColumn: number | null;
  readonly weaponOrder: readonly string[];
  readonly wide: boolean;
  /** The calendar's search, remembered for the List's "Back to My hunts". */
  readonly search: SearchState;
  /** Friends Going on the same hunt on some of the same days: "w/ Sam". */
  readonly companions?: readonly FriendDto[];
  /** A Going hunt sharing days with another Going hunt: "⚠ Overlap". */
  readonly clash?: boolean;
  /** The hunt year shown. */
  readonly season: number;
  /** Whether this bar's small calendar is open (one at a time, `MyHuntsPane` keeps which). */
  readonly planOpen: boolean;
  readonly onPlanOpen: (open: boolean) => void;
  /** Up to 48em: the small calendar is a bottom sheet, with 44 px targets. */
  readonly sheet: boolean;
  /** "Invite friends, more…": the full plan sheet. */
  readonly onMore: (request: PlanRequest) => void;
  /** After a save: focus the hunt's bar again (it may have moved or gone). */
  readonly onSaved: (huntId: number, from: string) => void;
}

/** Whether the bar's mark word ("Going", "Interested") fits beside its icon: two days on desktop, three on phones. */
const wordFits = (days: number, wide: boolean): boolean => days >= (wide ? 2 : 3);

/**
 * One of My hunts' bars: a hunt's days in the week, coloured by weapon, solid for Going and outlined
 * for Interested. Rounded where the range starts or ends this week, flat with ‹ or › where it runs on.
 * Two targets: the hunt's name links to its area page (or the List for a hunt without a public land),
 * with the weapon and days under it, "⚠ Overlap" before it and "w/ Sam" after; the bar itself is a
 * button ("Change days: …") showing the mark and a calendar icon, that opens the small calendar to
 * change the days and Interested or Going (a popover on desktop, a bottom sheet up to 48em).
 */
export function MyHuntBar({
  bar,
  week,
  todayColumn,
  weaponOrder,
  wide,
  search,
  companions = [],
  clash = false,
  season,
  planOpen,
  onPlanOpen,
  sheet,
  onMore,
  onSaved,
}: MyHuntBarProps): JSX.Element {
  const remember = useCalendarReturn((s) => s.set);
  const { start, end } = spanColumns(bar, week);
  const offset = wide ? 1 : 0;
  const barClass = [
    classes.bar,
    classes.planBar,
    bar.opens ? classes.opens : '',
    bar.closes ? classes.closes : '',
    bar.mark.status === 'interested' ? classes.interested : '',
  ]
    .filter(Boolean)
    .join(' ');
  const link = myBarLink(bar);
  const name = [
    myBarAccessibleName(bar),
    ...(companions.length > 0 ? [`with ${namesLabel(companions, companions.length)}`] : []),
    ...(clash ? ['overlaps another Going hunt'] : []),
  ].join(', ');
  const linkProps = {
    className: classes.planName,
    fw: 600,
    size: 'sm',
    // Inside the bar's text, so it is told apart by more than colour.
    underline: 'always',
    onClick: () => {
      remember(search);
    },
  } as const;
  const title = (
    <>
      {clash && <span className={`${classes.pill} ${classes.pillWarn}`}>⚠ Overlap</span>}
      {bar.mark.location_name}
    </>
  );
  const close = (): void => {
    onPlanOpen(false);
  };
  const body = planOpen && (
    <Suspense fallback={<Loader size="sm" m="md" role="status" aria-label="Loading the calendar" />}>
      <PlanPopover
        mark={bar.mark}
        season={season}
        month={bar.from}
        touch={sheet}
        onClose={close}
        onSave={(save) => {
          // Close first: saving can move or remove the bar the popover hangs on.
          close();
          void save().then(() => {
            onSaved(bar.mark.hunt_id, bar.range.from);
          });
        }}
        onMore={(request) => {
          close();
          onMore(request);
        }}
      />
    </Suspense>
  );
  const days = end - start + 1;
  const button = (
    <UnstyledButton
      className={classes.planTarget}
      style={{ gridColumn: `${String(start + offset)} / ${String(end + offset + 1)}` }}
      aria-label={`Change days: ${name}`}
      aria-haspopup="dialog"
      aria-expanded={planOpen}
      data-plan-bar={planBarKey(bar)}
      onClick={() => {
        onPlanOpen(!planOpen);
      }}
    >
      <span className={barClass} style={weaponStyle(weaponColor(bar.mark.weapon_type, weaponOrder))} aria-hidden>
        <span className={bar.opens ? undefined : classes.glyph}>{bar.opens ? '' : '‹'}</span>
        <span className={classes.planWord}>
          {wordFits(days, wide) && MARK_LABELS[bar.mark.status]}
          <IconCalendarEvent size={14} />
        </span>
        <span className={bar.closes ? undefined : classes.glyph}>{bar.closes ? '' : '›'}</span>
      </span>
    </UnstyledButton>
  );
  return (
    <div className={`${classes.track} ${classes.planRow}`}>
      {todayColumn !== null && (
        <span
          className={`${classes.todayCell} ${classes.today}`}
          style={{ gridColumn: todayColumn + offset }}
          aria-hidden
        />
      )}
      <span className={classes.label}>
        <span className={classes.labelMain}>
          {link.kind === 'area' ? (
            <AnchorLink
              to="/area/$publicLandId"
              params={{ publicLandId: String(link.publicLandId) }}
              search={{ season: link.season }}
              {...linkProps}
            >
              {title}
            </AnchorLink>
          ) : (
            <AnchorLink to="/" search={link.search} {...linkProps}>
              {title}
            </AnchorLink>
          )}
          {companions.length > 0 && <span className={classes.labelWith}> · w/ {namesLabel(companions)}</span>}
        </span>
        <span className={classes.labelSub}>{myBarDetail(bar)}</span>
      </span>
      {sheet ? (
        <>
          {button}
          <Drawer.Root opened={planOpen} onClose={close} position="bottom" size="auto">
            <Drawer.Overlay />
            {/* Named on the dialog itself: the sheet has no title bar (the body names the hunt). */}
            <Drawer.Content
              aria-label={`Change days: ${bar.mark.location_name}`}
              style={{ maxHeight: '92dvh', borderTopLeftRadius: 16, borderTopRightRadius: 16 }}
            >
              <Drawer.Body pt="md">{body}</Drawer.Body>
            </Drawer.Content>
          </Drawer.Root>
        </>
      ) : (
        <Popover
          opened={planOpen}
          onChange={onPlanOpen}
          width={340}
          position="bottom-start"
          middlewares={{ flip: true, shift: true }}
          withinPortal
          trapFocus
          returnFocus
          shadow="md"
        >
          <Popover.Target>{button}</Popover.Target>
          {/* Named by its target, the bar ("Change days: …"). */}
          <Popover.Dropdown>{body as ReactNode}</Popover.Dropdown>
        </Popover>
      )}
    </div>
  );
}
