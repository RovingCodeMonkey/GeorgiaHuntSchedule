import '@mantine/core/styles/Radio.layer.css';
import '@mantine/core/styles/RadioCard.layer.css';
import '@mantine/core/styles/RadioIndicator.layer.css';
import { MAX_ASK_REPORT_REASON, MAX_SIGHTING_NOTE, MAX_SIGHTING_PLACE, type NearbySaw } from '@ga-hunts/api/nearby';
import type { NearbyAskViewDto } from '@ga-hunts/api/rpc';
import { tripMoment } from '@ga-hunts/api/trip-events';
import {
  Alert,
  Anchor,
  Box,
  Button,
  Center,
  Group,
  Loader,
  Modal,
  Paper,
  Radio,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlertTriangle, IconCheck, IconFlag } from '@tabler/icons-react';
import { getRouteApi } from '@tanstack/react-router';
import { useEffect, useState, type JSX } from 'react';
import { ApiError, api, unwrap } from '../../api/client';
import { AnchorLink } from '../../components/AnchorLink';
import { EmptyState } from '../../components/EmptyState';
import { BackShell } from '../../components/layout/BackShell';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useTouch } from '../../trips/useTouch';

const route = getRouteApi('/signed-in/trips/seen/$askId');

/** "Have you seen Sam?" page for an opted-in nearby hunter (`/trips/seen/$askId`). */
export function SeenPage(): JSX.Element {
  const { askId } = route.useParams();
  const id = Number(askId);
  const validId = Number.isInteger(id) && id > 0;
  const [ask, setAsk] = useState<NearbyAskViewDto | null>(null);
  const [error, setError] = useState<string | null>(validId ? null : 'This request could not be found.');
  const [loading, setLoading] = useState(validId);
  /** It didn't come (no signal, the site down), so asking again can help. */
  const [canRetry, setCanRetry] = useState(false);
  /** Goes up with each "Try again". */
  const [attempt, setAttempt] = useState(0);
  const { touch } = useTouch();
  const radio = { body: { alignItems: 'center' }, label: { ...touch, display: 'flex', alignItems: 'center' } };
  const [saw, setSaw] = useState<NearbySaw>('person');
  const [placeWords, setPlaceWords] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reporting, setReporting] = useState(false);

  useDocumentTitle(ask ? `Have you seen ${ask.first_name}?` : 'Nearby request');

  useEffect(() => {
    if (!validId) return;
    let active = true;
    unwrap(api.nearby[':askId'].$get({ param: { askId: String(id) } }))
      .then((res) => {
        if (active) setAsk(res.ask);
      })
      .catch((err: unknown) => {
        if (!active) return;
        const missing = err instanceof ApiError && err.status === 404;
        setError(missing ? 'This request could not be found.' : 'Could not load this request.');
        setCanRetry(!missing);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, validId, attempt]);

  const submitAnswer = async (): Promise<void> => {
    if (!ask) return;
    setSubmitting(true);
    try {
      const res = await unwrap(
        api.nearby[':askId'].$post({
          param: { askId: String(ask.id) },
          json: {
            saw,
            ...(placeWords.trim() ? { place_words: placeWords.trim() } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          },
        }),
      );
      setAsk(res.ask);
      notifications.show({
        color: 'green',
        message:
          saw === 'neither' ? 'Thanks for letting us know.' : 'Thank you. We shared this sighting with their group.',
      });
    } catch (err) {
      notifications.show({
        color: 'red',
        message: err instanceof ApiError ? err.message : 'Could not save your answer.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const submitReport = async (): Promise<void> => {
    if (!ask || !reportReason.trim()) return;
    setReporting(true);
    try {
      await unwrap(
        api.nearby[':askId'].report.$post({
          param: { askId: String(ask.id) },
          json: { reason: reportReason.trim() },
        }),
      );
      setAsk({ ...ask, reported: true });
      setReportOpen(false);
      setReportReason('');
      notifications.show({
        color: 'green',
        message: 'Report sent. We emailed the account owner a link to stop this request, and staff will look at it.',
      });
    } catch (err) {
      notifications.show({
        color: 'red',
        message: err instanceof ApiError ? err.message : 'Could not submit report.',
      });
    } finally {
      setReporting(false);
    }
  };

  if (loading) {
    return (
      <BackShell
        title="Nearby request"
        back="trips"
        share={false}
        body={
          <Center p="xl">
            <Loader role="status" aria-label="Loading request" />
          </Center>
        }
      />
    );
  }

  if (error || !ask) {
    return (
      <BackShell
        title="Nearby request"
        back="trips"
        share={false}
        body={
          <Box p="md">
            <EmptyState
              title={error ?? 'This request could not be found.'}
              action={
                canRetry ? (
                  <Button
                    style={touch}
                    onClick={() => {
                      setError(null);
                      setLoading(true);
                      setAttempt((n) => n + 1);
                    }}
                  >
                    Try again
                  </Button>
                ) : (
                  <AnchorLink to="/trips">Your trips</AnchorLink>
                )
              }
            />
          </Box>
        }
      />
    );
  }

  const closed = ask.status !== 'open';
  const now = new Date();

  return (
    <BackShell
      title={`Have you seen ${ask.first_name}?`}
      back="trips"
      share={false}
      body={
        <Box p="md" maw={560} mx="auto">
          <Stack gap="md">
            <Paper withBorder radius="md" p="md">
              <Stack gap="xs">
                <Title order={2} size="h4">
                  Have you seen {ask.first_name}?
                </Title>
                <Text size="sm">
                  Area: <strong>{ask.area_label}</strong>
                </Text>
                <Text size="sm">Overdue since {tripMoment(ask.overdue_since, now)}</Text>
                {ask.vehicle_line && <Text size="sm">Vehicle: {ask.vehicle_line}</Text>}
                <Text size="xs" c="dimmed">
                  You received this because you opted in to nearby safety requests. We do not share their last name,
                  phone number, full tag, trip name, or exact coordinates.
                </Text>
              </Stack>
            </Paper>

            {closed && (
              <Alert color="green" icon={<IconCheck size={18} />} role="status">
                {ask.status === 'stopped'
                  ? 'This request has been stopped. Thank you for keeping an eye out.'
                  : `All clear: ${ask.first_name} is safe, or their group ended this request. Thank you for keeping an eye out.`}
              </Alert>
            )}

            {!closed && ask.my_answer && (
              <Alert color="blue" icon={<IconCheck size={18} />} role="status">
                You answered:{' '}
                <strong>
                  {ask.my_answer.saw === 'person'
                    ? `Saw ${ask.first_name}`
                    : ask.my_answer.saw === 'vehicle'
                      ? 'Saw their vehicle'
                      : 'Did not see them'}
                </strong>
                {ask.my_answer.place_words ? ` at ${ask.my_answer.place_words}` : ''}. Thank you.
              </Alert>
            )}

            {!closed && !ask.my_answer && (
              <Paper withBorder radius="md" p="md">
                <Stack gap="md">
                  <Radio.Group
                    label="What did you see?"
                    value={saw}
                    onChange={(v) => {
                      switch (v) {
                        case 'person':
                        case 'vehicle':
                        case 'neither':
                          setSaw(v);
                          break;
                      }
                    }}
                  >
                    <Stack gap={touch ? 0 : 'xs'} mt="xs">
                      <Radio value="person" label={`I saw ${ask.first_name}`} styles={radio} />
                      <Radio value="vehicle" label="I saw their vehicle" styles={radio} />
                      <Radio value="neither" label="I haven’t seen them" styles={radio} />
                    </Stack>
                  </Radio.Group>
                  {saw !== 'neither' && (
                    <>
                      <TextInput
                        label="Where? (optional)"
                        placeholder="Gate 4, north trailhead, etc."
                        maxLength={MAX_SIGHTING_PLACE}
                        value={placeWords}
                        {...(touch && { styles: { input: touch } })}
                        onChange={(e) => {
                          setPlaceWords(e.currentTarget.value);
                        }}
                      />
                      <Textarea
                        label="Short note (optional)"
                        placeholder="Direction they were heading, time you saw them..."
                        maxLength={MAX_SIGHTING_NOTE}
                        minRows={2}
                        value={note}
                        onChange={(e) => {
                          setNote(e.currentTarget.value);
                        }}
                      />
                    </>
                  )}
                  <Button style={touch} loading={submitting} onClick={() => void submitAnswer()}>
                    Send answer
                  </Button>
                </Stack>
              </Paper>
            )}

            <Text size="sm" c="dimmed">
              If there is an emergency, call{' '}
              <Anchor href="tel:911" inherit fw={600}>
                911
              </Anchor>
              . This site can’t call for you.
            </Text>

            {ask.reported ? (
              <Text size="sm" c="dimmed">
                You reported this request.
              </Text>
            ) : (
              <Group justify="flex-start">
                <Button
                  variant="subtle"
                  color="gray"
                  size="xs"
                  style={touch}
                  leftSection={<IconFlag size={14} />}
                  onClick={() => {
                    setReportOpen(true);
                  }}
                >
                  Report this request
                </Button>
              </Group>
            )}
          </Stack>

          <Modal
            opened={reportOpen}
            onClose={() => {
              setReportOpen(false);
            }}
            title="Report this request"
          >
            <Stack gap="md">
              <Alert color="yellow" icon={<IconAlertTriangle size={18} />}>
                Reporting emails the account owner a link to stop this request, and shows staff the request and your
                reason.
              </Alert>
              <Textarea
                label="Why are you reporting this request?"
                required
                maxLength={MAX_ASK_REPORT_REASON}
                minRows={3}
                value={reportReason}
                onChange={(e) => {
                  setReportReason(e.currentTarget.value);
                }}
              />
              <Group justify="flex-end">
                <Button
                  variant="default"
                  style={touch}
                  onClick={() => {
                    setReportOpen(false);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  color="red"
                  style={touch}
                  disabled={!reportReason.trim()}
                  loading={reporting}
                  onClick={() => void submitReport()}
                >
                  Send report
                </Button>
              </Group>
            </Stack>
          </Modal>
        </Box>
      }
    />
  );
}
