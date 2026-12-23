import '@mantine/core/styles/Mark.layer.css';
import { Alert, Button, Group, Mark, Stack, Table, Text } from '@mantine/core';
import { IconFileImport } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
import { usePublicLands } from '../../../admin/api';
import { whenLabel } from '../../../admin/format';
import { compareWithPending } from '../../../admin/pending';
import { ConfirmButton, ErrorAlert } from '../../../admin/ui';
import type { AdminHuntDetailDto } from '@ga-hunts/api/rpc';

/**
 * A later import's version of this staff-edited hunt, beside the hunt's own values: staff use it
 * (the hunt becomes that import's booklet row again) or keep their values (that version isn't
 * offered again). Each button shows only with its permission.
 */
export function PendingImportPanel({
  hunt,
  onAccept,
  onDismiss,
  canAccept,
  canDismiss,
}: {
  readonly hunt: AdminHuntDetailDto;
  readonly onAccept: () => Promise<unknown>;
  readonly onDismiss: () => Promise<unknown>;
  readonly canAccept: boolean;
  readonly canDismiss: boolean;
}): JSX.Element | null {
  const lands = usePublicLands();
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const pending = hunt.pending_import;
  if (!pending) return null;

  const landName = (id: number | null): string =>
    id === null ? 'None' : (lands.data?.find((l) => l.id === id)?.name ?? `#${String(id)}`);
  const rows = compareWithPending(hunt, pending.values, landName);
  const changed = rows.filter((r) => r.changed);
  const shown = showAll ? rows : changed;

  const dismiss = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onDismiss();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Alert
      color="blue"
      icon={<IconFileImport size={18} />}
      title={`Import #${String(pending.import_id)} (${whenLabel(pending.imported_at)}) has newer booklet data for this hunt`}
    >
      <Stack gap="sm">
        <Text size="sm">
          This hunt was edited by staff, so the import didn&apos;t change it. Compare the two and choose which to keep.
          {changed.length === 0 && ' The values are the same.'}
        </Text>
        <Table.ScrollContainer type="native" tabIndex={0} minWidth={480}>
          <Table striped withTableBorder fz="sm" verticalSpacing={4}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col">Field</Table.Th>
                <Table.Th scope="col">This hunt</Table.Th>
                <Table.Th scope="col">The import</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {shown.map((r) => (
                <Table.Tr key={r.label}>
                  <Table.Th scope="row" fw={500}>
                    {r.label}
                    {r.changed && (
                      <Text span size="xs" c="dimmed">
                        {' '}
                        (changed)
                      </Text>
                    )}
                  </Table.Th>
                  <Table.Td style={{ whiteSpace: 'pre-wrap' }}>{r.current}</Table.Td>
                  <Table.Td style={{ whiteSpace: 'pre-wrap' }}>
                    {r.changed ? <Mark>{r.incoming}</Mark> : r.incoming}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        {rows.length > changed.length && (
          <Button
            variant="subtle"
            size="compact-sm"
            onClick={() => {
              setShowAll((v) => !v);
            }}
            style={{ alignSelf: 'flex-start' }}
          >
            {showAll ? 'Show changed fields only' : 'Show all fields'}
          </Button>
        )}
        <ErrorAlert error={error} />
        {(canAccept || canDismiss) && (
          <Group gap="sm">
            {canAccept && (
              <ConfirmButton
                label="Use the import's data"
                color="blue"
                variant="filled"
                title="Use the import's data?"
                message="This hunt takes the import's values, your edits are replaced, and later imports update it like any booklet row."
                confirmLabel="Use the import's data"
                onConfirm={onAccept}
              />
            )}
            {canDismiss && (
              <Button variant="default" loading={busy} onClick={() => void dismiss()}>
                Keep this hunt&apos;s values
              </Button>
            )}
          </Group>
        )}
      </Stack>
    </Alert>
  );
}
