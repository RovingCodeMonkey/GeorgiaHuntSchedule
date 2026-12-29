import '@mantine/core/styles/Progress.layer.css';
import { Alert, Anchor, Badge, Group, List, Paper, Progress, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import type { JSX } from 'react';
import { AnchorLink } from '../components/AnchorLink';
import { whenLabel } from './format';
import {
  isUnfinished,
  jobEndText,
  jobRowsUrl,
  jobTitle,
  progressText,
  useJobEnds,
  useJobs,
  type Job,
  type JobKind,
} from './jobs';

/** The background jobs of some kinds: how each that runs is going, and how those of the last day ended. */
export function JobCards({ kinds }: { readonly kinds: readonly JobKind[] }): JSX.Element | null {
  const jobs = useJobs(kinds).data;
  useJobEnds(jobs, (job) => {
    notifications.show({ color: job.status === 'done' ? 'green' : 'red', message: jobEndText(job) });
  });
  if (!jobs || jobs.length === 0) return null;
  return (
    <Stack gap="xs">
      <Title order={2} size="h4">
        Background work
      </Title>
      <Text size="sm" c="dimmed">
        The server goes on with it when you leave this page.
      </Text>
      {jobs.map((job) => (
        <JobCard key={job.id} job={job} />
      ))}
    </Stack>
  );
}

function JobCard({ job }: { readonly job: Job }): JSX.Element {
  return (
    <Paper component="article" withBorder radius="md" p="md" aria-label={jobTitle(job)}>
      <Stack gap="xs">
        <Group justify="space-between" gap="xs">
          <Text fw={600} size="sm" style={{ overflowWrap: 'anywhere' }}>
            {jobTitle(job)}
          </Text>
          <Text size="xs" c="dimmed">
            {job.finishedAt ? `Ended ${whenLabel(job.finishedAt)}` : `Started ${whenLabel(job.createdAt)}`}
          </Text>
        </Group>
        {isUnfinished(job) ? <JobProgressLine job={job} /> : <JobEnd job={job} />}
      </Stack>
    </Paper>
  );
}

function JobProgressLine({ job }: { readonly job: Job }): JSX.Element {
  const { done, total } = job.progress ?? { done: null, total: null };
  const known = done !== null && total !== null && total > 0;
  return (
    <>
      <Text size="sm">{progressText(job)}</Text>
      {known && <Progress value={(done / total) * 100} aria-label={`${jobTitle(job)}: progress`} />}
    </>
  );
}

function JobEnd({ job }: { readonly job: Job }): JSX.Element {
  if (job.status === 'failed') return <JobFailure job={job} />;
  return (
    <>
      <Text size="sm">{jobEndText(job)}</Text>
      {job.kind === 'booklet-import' && job.result?.import && (
        <>
          <Group gap="xs">
            <Badge variant="light">{job.result.import.rowsUpdated} updated</Badge>
            <Badge variant="light">{job.result.import.rowsInserted} added</Badge>
            {job.result.import.rowsReplaced > 0 && (
              <Badge variant="light" color="gray">
                {job.result.import.rowsReplaced} merged away
              </Badge>
            )}
            {job.result.import.rowsKept > 0 && (
              <Badge variant="light" color="orange">
                {job.result.import.rowsKept} staff edits kept
              </Badge>
            )}
            <Badge variant="light" color="gray">
              {job.result.warnings} parser warnings
            </Badge>
          </Group>
          <Group gap="md">
            <Anchor href={jobRowsUrl(job.id, 'xlsx')} size="sm">
              Download the rows (Excel)
            </Anchor>
            <Anchor href={jobRowsUrl(job.id, 'csv')} size="sm">
              Download the rows (CSV)
            </Anchor>
          </Group>
        </>
      )}
      {job.kind === 'land-outlines' && job.result?.loadId != null && (
        <AnchorLink to="/admin/data/loads/$loadId" params={{ loadId: String(job.result.loadId) }} size="sm">
          Review the outlines
        </AnchorLink>
      )}
    </>
  );
}

/** Why it failed, with the failed checks when the booklet was read but refused. */
function JobFailure({ job }: { readonly job: Job }): JSX.Element {
  const verification = job.kind === 'booklet-import' ? job.result?.verification : undefined;
  if (!verification) {
    return (
      <Alert color="red" title="This failed">
        {jobEndText(job)}
      </Alert>
    );
  }
  const missing = verification.areas.filter((area) => area.status === 'MISSING').map((area) => area.name);
  return (
    <Alert color="red" title="Verification failed, so the booklet was not imported">
      <Stack gap="xs">
        <Text size="sm">{jobEndText(job)}</Text>
        <List size="sm" spacing={4}>
          {verification.checks
            .filter((check) => !check.passed)
            .map((check) => (
              <List.Item key={check.name}>
                <Text component="span" fw={600} size="sm">
                  {check.name}:
                </Text>{' '}
                {check.detail}
              </List.Item>
            ))}
        </List>
        {missing.length > 0 && (
          <Text size="xs" c="dimmed">
            Missing areas: {missing.join(', ')}
          </Text>
        )}
      </Stack>
    </Alert>
  );
}
