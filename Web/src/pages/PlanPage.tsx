import '@mantine/core/styles/Grid.layer.css';
import { daysWithin, huntDays, intersectDays, normalizeDays, type DayRange } from '@ga-hunts/api/days';
import { decodePlanLink } from '@ga-hunts/api/plan-link';
import type { BulkMarksResponse, PlanApplicationDto, PlanResolveResponse, PreviousMarkDto } from '@ga-hunts/api/rpc';
import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Checkbox,
  Container,
  Grid,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconCalendar,
  IconDownload,
  IconMapPin,
  IconSwitchHorizontal,
  IconX,
} from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getRouteApi, useNavigate } from '@tanstack/react-router';
import { useMemo, useState, type JSX } from 'react';
import { api, unwrap } from '../api/client';
import { saveBlob } from '../api/download';
import { isPausedWithoutData } from '../api/queryState';
import { areaPageLink, SEARCH_LINK } from '../app/addresses';
import { useMe, usePageUserId } from '../auth/session';
import { overlaps, overlapText } from '../calendar/conflicts';
import { buildCalendar, goingEvents, icsFileName } from '../calendar/ics';
import { AnchorLink } from '../components/AnchorLink';
import { ButtonLink } from '../components/ButtonLink';
import { CorpsLine } from '../components/corps/CorpsProject';
import { EmptyState } from '../components/EmptyState';
import { PageShell } from '../components/layout/PageShell';
import { NoticeBadges } from '../components/notices/NoticeBadges';
import { OfflineUnavailableState } from '../components/OfflineUnavailableState';
import { QueryErrorAlert } from '../components/QueryErrorAlert';
import { LandChangeBadge } from '../components/results/LandChangeBadge';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useToday } from '../hooks/useToday';
import { daysOf, daysSummary, wholeHunt } from '../marks/days';
import { MARK_LABELS, type HuntMarkDto } from '../marks/marks';
import { useFreeDays } from '../marks/useFreeDays';
import { MARKS_KEY, useMyMarks } from '../marks/useMarks';
import { noticePlaceOf } from '../notices/notices';
import { dateRangeLabel } from '../search/format';

const percentLabel = (rate: number): string => `${String(Math.round(rate * 100))}%`;

const planRoute = getRouteApi('/plan');

type PlanMarkChoice = 'going' | 'interested';

interface SavedSummary {
  readonly goingCount: number;
  readonly interestedCount: number;
  readonly savedMarks: readonly HuntMarkDto[];
  readonly previous: readonly PreviousMarkDto[];
  readonly pagesByHunt: ReadonlyMap<number, number>;
}

/** Counts inclusive calendar days across ranges. */
function rangeDayCount(ranges: readonly DayRange[]): number {
  let total = 0;
  for (const r of normalizeDays(ranges)) {
    const start = Date.parse(`${r.from}T00:00:00Z`);
    const end = Date.parse(`${r.to}T00:00:00Z`);
    if (end >= start) total += Math.round((end - start) / 86_400_000) + 1;
  }
  return total;
}

/** True if any day covered by `ranges` is NOT inside `freeDays`. */
function hasNonFreeDay(ranges: readonly DayRange[], freeDays: readonly DayRange[]): boolean {
  if (freeDays.length === 0 || ranges.length === 0) return false;
  return !daysWithin(ranges, freeDays);
}

/** Returns count of new days a Going hunt would add onto an existing Going mark with specific days. */
function extraDaysCount(existing: HuntMarkDto | undefined, planned: readonly DayRange[] | null): number {
  if (existing?.status !== 'going' || existing.days === null || !planned || planned.length === 0) return 0;
  const before = new Set(daysOf(existing.days));
  let added = 0;
  for (const d of daysOf(planned)) {
    if (!before.has(d)) added += 1;
  }
  return added;
}

/** Finds the most specific quota application rule matching a hunt (tag-specific first, then animal default). */
function applicationForQuotaHunt(
  hunt: { readonly animal: string; readonly specifications: readonly string[] },
  applications: readonly PlanApplicationDto[],
): PlanApplicationDto | undefined {
  return (
    applications.find((a) => a.animal === hunt.animal && a.tag !== null && hunt.specifications.includes(a.tag)) ??
    applications.find((a) => a.animal === hunt.animal && a.tag === null)
  );
}

/**
 * Stateless hunt plan review page (`/plan?p=<code>`). Never loads sign-in code (design rule 8);
 * signed-out visitors are sent to `/login?redirect=/plan?p=<code>` and nothing saves automatically.
 */
export function PlanPage(): JSX.Element {
  // What is picked, and Undo after a save (it writes the user's earlier marks back), are never the next user's. What someone
  // picks before the site has said who they are stays.
  const user = usePageUserId();
  const [page, setPage] = useState({ user, users: 0 });
  if (page.user !== user) setPage({ user, users: page.user === null ? page.users : page.users + 1 });
  return <PlanReview key={page.users} />;
}

function PlanReview(): JSX.Element {
  useDocumentTitle('Review your hunt plan');
  const { p } = planRoute.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const today = useToday();
  const me = useMe();
  const authPending = me.isPending;
  const signedIn = Boolean(me.data?.user);
  const { marks } = useMyMarks();
  const { days: freeDays } = useFreeDays(signedIn);

  const decoded = useMemo(() => decodePlanLink(p), [p]);
  const seasonFreeDays = useMemo(() => {
    if (!decoded.ok || freeDays.length === 0) return [];
    const y = decoded.data.season;
    return intersectDays(freeDays, [{ from: `${String(y)}-07-01`, to: `${String(y + 1)}-06-30` }]);
  }, [decoded, freeDays]);

  const resolveQuery = useQuery({
    queryKey: ['plan-resolve', p ?? '', today],
    queryFn: () => {
      if (!decoded.ok) throw new Error('Invalid plan link');
      return unwrap(
        api.plans.resolve.$post({
          json: {
            season: decoded.data.season,
            items: decoded.data.items.map((item) => ({
              hunt_id: item.huntId,
              first_date: item.startDate ?? '1900-01-01',
              days: item.days ? [...item.days] : null,
            })),
          },
        }),
      );
    },
    enabled: decoded.ok,
    staleTime: 60_000,
  });

  const [excluded, setExcluded] = useState<Readonly<Record<number, boolean>>>({});
  const [markChoices, setMarkChoices] = useState<Readonly<Record<number, PlanMarkChoice>>>({});
  const [swapIndex, setSwapIndex] = useState<Readonly<Record<number, number>>>({});
  const [replaceExisting, setReplaceExisting] = useState<Readonly<Record<number, boolean>>>({});
  const [quotaChecked, setQuotaChecked] = useState<Readonly<Record<number, boolean>>>({});
  const [saving, setSaving] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedSummary | null>(null);

  const existingByHunt = useMemo(() => new Map(marks.map((m) => [m.hunt_id, m])), [marks]);

  if (!decoded.ok) {
    const message =
      decoded.reason === 'unknown_state'
        ? 'This plan link is for a state this site does not support.'
        : decoded.reason === 'too_long' || decoded.reason === 'too_many'
          ? 'This plan link is too large to open.'
          : decoded.reason === 'empty'
            ? 'No hunt plan was included in this link.'
            : 'This plan link could not be read. It may have been cut off or made with an older version.';
    return (
      <PageShell>
        <Container size="md" py="xl">
          <EmptyState
            icon={<IconMapPin size={36} aria-hidden />}
            title="Could not open this plan"
            action={<ButtonLink {...SEARCH_LINK}>Browse hunting seasons</ButtonLink>}
          >
            {message}
          </EmptyState>
        </Container>
      </PageShell>
    );
  }

  if (resolveQuery.isPending) {
    if (isPausedWithoutData(resolveQuery)) {
      return (
        <PageShell>
          <Container size="md" py="xl">
            <OfflineUnavailableState
              title="This hunt plan isn’t saved offline"
              onRetry={() => void resolveQuery.refetch()}
            />
          </Container>
        </PageShell>
      );
    }
    return (
      <PageShell>
        <Container size="md" py="xl">
          <Group justify="center">
            <Loader role="status" aria-label="Loading hunt plan" />
          </Group>
        </Container>
      </PageShell>
    );
  }

  if (resolveQuery.error) {
    return (
      <PageShell>
        <Container size="md" py="xl">
          <Stack gap="md">
            <QueryErrorAlert
              title="Could not load this hunt plan"
              error={resolveQuery.error}
              onRetry={() => void resolveQuery.refetch()}
            />
            <Group>
              <ButtonLink {...SEARCH_LINK} variant="default">
                Browse hunting seasons
              </ButtonLink>
            </Group>
          </Stack>
        </Container>
      </PageShell>
    );
  }

  const resolved: PlanResolveResponse = resolveQuery.data;
  const paired = resolved.items.map((item, idx) => ({
    ...item,
    mark: decoded.data.items[idx]?.mark ?? 'going',
    days: decoded.data.items[idx]?.days ?? null,
  }));
  const changedItems = paired.filter((i) => i.status === 'changed' || !i.hunt);
  const validItems = paired.filter((i) => i.status === 'current' && i.hunt !== null);
  const regularItems = validItems.filter((i) => i.hunt && !i.hunt.specifications.includes('Quota'));
  const quotaItems = validItems.filter((i) => i.hunt?.specifications.includes('Quota'));

  const activeRegular = regularItems.flatMap((item, idx) => {
    const baseHunt = item.hunt;
    if (!baseHunt) return [];
    const options = [baseHunt, ...item.alternatives];
    const pickedIdx = (swapIndex[idx] ?? 0) % options.length;
    const hunt = options[pickedIdx] ?? baseHunt;
    const mark = markChoices[idx] ?? item.mark;
    const isOut = Boolean(excluded[idx]);
    const rawDays =
      item.days && daysWithin(item.days, huntDays(hunt.start_date, hunt.end_date))
        ? item.days
        : huntDays(hunt.start_date, hunt.end_date);
    const existing = existingByHunt.get(hunt.id);
    const addedDays = mark === 'going' ? extraDaysCount(existing, rawDays) : 0;
    const isReplacing = Boolean(replaceExisting[idx]);
    return [{ item, idx, baseHunt, options, pickedIdx, hunt, mark, isOut, rawDays, existing, addedDays, isReplacing }];
  });

  const activeQuota = quotaItems.flatMap((item) => {
    const hunt = item.hunt;
    if (!hunt) return [];
    const checked = quotaChecked[hunt.id] ?? true;
    const existing = existingByHunt.get(hunt.id);
    const application = applicationForQuotaHunt(hunt, resolved.quota_applications);
    const isClosed = application?.status === 'closed';
    return [{ item, hunt, checked, existing, application, isClosed }];
  });

  const openQuota = activeQuota.filter((q) => !q.isClosed);
  const closedApplications = resolved.quota_applications.filter((a) => a.status === 'closed');
  const openApplications = resolved.quota_applications.filter((a) => a.status !== 'closed');

  const saveableRegular = activeRegular.filter((r) => {
    if (r.isOut) return false;
    if (!signedIn || !r.existing) return true;
    if (r.addedDays > 0) return true;
    return r.isReplacing;
  });
  const saveableQuota = openQuota.filter((q) => {
    if (!q.checked) return false;
    return !signedIn || !q.existing;
  });

  const totalToSave = saveableRegular.length + saveableQuota.length;
  const keptRegularCount = activeRegular.filter((r) => !r.isOut).length;
  const totalDays = activeRegular
    .filter((r) => !r.isOut && r.rawDays)
    .reduce((sum, r) => sum + rangeDayCount(r.rawDays ?? []), 0);
  const bonusCount = activeRegular.filter((r) => !r.isOut && r.hunt.specifications.includes('Bonus')).length;

  const firstOpenDeadline = openApplications[0] ?? null;

  const saveLabel = authPending
    ? `Save ${String(totalToSave)} ${totalToSave === 1 ? 'hunt' : 'hunts'}`
    : signedIn
      ? `Save ${String(totalToSave)} ${totalToSave === 1 ? 'hunt' : 'hunts'}`
      : `Sign in to save ${String(totalToSave)} ${totalToSave === 1 ? 'hunt' : 'hunts'}`;

  const handleSave = async (): Promise<void> => {
    if (authPending) return;
    if (!signedIn) {
      const redirect = p ? `/plan?p=${encodeURIComponent(p)}` : '/plan';
      await navigate({ to: '/login', search: { redirect } });
      return;
    }
    if (totalToSave === 0) return;

    setSaving(true);
    setSaveError(null);
    try {
      const rawPayload = [
        ...saveableRegular.map((r) => ({
          hunt_id: r.hunt.id,
          status: r.mark,
          days: r.rawDays ? [...r.rawDays] : null,
          mode:
            r.addedDays > 0 && !r.isReplacing
              ? ('add_days' as const)
              : r.existing && !r.isReplacing
                ? ('skip' as const)
                : ('replace' as const),
        })),
        ...saveableQuota.map((q) => ({
          hunt_id: q.hunt.id,
          status: 'interested' as const,
          days: q.item.days ? [...q.item.days] : null,
          mode: 'skip' as const,
        })),
      ];
      // Deduplicate by hunt_id (e.g. if two rows were swapped onto the same hunt) so PUT /api/me/marks succeeds.
      const modeRank = { skip: 0, add_days: 1, replace: 2 } as const;
      const byHuntId = new Map<number, (typeof rawPayload)[number]>();
      for (const entry of rawPayload) {
        const prev = byHuntId.get(entry.hunt_id);
        if (!prev) {
          byHuntId.set(entry.hunt_id, entry);
          continue;
        }
        const status: PlanMarkChoice = prev.status === 'going' || entry.status === 'going' ? 'going' : 'interested';
        const days = prev.days === null || entry.days === null ? null : normalizeDays([...prev.days, ...entry.days]);
        const mode = modeRank[entry.mode] >= modeRank[prev.mode] ? entry.mode : prev.mode;
        byHuntId.set(entry.hunt_id, { hunt_id: entry.hunt_id, status, days, mode });
      }
      const payload = [...byHuntId.values()];
      const res: BulkMarksResponse = await unwrap(api.me.marks.$put({ json: { marks: payload } }));
      await queryClient.invalidateQueries({ queryKey: MARKS_KEY });
      const pagesByHunt = new Map<number, number>([
        ...saveableRegular.map((r) => [r.hunt.id, r.hunt.source_page] as const),
        ...saveableQuota.map((q) => [q.hunt.id, q.hunt.source_page] as const),
      ]);
      setSaved({
        goingCount: res.marks.filter((m) => m.status === 'going').length,
        interestedCount: res.marks.filter((m) => m.status === 'interested').length,
        savedMarks: res.marks,
        previous: res.previous,
        pagesByHunt,
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save your plan. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleUndo = async (): Promise<void> => {
    if (!saved || saved.previous.length === 0) {
      setSaved(null);
      return;
    }
    setUndoing(true);
    setSaveError(null);
    try {
      await unwrap(
        api.me.marks.$put({
          json: {
            marks: saved.previous.map((prev) => ({
              hunt_id: prev.hunt_id,
              status: prev.status,
              days: prev.days ? [...prev.days] : null,
              mode: 'replace' as const,
            })),
          },
        }),
      );
      await queryClient.invalidateQueries({ queryKey: MARKS_KEY });
      setSaved(null);
      notifications.show({ message: 'Undid the saved plan changes.' });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not undo those changes.');
    } finally {
      setUndoing(false);
    }
  };

  const handleExportIcs = (): void => {
    if (!saved) return;
    const { events } = goingEvents(saved.savedMarks, saved.pagesByHunt);
    if (events.length === 0) {
      notifications.show({ message: 'No dated Going hunts to export.' });
      return;
    }
    const text = buildCalendar(events, `Georgia hunt plan ${String(decoded.data.season)}`, new Date());
    saveBlob(
      new Blob([text], { type: 'text/calendar;charset=utf-8' }),
      icsFileName(`georgia-hunt-plan-${String(decoded.data.season)}`),
    );
  };

  if (saved) {
    const savedGoingIds = saved.savedMarks.filter((m) => m.status === 'going').map((m) => m.hunt_id);
    return (
      <PageShell>
        <Container size="sm" py="xl">
          <Paper withBorder radius="md" p="xl" role="status">
            <Stack gap="md">
              <Title order={1} size="h2">
                Your plan is on your calendar
              </Title>
              <Text fw={600} size="lg">
                {saved.goingCount} Going · {saved.interestedCount} Interested
              </Text>
              <Text c="dimmed">Change days, invite friends, or take a hunt off any time in My hunts.</Text>
              {saveError && (
                <Alert color="red" variant="light">
                  {saveError}
                </Alert>
              )}
              <ButtonLink {...SEARCH_LINK} search={{ view: 'calendar', cal: 'mine' }} fullWidth size="md">
                Open My hunts
              </ButtonLink>
              {savedGoingIds.length > 0 && (
                <ButtonLink to="/trips/new" search={{ hunt: savedGoingIds }} variant="default">
                  Make a trip
                </ButtonLink>
              )}
              <Button
                variant="default"
                leftSection={<IconDownload size={16} aria-hidden />}
                onClick={handleExportIcs}
                disabled={saved.goingCount === 0}
              >
                Export .ics for my phone&apos;s calendar
              </Button>
              <Button
                variant="default"
                leftSection={<IconArrowBackUp size={16} aria-hidden />}
                onClick={() => void handleUndo()}
                loading={undoing}
              >
                Undo
              </Button>
            </Stack>
          </Paper>
        </Container>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <Container size="xl" px={0} pb={88}>
        <Grid gap="xl" align="flex-start">
          <Grid.Col span={{ base: 12, md: 8 }}>
            <Stack gap="md">
              <Stack gap={6}>
                <Title order={1} size="h2">
                  Review your hunt plan
                </Title>
                <Text c="dimmed">
                  Your assistant picked these hunts. The dates, areas, and rules come from this site. Nothing is on your
                  calendar until you save.
                </Text>
                <Text fw={600}>
                  {keptRegularCount} {keptRegularCount === 1 ? 'hunt' : 'hunts'}
                  {bonusCount > 0 ? ` (${bonusCount} Bonus)` : ''}, {totalDays} {totalDays === 1 ? 'day' : 'days'}. No
                  quota drawing needed.
                </Text>
              </Stack>

              {saveError && (
                <Alert color="red" variant="light">
                  {saveError}
                </Alert>
              )}

              {changedItems.length > 0 && (
                <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} aria-hidden />}>
                  <Stack gap={4}>
                    {changedItems.map((c) => (
                      <Text key={c.hunt_id} size="sm">
                        Hunt #{String(c.hunt_id)}: This hunt has changed since the plan was made. It has been left out.
                      </Text>
                    ))}
                  </Stack>
                </Alert>
              )}

              <Stack gap="sm">
                {activeRegular.map((row) => {
                  const { idx, hunt, mark, isOut, rawDays, existing, addedDays, isReplacing, options } = row;
                  const dateLabel = rawDays?.[0]
                    ? dateRangeLabel(rawDays[0].from, rawDays.at(-1)?.to ?? rawDays[0].to)
                    : 'Dates not published';
                  const notFree =
                    signedIn && seasonFreeDays.length > 0 && rawDays ? hasNonFreeDay(rawDays, seasonFreeDays) : false;
                  const excludeSet = new Set([hunt.id]);
                  const pickedDayList =
                    rawDays && rawDays.length > 0
                      ? daysOf(rawDays)
                      : hunt.start_date && hunt.end_date
                        ? wholeHunt(hunt.start_date, hunt.end_date)
                        : [];
                  const conflictNote =
                    signedIn && mark === 'going' && pickedDayList.length > 0
                      ? overlapText(overlaps(marks, excludeSet, pickedDayList))
                      : null;
                  if (isOut) {
                    return (
                      <Paper key={`${idx}-${hunt.id}`} withBorder p="sm" radius="md" style={{ borderStyle: 'dashed' }}>
                        <Group justify="space-between" wrap="nowrap">
                          <Text size="sm" c="dimmed">
                            {dateLabel}: {hunt.location_name} left out
                          </Text>
                          <Button
                            variant="default"
                            size="xs"
                            onClick={() => {
                              setExcluded((prev) => ({ ...prev, [idx]: false }));
                            }}
                          >
                            Put back
                          </Button>
                        </Group>
                      </Paper>
                    );
                  }

                  return (
                    <Paper key={`${idx}-${hunt.id}`} withBorder p="md" radius="md" component="article">
                      <Stack gap="xs">
                        <Group justify="space-between" align="flex-start" wrap="nowrap">
                          <Stack gap={2} style={{ minWidth: 0 }}>
                            <Group gap="xs" wrap="wrap">
                              <Text fw={700} size="sm">
                                {dateLabel}
                              </Text>
                              {rawDays && rawDays.length > 1 && (
                                <Text size="xs" c="dimmed">
                                  ({daysSummary(rawDays, 3)})
                                </Text>
                              )}
                            </Group>
                            <Group gap="xs" wrap="wrap" align="center">
                              {hunt.public_land_id !== null ? (
                                <AnchorLink
                                  {...areaPageLink(hunt.public_land_id, hunt.location_name)}
                                  fw={700}
                                  underline="always"
                                >
                                  {hunt.location_name}
                                </AnchorLink>
                              ) : (
                                <Text fw={700}>{hunt.location_name}</Text>
                              )}
                              <NoticeBadges notices={hunt.notices} place={noticePlaceOf(hunt.location_type)} />
                              <LandChangeBadge change={hunt.land_change} />
                            </Group>
                            <Text size="sm" c="dimmed">
                              {[
                                hunt.counties.join(', '),
                                hunt.weapon_type,
                                hunt.avg_success !== null ? `average success ${percentLabel(hunt.avg_success)}` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </Text>
                            {hunt.corps && <CorpsLine corps={hunt.corps} />}
                          </Stack>
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            aria-label={`Leave out ${hunt.location_name}`}
                            onClick={() => {
                              setExcluded((prev) => ({ ...prev, [idx]: true }));
                            }}
                          >
                            <IconX size={18} aria-hidden />
                          </ActionIcon>
                        </Group>

                        <Group gap={6} wrap="wrap">
                          {hunt.specifications.includes('Bonus') && (
                            <Badge color="green" variant="light">
                              Bonus
                            </Badge>
                          )}
                          {hunt.rut && (
                            <Badge color="orange" variant="light">
                              Peak rut (est.)
                            </Badge>
                          )}
                          {hunt.specifications
                            .filter((t) => t !== 'Bonus' && t !== 'Quota')
                            .slice(0, 3)
                            .map((tag) => (
                              <Badge key={tag} color="gray" variant="light">
                                {tag}
                              </Badge>
                            ))}
                          {addedDays > 0 && (
                            <Badge color="blue" variant="light">
                              +{addedDays} more {addedDays === 1 ? 'day' : 'days'}
                            </Badge>
                          )}
                        </Group>

                        {notFree && (
                          <Alert
                            color="yellow"
                            variant="light"
                            py={6}
                            icon={<IconAlertTriangle size={16} aria-hidden />}
                          >
                            <Text size="sm">Not one of your free days</Text>
                          </Alert>
                        )}

                        {conflictNote && !addedDays && (
                          <Text size="xs" c="orange.8">
                            Overlaps: {conflictNote}
                          </Text>
                        )}

                        {signedIn && existing && addedDays === 0 && (
                          <Group justify="space-between" gap="xs" wrap="wrap">
                            <Text size="xs" c="dimmed">
                              Already marked {MARK_LABELS[existing.status]}
                              {existing.days ? ` (${daysSummary(existing.days, 2)})` : ' (whole hunt)'}. Left alone
                              unless you replace it.
                            </Text>
                            <Switch
                              size="xs"
                              label="Replace"
                              checked={isReplacing}
                              onChange={(event) => {
                                const checked = event.currentTarget.checked;
                                setReplaceExisting((prev) => ({ ...prev, [idx]: checked }));
                              }}
                            />
                          </Group>
                        )}

                        <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                          <SegmentedControl
                            size="sm"
                            aria-label={`Mark for ${hunt.location_name}`}
                            value={mark}
                            onChange={(val) => {
                              setMarkChoices((prev) => ({
                                ...prev,
                                [idx]: val === 'interested' ? 'interested' : 'going',
                              }));
                            }}
                            data={[
                              { label: 'Going', value: 'going' },
                              { label: 'Interested', value: 'interested' },
                            ]}
                          />
                          {options.length > 1 && (
                            <Button
                              variant="subtle"
                              size="xs"
                              leftSection={<IconSwitchHorizontal size={14} aria-hidden />}
                              onClick={() => {
                                setSwapIndex((prev) => ({ ...prev, [idx]: (row.pickedIdx + 1) % options.length }));
                              }}
                            >
                              Swap: {options[(row.pickedIdx + 1) % options.length]?.location_name.replace(/ WMA$/, '')}
                            </Button>
                          )}
                        </Group>
                      </Stack>
                    </Paper>
                  );
                })}
              </Stack>
            </Stack>
          </Grid.Col>

          <Grid.Col span={{ base: 12, md: 4 }}>
            <Stack gap="lg">
              <Box visibleFrom="md">
                <Paper withBorder radius="md" p="md">
                  <Stack gap="xs">
                    <Button
                      fullWidth
                      size="md"
                      onClick={() => void handleSave()}
                      loading={saving || authPending}
                      disabled={signedIn && totalToSave === 0}
                    >
                      {saveLabel}
                    </Button>
                    <Text size="xs" c="dimmed">
                      {signedIn
                        ? 'Your assistant never sees your calendar or your free dates.'
                        : 'You sign in here as usual. Your assistant never sees your password or your calendar.'}
                    </Text>
                  </Stack>
                </Paper>
              </Box>

              {(openQuota.length > 0 || closedApplications.length > 0) && (
                <Stack gap="xs">
                  <Title order={2} size="h4">
                    Worth applying for
                  </Title>
                  {closedApplications.map((app) => (
                    <Text key={`${app.animal}:${app.tag ?? ''}`} size="sm" c="dimmed">
                      {app.text}
                    </Text>
                  ))}
                  {openQuota.length > 0 && (
                    <>
                      <Text size="sm" c="dimmed">
                        These hunts need a quota drawing.
                        {firstOpenDeadline ? ` ${firstOpenDeadline.text}. ` : ' '}
                        Saved as Interested, so they do not fill a weekend unless you are drawn.
                      </Text>
                      <Stack gap="xs">
                        {openQuota.map(({ hunt, checked, existing }) => (
                          <Paper key={hunt.id} withBorder radius="md" p="sm">
                            <Checkbox
                              checked={checked}
                              disabled={signedIn && Boolean(existing)}
                              onChange={(event) => {
                                const next = event.currentTarget.checked;
                                setQuotaChecked((prev) => ({ ...prev, [hunt.id]: next }));
                              }}
                              label={
                                <Stack gap={2}>
                                  <Text fw={600} size="sm">
                                    {hunt.location_name}
                                  </Text>
                                  <Text size="xs" c="dimmed">
                                    {[
                                      hunt.counties.join(', '),
                                      hunt.weapon_type,
                                      dateRangeLabel(hunt.start_date, hunt.end_date),
                                      hunt.avg_success !== null
                                        ? `average success ${percentLabel(hunt.avg_success)}`
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </Text>
                                  {signedIn && existing && (
                                    <Text size="xs" c="dimmed">
                                      Already marked {MARK_LABELS[existing.status]}
                                    </Text>
                                  )}
                                </Stack>
                              }
                            />
                          </Paper>
                        ))}
                      </Stack>
                    </>
                  )}
                </Stack>
              )}

              <Text size="xs" c="dimmed">
                Peak rut is an estimate from{' '}
                {resolved.rut_source ? (
                  <Anchor href={resolved.rut_source.url} target="_blank" rel="noopener noreferrer" underline="always">
                    {resolved.rut_source.name}
                  </Anchor>
                ) : (
                  "Georgia DNR's county rut map"
                )}
                . Success is deer taken per hunter who checked in, averaged over past seasons. Confirm dates in the
                official regulations before you go.
              </Text>
            </Stack>
          </Grid.Col>
        </Grid>

        {/* Mobile sticky save bar */}
        <Box
          hiddenFrom="md"
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            background: 'var(--mantine-color-body)',
            borderTop: '1px solid var(--mantine-color-default-border)',
            padding: '10px 16px',
            zIndex: 20,
          }}
        >
          <Stack gap={4}>
            <Button
              fullWidth
              size="md"
              leftSection={<IconCalendar size={16} aria-hidden />}
              onClick={() => void handleSave()}
              loading={saving || authPending}
              disabled={signedIn && totalToSave === 0}
            >
              {saveLabel}
            </Button>
          </Stack>
        </Box>
      </Container>
    </PageShell>
  );
}
