import { Button, FileButton, Stack, Table, Text, Title } from '@mantine/core';
import { IconFileTypePdf } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { adminWrites, useBookletPages } from '../../admin/api';
import { followJob, isUnfinished, useJobs, type JobKind } from '../../admin/jobs';
import { ErrorAlert, QueryView } from '../../admin/ui';
import { samePageUser } from '../../api/pageUser';
import { bookletName } from '../../booklet/excerpt';

const PICTURES: readonly JobKind[] = ['booklet-pictures'];

/**
 * Each hunt year's printed page pictures (what the admin hunt page shows beside our text). An import draws
 * them; a year imported before (or on another server) gets them from Attach PDF with its own booklet.
 */
export function BookletPictures({ canAttach }: { readonly canAttach: boolean }): JSX.Element {
  const queryClient = useQueryClient();
  const years = useBookletPages();
  const drawn = useJobs(PICTURES, canAttach).data;
  /** The year whose PDF is on its way to the server. */
  const [sending, setSending] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);

  const attach = async (season: number, file: File | null): Promise<void> => {
    if (!file) return;
    setSending(season);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      const job = await adminWrites.attachBookletPdf(season, file);
      if (stillTheirs()) await followJob(queryClient, job);
    } catch (err) {
      setError(err);
    } finally {
      setSending(null);
    }
  };

  const drawing = (season: number): boolean =>
    drawn?.some((job) => job.key === String(season) && isUnfinished(job)) ?? false;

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
        {({ years: rows, drawing: canDraw }) =>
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
                        {canAttach && canDraw && row.pages === 0 && (
                          <FileButton accept="application/pdf" onChange={(file) => void attach(row.season, file)}>
                            {(props) => (
                              <Button
                                {...props}
                                size="compact-sm"
                                variant="light"
                                leftSection={<IconFileTypePdf size={14} />}
                                loading={sending === row.season || drawing(row.season)}
                                disabled={sending !== null && sending !== row.season}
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
