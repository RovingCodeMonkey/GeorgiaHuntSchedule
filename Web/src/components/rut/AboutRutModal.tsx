import { Center, Loader, Modal, Text } from '@mantine/core';
import { lazy, Suspense, type JSX } from 'react';
import { useRut } from '../../api/queries';
import { QueryErrorAlert } from '../QueryErrorAlert';

const AboutRutBody = lazy(() => import('./AboutRutBody').catch(() => ({ default: NotLoaded })));

/** Its file didn't come: no signal, or a new version of the site since this page was opened. */
function NotLoaded(): JSX.Element {
  return <Text size="sm">This didn’t load. Reload the page and try again.</Text>;
}

const loading = (
  <Center py="lg">
    <Loader size="sm" />
  </Center>
);

/** Where the rut dates come from, how stages are worked out, and every county's peak week. */
export function AboutRutModal({
  opened,
  onClose,
}: {
  readonly opened: boolean;
  readonly onClose: () => void;
}): JSX.Element {
  const rut = useRut(opened);
  return (
    <Modal opened={opened} onClose={onClose} title="About the rut map" size="lg">
      {rut.isPending ? (
        loading
      ) : rut.isError ? (
        <QueryErrorAlert
          title="Couldn't load the rut map"
          error={rut.error}
          onRetry={() => {
            void rut.refetch();
          }}
        />
      ) : rut.data.source === null ? (
        <Text size="sm">No rut map is loaded yet.</Text>
      ) : (
        <Suspense fallback={loading}>
          <AboutRutBody data={rut.data} source={rut.data.source} />
        </Suspense>
      )}
    </Modal>
  );
}
