import { Button, FileButton, Stack, Table, Text, Title } from '@mantine/core';
import { IconFileTypePdf } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { adminWrites, refreshAfterWrite, useBookletPages } from '../../admin/api';
import { saved } from '../../admin/format';
import { ErrorAlert, QueryView } from '../../admin/ui';
import { bookletName } from '../../booklet/excerpt';

/**
 * Each hunt year's printed page pictures (what the admin hunt page shows beside our text). An import draws
 * them; a year imported before (or on another server) gets them from Attach PDF with its own booklet.
 */
export function BookletPictures({ canAttach }: { readonly canAttach: boolean }): JSX.Element {
  const queryClient = useQueryClient();
  const years = useBookletPages();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);

  const attach = async (season: number, file: File | null): Promise<void> => {
    if (!file) return;
    setBusy(season);
    setError(null);
    try {
      const result = await adminWrites.attachBookletPdf(season, file);
      await refreshAfterWrite(queryClient);
      saved(
        result.skipped
          ? 'These pages were stored already'
          : `${String(result.drawn)} pages stored${result.failed.length > 0 ? `; ${String(result.failed.length)} failed` : ''}`,
      );
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Stack gap="xs">
      <Title order={2} size="h4">
        Page pictures
      </Title>
      <Text size="sm" c="dimmed">
        Pictures of the printed pages, shown beside a hunt’s text on its edit page. An import draws them; for a year
        without them, attach the very booklet its hunts came from.
      </Text>
      <ErrorAlert error={error} />
      <QueryView query={years}>
        {({ years: rows, drawing }) =>
          rows.length === 0 ? (
            <Text size="sm" c="dimmed">
              No hunt years yet.
            </Text>
          ) : (
            <Table.ScrollContainer type="native" tabIndex={0} minWidth={480}>
              <Table verticalSpacing="xs" aria-label="Page pictures">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Booklet</Table.Th>
                    <Table.Th>Pages</Table.Th>
                    <Table.Th />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {rows.map((row) => (
                    <Table.Tr key={row.season}>
                      <Table.Td>
                        <Text size="sm">{bookletName(row.season)}</Text>
                        {row.file && (
                          <Text size="xs" c="dimmed" lineClamp={1}>
                            {row.file}
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td>
                        {row.pages > 0 ? (
                          `${String(row.pages)} pages`
                        ) : (
                          <Text span size="sm" c="dimmed">
                            None
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td ta="right">
                        {canAttach && drawing && row.pages === 0 && (
                          <FileButton accept="application/pdf" onChange={(file) => void attach(row.season, file)}>
                            {(props) => (
                              <Button
                                {...props}
                                size="compact-sm"
                                variant="light"
                                leftSection={<IconFileTypePdf size={14} />}
                                loading={busy === row.season}
                                disabled={busy !== null && busy !== row.season}
                                aria-label={`Attach PDF for the ${bookletName(row.season)}`}
                              >
                                Attach PDF
                              </Button>
                            )}
                          </FileButton>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )
        }
      </QueryView>
    </Stack>
  );
}
