import { Alert, Button, Center, Loader, Text } from '@mantine/core';
import { IconCheck, IconAlertCircle } from '@tabler/icons-react';
import { useLocation } from '@tanstack/react-router';
import { useEffect, useState, type JSX } from 'react';
import { ApiError, api, unwrap } from '../../api/client';
import { AnchorLink } from '../../components/AnchorLink';
import { AuthLayout } from '../auth/AuthLayout';

/**
 * Signed link destination from the owner email (`/t/stop-ask#<key>`). Stops an active nearby ask immediately without
 * requiring sign-in; the key stays in the URL hash fragment so it is never sent in HTTP requests or logged.
 */
export function StopAskPage(): JSX.Element {
  const routeHash = useLocation({ select: (l) => l.hash });
  const [key] = useState(() => (routeHash || window.location.hash).replace(/^#/, ''));
  const [state, setState] = useState<'idle' | 'busy' | 'stopped' | 'already' | 'error'>(key ? 'idle' : 'error');
  const [error, setError] = useState<string | null>(key ? null : 'This link is missing its key.');

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const stop = async (): Promise<void> => {
    setState('busy');
    setError(null);
    try {
      const res = await unwrap(api.nearby.stop.$post({ json: { key } }));
      setState(res.stopped ? 'stopped' : 'already');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'This link has stopped working.');
      setState('error');
    }
  };

  return (
    <AuthLayout title="Stop nearby request">
      {state === 'idle' && (
        <>
          <Text size="sm">
            Press the button below to stop asking other hunters near you. Everyone who was asked will receive an update
            that the request has ended.
          </Text>
          <Button color="red" mih={44} onClick={() => void stop()}>
            Stop this request
          </Button>
        </>
      )}
      {state === 'busy' && <GroupCenter />}
      {state === 'stopped' && (
        <Alert color="green" icon={<IconCheck size={18} />} role="status">
          Stopped. Everyone who was asked has been sent an update.
        </Alert>
      )}
      {state === 'already' && (
        <Alert color="blue" icon={<IconCheck size={18} />} role="status">
          This request was already closed.
        </Alert>
      )}
      {state === 'error' && (
        <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
          {error ?? 'This link has stopped working.'}
        </Alert>
      )}
      <AnchorLink to="/trips">Go to your trips</AnchorLink>
    </AuthLayout>
  );
}

function GroupCenter(): JSX.Element {
  return (
    <Center py="md">
      <Loader size="sm" role="status" aria-label="Stopping request" />
    </Center>
  );
}
