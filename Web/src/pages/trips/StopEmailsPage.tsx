import { Alert, Button, Text } from '@mantine/core';
import { IconAlertCircle, IconCircleCheck } from '@tabler/icons-react';
import { useLocation } from '@tanstack/react-router';
import { useState, type JSX } from 'react';
import { api, ApiError, unwrap } from '../../api/client';
import { AuthLayout } from '../auth/AuthLayout';

/**
 * "Stop these emails" from an email to someone following a trip (`/t/stop#<key>`), without signing in. Opening the page
 * stops nothing: mail programs open links by themselves.
 */
export function StopEmailsPage(): JSX.Element {
  const key = useLocation({ select: (l) => l.hash });
  return <StopEmails key={key} linkKey={key} />;
}

function StopEmails({ linkKey }: { readonly linkKey: string }): JSX.Element {
  const [state, setState] = useState<'asking' | 'sending' | 'failed' | 'stopped' | 'gone'>(
    linkKey === '' ? 'gone' : 'asking',
  );
  const stop = async (): Promise<void> => {
    setState('sending');
    try {
      await unwrap(api.follow.stop.$post({ json: { key: linkKey } }));
      setState('stopped');
    } catch (error) {
      setState(error instanceof ApiError && error.status === 404 ? 'gone' : 'failed');
    }
  };
  if (state === 'gone') {
    return (
      <AuthLayout title="This link has stopped working">
        <Text size="sm">The trip is over, or its link was turned off. We won’t email you about it any more.</Text>
      </AuthLayout>
    );
  }
  if (state === 'stopped') {
    return (
      <AuthLayout title="No more emails">
        <Alert color="green" icon={<IconCircleCheck size={18} />} role="status">
          We won’t email you about this trip any more, not even if they are overdue. The link to the trip still works.
        </Alert>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout title="Stop these emails?">
      {state === 'failed' && (
        <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
          That didn’t go out. Check your signal, then tap again.
        </Alert>
      )}
      <Text size="sm">
        We’d no longer email you about this trip: not when they check in, and not if they are overdue. You can still
        open the link to the trip.
      </Text>
      <Button loading={state === 'sending'} onClick={() => void stop()}>
        Stop these emails
      </Button>
    </AuthLayout>
  );
}
