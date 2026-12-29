import { audienceCountLabel } from '@ga-hunts/api/nearby';
import type { NearbyAskCreateResponse, NearbyAskPreviewDto } from '@ga-hunts/api/rpc';
import { Alert, Button, Loader, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlertCircle, IconBroadcast } from '@tabler/icons-react';
import { useEffect, useEffectEvent, useState, type JSX } from 'react';
import { ApiError } from '../../api/client';
import { useTouch } from '../../trips/useTouch';
import { TripSheet } from './TripSheet';

/**
 * Confirmation sheet for asking other opted-in groups/hunters in the area about someone 3+ hours overdue.
 * Shows the exact audience count and what is (and isn't) shared.
 */
export function AskSheet({
  firstName,
  loadPreview,
  sendAsk,
  onSent,
  onClose,
}: {
  readonly firstName: string;
  readonly loadPreview: () => Promise<NearbyAskPreviewDto>;
  readonly sendAsk: () => Promise<NearbyAskCreateResponse>;
  readonly onSent: (result: NearbyAskCreateResponse) => void;
  readonly onClose: () => void;
}): JSX.Element {
  const { touch } = useTouch();
  const [preview, setPreview] = useState<NearbyAskPreviewDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // Asked once as the sheet opens: the page around it is drawn again every few seconds, with new functions each time.
  const load = useEffectEvent(loadPreview);
  useEffect(() => {
    let active = true;
    load()
      .then((data) => {
        if (active) setPreview(data);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Could not check who is nearby right now.');
      });
    return () => {
      active = false;
    };
  }, []);

  const submit = async (): Promise<void> => {
    setSending(true);
    setError(null);
    try {
      const result = await sendAsk();
      notifications.show({
        color: 'green',
        message:
          result.recipient_count === 0
            ? 'Request recorded, though no opted-in hunters are in the area right now.'
            : `Asked ${audienceCountLabel(result.other_groups, result.hunters)} in the area.`,
      });
      onSent(result);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send this request. Try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <TripSheet
      title={preview?.area_label ? `Ask other groups near ${preview.area_label}` : 'Ask other groups nearby'}
      onClose={onClose}
      footer={
        <>
          <Button variant="default" style={touch} onClick={onClose}>
            Cancel
          </Button>
          <Button
            leftSection={<IconBroadcast size={18} />}
            style={touch}
            disabled={!preview?.eligible}
            loading={sending}
            onClick={() => void submit()}
          >
            Send request
          </Button>
        </>
      }
    >
      <Stack gap="md">
        {error && (
          <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
            {error}
          </Alert>
        )}
        {!preview && !error && (
          <Stack align="center" py="md">
            <Loader size="sm" />
            <Text size="sm" c="dimmed">
              Checking who has opted in nearby…
            </Text>
          </Stack>
        )}
        {preview && !preview.eligible && (
          <Alert color="yellow" icon={<IconAlertCircle size={18} />} role="status">
            {preview.reason ?? 'Other groups cannot be asked about this person right now.'}
          </Alert>
        )}
        {preview && preview.eligible && (
          <>
            <Text size="sm">
              Who will hear: <strong>{audienceCountLabel(preview.other_groups, preview.hunters)}</strong>
              {preview.recipient_count > 0 ? ` (${String(preview.recipient_count)} opted-in hunters total).` : '.'}
            </Text>
            <Stack gap={4}>
              <Text size="sm" fw={600}>
                What we share:
              </Text>
              <Text size="sm">• First name only ({preview.first_name || firstName})</Text>
              <Text size="sm">• General area ({preview.area_label})</Text>
              {preview.vehicle_line && <Text size="sm">• Vehicle: {preview.vehicle_line}</Text>}
              <Text size="sm">• How long they have been overdue</Text>
            </Stack>
            <Text size="xs" c="dimmed">
              We never share their last name, phone number, full license tag, trip name, other members, or exact
              coordinates. {preview.first_name || firstName} will also get an email right away with a link to stop this
              request.
            </Text>
          </>
        )}
      </Stack>
    </TripSheet>
  );
}
