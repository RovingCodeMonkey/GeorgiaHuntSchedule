import { Button, Menu, VisuallyHidden } from '@mantine/core';
import { IconBookmark, IconCheck, IconCircleCheck, IconStar } from '@tabler/icons-react';
import type { JSX } from 'react';
import type { HuntDto } from '../../api/client';
import { MARK_LABELS, markTarget, type HuntMark } from '../../marks/marks';
import { useSetMark } from '../../marks/useMarks';

const CHOICES: readonly { readonly value: HuntMark | null; readonly label: string }[] = [
  { value: 'interested', label: MARK_LABELS.interested },
  { value: 'going', label: MARK_LABELS.going },
  { value: null, label: 'Not marked' },
];

/**
 * The signed-in user's mark on one hunt: "Mark" when unmarked, else a text badge (Interested,
 * Going) that opens the same menu. Only rendered for signed-in users.
 */
export function MarkButton({
  hunt,
  status,
}: {
  readonly hunt: HuntDto;
  readonly status: HuntMark | null;
}): JSX.Element {
  const setMark = useSetMark();
  const target = markTarget(hunt);
  const icon =
    status === 'going' ? (
      <IconCircleCheck size={14} />
    ) : status === 'interested' ? (
      <IconStar size={14} />
    ) : (
      <IconBookmark size={14} />
    );
  return (
    <Menu position="bottom-end" shadow="md" withinPortal>
      <Menu.Target>
        <Button
          size="compact-xs"
          variant={status === 'going' ? 'filled' : status === 'interested' ? 'light' : 'subtle'}
          color={status === null ? 'gray' : status === 'going' ? 'green' : undefined}
          leftSection={icon}
          aria-label={status === null ? `Mark ${target}` : `${MARK_LABELS[status]}: ${target}`}
          style={{ flexShrink: 0 }}
        >
          {status === null ? 'Mark' : MARK_LABELS[status]}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {CHOICES.map((choice) => {
          const current = choice.value === status;
          return (
            <Menu.Item
              key={choice.label}
              leftSection={current ? <IconCheck size={14} /> : <span style={{ width: 14, display: 'inline-block' }} />}
              onClick={() => {
                if (!current) void setMark(hunt, choice.value);
              }}
            >
              {choice.label}
              {current && <VisuallyHidden> (current)</VisuallyHidden>}
            </Menu.Item>
          );
        })}
      </Menu.Dropdown>
    </Menu>
  );
}
