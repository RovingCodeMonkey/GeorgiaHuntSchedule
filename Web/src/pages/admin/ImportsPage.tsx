import '@mantine/core/styles/NumberInput.layer.css';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  FileInput,
  Group,
  List,
  Modal,
  NumberInput,
  Paper,
  Stack,
  Switch,
  Table,
  Text,
  Title,
} from '@mantine/core';
import { IconFileTypePdf, IconUpload } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type JSX, type SubmitEvent } from 'react';
import {
  adminWrites,
  BookletVerificationError,
  refreshAfterWrite,
  useImport,
  useImports,
  type BookletImportResult,
} from '../../admin/api';
import { saved, whenLabel } from '../../admin/format';
import { AdminPageHeader, ErrorAlert, QueryView } from '../../admin/ui';
import { can, useMe } from '../../auth/session';
import { BookletPictures } from './BookletPictures';

/** Booklet imports: upload a new booklet, and every past import with its warnings. */
export function ImportsPage(): JSX.Element {
  const user = useMe().data?.user;
  const imports = useImports();
  const [shown, setShown] = useState<number | null>(null);

  return (
    <Stack gap="lg">
      <AdminPageHeader
        title="Booklet imports"
        description="An import replaces matching booklet rows and keeps every staff edit; kept edits are listed as warnings."
      />
      {can(user, { import: ['run'] }) && <UploadBooklet />}
      <BookletPictures canAttach={can(user, { import: ['run'] })} />
      <Stack gap="xs">
        <Title order={2} size="h4">
          History
        </Title>
        <QueryView query={imports}>
          {(runs) => (
            <Table.ScrollContainer type="native" tabIndex={0} minWidth={720}>
              <Table striped verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>When</Table.Th>
                    <Table.Th>Year</Table.Th>
                    <Table.Th>File</Table.Th>
                    <Table.Th ta="right">Updated</Table.Th>
                    <Table.Th ta="right">Added</Table.Th>
                    <Table.Th ta="right">Merged away</Table.Th>
                    <Table.Th>Warnings</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {runs.map((run) => (
                    <Table.Tr key={run.id}>
                      <Table.Td>{whenLabel(run.importedAt)}</Table.Td>
                      <Table.Td>
                        {run.seasonStartYear}–{run.seasonStartYear + 1}
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" lineClamp={1}>
                          {run.sourceFile}
                        </Text>
                      </Table.Td>
                      <Table.Td ta="right">{run.rowsUpdated.toLocaleString()}</Table.Td>
                      <Table.Td ta="right">{run.rowsInserted.toLocaleString()}</Table.Td>
                      <Table.Td ta="right">{run.rowsReplaced.toLocaleString()}</Table.Td>
                      <Table.Td>
                        {run.warningCount > 0 ? (
                          <Button
                            size="compact-sm"
                            variant="light"
                            color="orange"
                            onClick={() => {
                              setShown(run.id);
                            }}
                          >
                            {run.warningCount} warnings
                          </Button>
                        ) : (
                          <Text size="sm" c="dimmed">
                            None
                          </Text>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
        </QueryView>
      </Stack>
      <WarningsDialog
        importId={shown}
        onClose={() => {
          setShown(null);
        }}
      />
    </Stack>
  );
}

function WarningsDialog({
  importId,
  onClose,
}: {
  readonly importId: number | null;
  readonly onClose: () => void;
}): JSX.Element {
  const run = useImport(importId);
  return (
    <Modal opened={importId !== null} onClose={onClose} title="Import warnings" size="lg">
      <QueryView query={run}>
        {(data) => (
          <List size="sm" spacing={4}>
            {data.warnings.map((w, i) => (
              <List.Item key={i}>{w}</List.Item>
            ))}
          </List>
        )}
      </QueryView>
    </Modal>
  );
}

type ImportResult = BookletImportResult;

function UploadBooklet(): JSX.Element {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [season, setSeason] = useState<number | string>('');
  const [useLlm, setUseLlm] = useState(false);
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const submit = async (e: SubmitEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(
        await adminWrites.importBooklet(file, {
          useLlm,
          season: typeof season === 'number' ? season : null,
          force,
        }),
      );
      await refreshAfterWrite(queryClient);
      saved('Booklet imported');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }}>
      <form onSubmit={(e) => void submit(e)}>
        <Stack gap="md">
          <Title order={2} size="h4">
            Import a booklet
          </Title>
          <Group gap="md" align="flex-end" wrap="wrap">
            <FileInput
              label="Regulations PDF"
              placeholder="Choose the booklet"
              accept="application/pdf"
              leftSection={<IconFileTypePdf size={16} />}
              value={file}
              onChange={setFile}
              clearable
              w={{ base: '100%', sm: 320 }}
            />
            <NumberInput
              label="Hunt year"
              description="Found in the booklet when empty"
              placeholder="e.g. 2026"
              min={2000}
              max={2100}
              allowDecimal={false}
              value={season}
              onChange={setSeason}
              w={180}
            />
          </Group>
          <Switch
            label="Fill gaps with the AI model"
            description="Uses the daily AI quota. Off: the parser only."
            checked={useLlm}
            onChange={(e) => {
              setUseLlm(e.currentTarget.checked);
            }}
          />
          <Checkbox
            label="Import even if verification fails (partial/test PDF)"
            checked={force}
            onChange={(e) => {
              setForce(e.currentTarget.checked);
            }}
          />
          {error instanceof BookletVerificationError ? (
            <Alert color="red" title="Verification failed — booklet was not imported" role="alert">
              <Stack gap="xs">
                <Text size="sm">{error.message}</Text>
                <List size="sm" spacing={4}>
                  {error.verification.checks
                    .filter((c) => !c.passed)
                    .map((c) => (
                      <List.Item key={c.name}>
                        <Text component="span" fw={600} size="sm">
                          {c.name}:
                        </Text>{' '}
                        {c.detail}
                      </List.Item>
                    ))}
                </List>
                {error.verification.areas.some((a) => a.status === 'MISSING') && (
                  <Text size="xs" c="dimmed">
                    Missing areas:{' '}
                    {error.verification.areas
                      .filter((a) => a.status === 'MISSING')
                      .map((a) => a.name)
                      .join(', ')}
                  </Text>
                )}
              </Stack>
            </Alert>
          ) : (
            <ErrorAlert error={error} />
          )}
          {busy && (
            <Text size="sm" c="dimmed">
              Reading the booklet. This can take a few minutes; keep this page open.
            </Text>
          )}
          {result && (
            <Alert color="green" title={`Imported ${String(result.import.seasonStartYear)}`}>
              <Group gap="xs">
                <Badge variant="light">{result.import.rowsUpdated} updated</Badge>
                <Badge variant="light">{result.import.rowsInserted} added</Badge>
                {result.import.rowsReplaced > 0 && (
                  <Badge variant="light" color="gray">
                    {result.import.rowsReplaced} merged away
                  </Badge>
                )}
                {result.import.rowsKept > 0 && (
                  <Badge variant="light" color="orange">
                    {result.import.rowsKept} staff edits kept
                  </Badge>
                )}
                <Badge variant="light" color="gray">
                  {result.warnings.length} parser warnings
                </Badge>
              </Group>
            </Alert>
          )}
          <Group>
            <Button type="submit" leftSection={<IconUpload size={16} />} loading={busy} disabled={!file}>
              Import
            </Button>
          </Group>
        </Stack>
      </form>
    </Paper>
  );
}
