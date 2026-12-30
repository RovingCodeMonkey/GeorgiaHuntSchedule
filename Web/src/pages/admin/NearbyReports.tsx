import { Badge, Button, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { adminWrites, useNearbyReports, type AdminNearbyReportDto, type AdminReportPersonDto } from '../../admin/api';
import { saved, whenLabel } from '../../admin/format';
import { ErrorAlert, QueryView } from '../../admin/ui';
import { samePageUser } from '../../api/pageUser';

const ASK_STATUS: Readonly<Record<AdminNearbyReportDto['ask_status'], string>> = {
  open: 'Still open',
  cleared: 'Ended: all clear',
  stopped: 'Stopped by the person it is about',
};

const personLine = (person: AdminReportPersonDto | null): string =>
  person ? `${person.name} (${person.email})` : 'Deleted account';

const askedBy = (report: AdminNearbyReportDto): string => {
  switch (report.requested_by_kind) {
    case 'auto':
      return 'The site, after 24 hours overdue';
    case 'member':
      return `${personLine(report.requested_by)}, on the trip`;
    case 'follower':
      return `${personLine(report.requested_by)}, following from home`;
  }
};

function Fact({ label, value }: { readonly label: string; readonly value: string }): JSX.Element {
  return (
    <Text size="sm" style={{ overflowWrap: 'anywhere' }}>
      <Text span inherit fw={600} c="dimmed">
        {label}:
      </Text>{' '}
      <span>{value}</span>
    </Text>
  );
}

/** Reported "Have you seen Sam?" requests: who asked, about whom, the area shown and the reason. Never the trip. */
export function NearbyReports({
  status,
  canResolve,
}: {
  readonly status: 'open' | 'dismissed' | 'all';
  readonly canResolve: boolean;
}): JSX.Element {
  const queryClient = useQueryClient();
  const reports = useNearbyReports(status);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);

  const dismiss = async (report: AdminNearbyReportDto): Promise<void> => {
    setBusyId(report.id);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await adminWrites.dismissNearbyReport(report.id);
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      if (stillTheirs()) saved(`Dismissed nearby report #${String(report.id)}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Stack gap="md">
      <Title order={2} size="h4">
        Reported nearby requests
      </Title>
      <ErrorAlert error={error} />
      <QueryView query={reports}>
        {(data) =>
          data.reports.length === 0 ? (
            <Paper withBorder radius="md" p="lg">
              <Text size="sm" c="dimmed">
                {status === 'open' ? 'No open reported requests.' : 'No nearby reports match this filter.'}
              </Text>
            </Paper>
          ) : (
            <Stack gap="md">
              {data.reports.map((report) => (
                <Paper key={report.id} withBorder radius="md" p="md">
                  <Stack gap="xs">
                    <Group justify="space-between" gap="xs" wrap="wrap">
                      <Group gap="xs">
                        <Badge variant="light" color={report.status === 'open' ? 'orange' : 'gray'}>
                          {report.status === 'open' ? 'Open' : 'Dismissed'}
                        </Badge>
                        <Text size="sm" fw={600}>
                          Nearby report #{report.id}
                        </Text>
                        <Text size="xs" c="dimmed">
                          Reported {whenLabel(report.created_at)}
                        </Text>
                      </Group>
                      {report.resolved_at && (
                        <Text size="xs" c="dimmed">
                          Dismissed {whenLabel(report.resolved_at)}
                          {report.resolved_by_name ? ` by ${report.resolved_by_name}` : ''}
                        </Text>
                      )}
                    </Group>
                    <Fact label="Reported by" value={personLine(report.reporter)} />
                    <Text size="sm" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
                      {report.reason}
                    </Text>
                    <Paper withBorder radius="sm" p="sm">
                      <Stack gap={4}>
                        <Fact label="About" value={personLine(report.about)} />
                        <Fact label="Asked by" value={askedBy(report)} />
                        <Fact label="Area" value={report.area_label} />
                        <Fact label="Asked" value={whenLabel(report.asked_at)} />
                        <Fact label="Request" value={ASK_STATUS[report.ask_status]} />
                      </Stack>
                    </Paper>
                    {report.status === 'open' && canResolve && (
                      <Group justify="flex-end">
                        <Button
                          variant="default"
                          loading={busyId === report.id}
                          aria-label={`Dismiss nearby report #${String(report.id)}`}
                          onClick={() => {
                            void dismiss(report);
                          }}
                        >
                          Dismiss
                        </Button>
                      </Group>
                    )}
                  </Stack>
                </Paper>
              ))}
            </Stack>
          )
        }
      </QueryView>
    </Stack>
  );
}
