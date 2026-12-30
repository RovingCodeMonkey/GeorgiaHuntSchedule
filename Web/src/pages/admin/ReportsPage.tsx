import { Badge, Button, Group, Modal, Paper, SegmentedControl, Stack, Text } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type JSX } from 'react';
import { adminWrites, useReports, type AdminReportDto, type AdminReportPhotoDto } from '../../admin/api';
import { saved, whenLabel } from '../../admin/format';
import { AdminPageHeader, ErrorAlert, QueryView } from '../../admin/ui';
import { samePageUser } from '../../api/pageUser';
import { can, useMe } from '../../auth/session';
import { AnchorLink } from '../../components/AnchorLink';
import { NearbyReports } from './NearbyReports';

type FilterStatus = 'open' | 'all' | 'removed' | 'dismissed';

const STATUS_BADGE: Readonly<Record<AdminReportDto['status'], { label: string; color: string }>> = {
  open: { label: 'Open', color: 'orange' },
  removed: { label: 'Removed', color: 'red' },
  dismissed: { label: 'Dismissed', color: 'gray' },
};

const reportPhotoUrl = (reportId: number, photoId: number, size: 'thumb' | 'full'): string =>
  size === 'thumb'
    ? `/api/admin/reports/${String(reportId)}/photos/${String(photoId)}?size=thumb`
    : `/api/admin/reports/${String(reportId)}/photos/${String(photoId)}`;

/**
 * Staff moderation page for reported trip messages. Shows ONLY the reported message, its attached photo(s), and the
 * report reason — never the trip's name, dates, plans, check-ins, other messages, or members. Reported nearby
 * requests come below. Opening this page is recorded in the change history.
 */
export function ReportsPage(): JSX.Element {
  const me = useMe().data?.user;
  const canResolve = can(me, { report: ['resolve'] });
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<FilterStatus>('open');
  const reports = useReports(status);
  const [confirmRemove, setConfirmRemove] = useState<AdminReportDto | null>(null);
  const [preview, setPreview] = useState<{ readonly reportId: number; readonly photo: AdminReportPhotoDto } | null>(
    null,
  );
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);

  const refresh = (): Promise<void> => queryClient.invalidateQueries({ queryKey: ['admin'] });

  const handleDismiss = async (report: AdminReportDto): Promise<void> => {
    setBusyId(report.id);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await adminWrites.dismissReport(report.id);
      await refresh();
      if (stillTheirs()) saved(`Dismissed report #${String(report.id)}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (report: AdminReportDto): Promise<void> => {
    setBusyId(report.id);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      await adminWrites.removeReportedMessage(report.id);
      await refresh();
      setConfirmRemove(null);
      if (stillTheirs()) saved(`Removed message from report #${String(report.id)}`);
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Stack gap="md">
      <AdminPageHeader
        title="Reported messages"
        description="Only the reported message and its photo appear here, and what a reported nearby request showed. Staff see nothing else of a trip. Opening this page is recorded in the change history."
      />
      <Group justify="space-between" gap="sm" wrap="wrap">
        <SegmentedControl
          aria-label="Filter reports by status"
          value={status}
          onChange={(value) => {
            setStatus(value);
          }}
          data={[
            { label: 'Open', value: 'open' },
            { label: 'All', value: 'all' },
            { label: 'Removed', value: 'removed' },
            { label: 'Dismissed', value: 'dismissed' },
          ]}
        />
      </Group>
      <ErrorAlert error={error} />
      <QueryView query={reports}>
        {(data) =>
          data.reports.length === 0 ? (
            <Paper withBorder radius="md" p="lg">
              <Text size="sm" c="dimmed">
                {status === 'open' ? 'No open reported messages.' : 'No reports match this filter.'}
              </Text>
            </Paper>
          ) : (
            <Stack gap="md">
              {data.reports.map((report) => {
                const badge = STATUS_BADGE[report.status];
                const busy = busyId === report.id;
                return (
                  <Paper key={report.id} withBorder radius="md" p="md">
                    <Stack gap="sm">
                      <Group justify="space-between" gap="xs" wrap="wrap">
                        <Group gap="xs">
                          <Badge variant="light" color={badge.color}>
                            {badge.label}
                          </Badge>
                          <Text size="sm" fw={600}>
                            Report #{report.id}
                          </Text>
                          <Text size="xs" c="dimmed">
                            Reported {whenLabel(report.created_at)}
                          </Text>
                        </Group>
                        {report.resolved_at && (
                          <Text size="xs" c="dimmed">
                            {badge.label} {whenLabel(report.resolved_at)}
                            {report.resolved_by_name ? ` by ${report.resolved_by_name}` : ''}
                          </Text>
                        )}
                      </Group>

                      <Stack gap={2}>
                        <Text size="xs" fw={600} c="dimmed">
                          Reported by
                        </Text>
                        <Text size="sm">
                          {report.reporter ? `${report.reporter.name} (${report.reporter.email})` : 'Deleted account'}
                        </Text>
                        <Text size="sm">{report.reason}</Text>
                      </Stack>

                      <Paper withBorder radius="sm" p="sm">
                        <Stack gap="xs">
                          <Group justify="space-between" gap="xs" wrap="wrap">
                            <Group gap="xs">
                              <Text size="xs" fw={600} c="dimmed">
                                Author:
                              </Text>
                              <Text size="sm">
                                {report.author ? `${report.author.name} (${report.author.email})` : 'Deleted account'}
                              </Text>
                              {report.author && (
                                <AnchorLink to="/admin/users" size="xs">
                                  Manage users
                                </AnchorLink>
                              )}
                            </Group>
                            <Text size="xs" c="dimmed">
                              Sent {whenLabel(report.message.at)}
                            </Text>
                          </Group>

                          {report.message.removed ? (
                            <Text size="sm" fs="italic" c="dimmed">
                              Message removed
                            </Text>
                          ) : (
                            <>
                              {report.message.text && (
                                <Text size="sm" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
                                  {report.message.text}
                                </Text>
                              )}
                              {report.message.photos.length > 0 && (
                                <Group gap="xs" wrap="wrap">
                                  {report.message.photos.map((photo) =>
                                    photo.ready ? (
                                      <button
                                        key={photo.id}
                                        type="button"
                                        aria-label={`View reported photo ${String(photo.id)}`}
                                        onClick={() => {
                                          setPreview({ reportId: report.id, photo });
                                        }}
                                        style={{
                                          padding: 0,
                                          border: 'none',
                                          background: 'transparent',
                                          cursor: 'pointer',
                                        }}
                                      >
                                        <img
                                          src={reportPhotoUrl(report.id, photo.id, 'thumb')}
                                          width={Math.min(photo.width, 160)}
                                          height={Math.min(photo.height, 160)}
                                          alt={photo.alt || `Reported photo ${String(photo.id)}`}
                                          style={{
                                            display: 'block',
                                            maxWidth: 160,
                                            maxHeight: 160,
                                            width: 'auto',
                                            height: 'auto',
                                            borderRadius: 6,
                                            objectFit: 'cover',
                                          }}
                                        />
                                      </button>
                                    ) : (
                                      <Text key={photo.id} size="xs" c="dimmed">
                                        Photo not uploaded yet
                                      </Text>
                                    ),
                                  )}
                                </Group>
                              )}
                            </>
                          )}
                        </Stack>
                      </Paper>

                      {report.status === 'open' && canResolve && (
                        <Group justify="flex-end" gap="xs">
                          <Button
                            variant="default"
                            disabled={busy}
                            onClick={() => {
                              void handleDismiss(report);
                            }}
                          >
                            Dismiss
                          </Button>
                          <Button
                            color="red"
                            loading={busy}
                            onClick={() => {
                              setConfirmRemove(report);
                            }}
                          >
                            Remove
                          </Button>
                        </Group>
                      )}
                    </Stack>
                  </Paper>
                );
              })}
            </Stack>
          )
        }
      </QueryView>

      {/* A nearby request is never removed, only dismissed. */}
      {status !== 'removed' && <NearbyReports status={status} canResolve={canResolve} />}

      <Modal
        opened={confirmRemove !== null}
        onClose={() => {
          setConfirmRemove(null);
        }}
        title={confirmRemove ? `Remove message from report #${String(confirmRemove.id)}?` : ''}
        centered
      >
        <Stack gap="md">
          <Text size="sm">
            This permanently clears the message text and deletes any attached photos. Open reports on this message will
            be marked removed.
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button
              variant="default"
              disabled={busyId !== null}
              onClick={() => {
                setConfirmRemove(null);
              }}
            >
              Cancel
            </Button>
            {confirmRemove && (
              <Button
                color="red"
                loading={busyId === confirmRemove.id}
                onClick={() => {
                  void handleRemove(confirmRemove);
                }}
              >
                Remove message
              </Button>
            )}
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={preview !== null}
        onClose={() => {
          setPreview(null);
        }}
        title={preview ? `Reported photo #${String(preview.photo.id)}` : ''}
        size="lg"
        centered
      >
        {preview && (
          <img
            src={reportPhotoUrl(preview.reportId, preview.photo.id, 'full')}
            alt={preview.photo.alt || `Reported photo ${String(preview.photo.id)}`}
            style={{ display: 'block', maxWidth: '100%', maxHeight: '75vh', margin: '0 auto', borderRadius: 6 }}
          />
        )}
      </Modal>
    </Stack>
  );
}
