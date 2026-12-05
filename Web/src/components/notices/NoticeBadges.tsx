import { Alert, Anchor, Badge, Group, Popover, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { PlaceNotice } from '../../api/client';
import { CWD_RULES_URL, NOTICE_LABELS, noticeSentence, type NoticePlace } from '../../notices/notices';

function RulesLink(): JSX.Element {
  return (
    <Anchor href={CWD_RULES_URL} target="_blank" rel="noopener noreferrer" size="sm">
      DNR&apos;s CWD rules ↗
    </Anchor>
  );
}

/**
 * A warning badge per notice ("CWD area"), beside a hunt's location. Tapping or clicking it opens
 * the rule in words and DNR's link. A rule, not an estimate: no "County-wide" label.
 */
export function NoticeBadges({
  notices,
  place,
}: {
  notices: readonly PlaceNotice[];
  place: NoticePlace;
}): JSX.Element | null {
  if (notices.length === 0) return null;
  return (
    <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
      {notices.map((n) => (
        <Popover key={n.kind} position="bottom" shadow="md" withinPortal withArrow>
          <Popover.Target>
            <UnstyledButton aria-label={`${NOTICE_LABELS[n.kind]}: ${noticeSentence(n, place)}`}>
              <Badge
                component="span"
                size="sm"
                color="yellow.4"
                variant="filled"
                autoContrast
                leftSection={<IconAlertTriangle size={12} aria-hidden />}
                style={{ cursor: 'pointer' }}
              >
                {NOTICE_LABELS[n.kind]}
              </Badge>
            </UnstyledButton>
          </Popover.Target>
          <Popover.Dropdown maw={300}>
            <Stack gap={6}>
              <Text size="sm">{noticeSentence(n, place)}</Text>
              <RulesLink />
            </Stack>
          </Popover.Dropdown>
        </Popover>
      ))}
    </Group>
  );
}

/** The area page's banner: each notice in words, with DNR's link. */
export function NoticeBanner({ notices }: { notices: readonly PlaceNotice[] }): JSX.Element | null {
  if (notices.length === 0) return null;
  return (
    <Stack gap="xs">
      {notices.map((n) => (
        <Alert
          key={n.kind}
          color="yellow"
          variant="light"
          icon={<IconAlertTriangle size={18} aria-hidden />}
          title={NOTICE_LABELS[n.kind]}
          styles={{ title: { color: 'var(--mantine-color-text)' } }}
        >
          <Stack gap={4}>
            <Text size="sm">{noticeSentence(n, 'area')}</Text>
            <RulesLink />
          </Stack>
        </Alert>
      ))}
    </Stack>
  );
}
