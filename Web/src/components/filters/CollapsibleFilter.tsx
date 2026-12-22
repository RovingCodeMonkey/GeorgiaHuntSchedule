import { Box, Collapse, Group, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import type { JSX, ReactNode } from 'react';
import type { FilterSummary } from '../../search/filterSummary';
import { useUiStore, type FilterSection } from '../../state/ui';

const SUMMARY_COLOR: Readonly<Record<FilterSummary['tone'], string>> = {
  picked: 'var(--mantine-color-anchor)',
  default: 'dimmed',
  problem: 'var(--mantine-color-error)',
};

/**
 * One line of the filter panel: the section's name, what is picked (or a grey default) and a
 * chevron. Every section starts closed, since the line already says what is picked; the ones the
 * user opens stay open on this device (`filterSections`).
 */
export function CollapsibleFilter({
  section,
  label,
  summary,
  children,
}: {
  readonly section: FilterSection;
  readonly label: string;
  readonly summary: FilterSummary;
  readonly children: ReactNode;
}): JSX.Element {
  const opened = useUiStore((s) => s.filterSections.includes(section));
  const toggle = useUiStore((s) => s.toggleFilterSection);
  return (
    <Box style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
      <UnstyledButton
        w="100%"
        mih={44}
        aria-expanded={opened}
        // The whole line, even when the summary is cut short: "Deer rut, Peak breeding".
        aria-label={`${label}, ${summary.text}`}
        onClick={() => {
          toggle(section);
        }}
        style={{ display: 'flex', alignItems: 'center' }}
      >
        <Group justify="space-between" wrap="nowrap" gap={8} w="100%">
          <Text component="span" size="sm" fw={500} style={{ flex: 'none' }}>
            {label}
          </Text>{' '}
          {/* The space keeps the line's visible text "Deer rut Any stage", inside its spoken name. */}
          <Text
            component="span"
            size="sm"
            c={SUMMARY_COLOR[summary.tone]}
            fw={summary.tone === 'default' ? 400 : 600}
            ta="right"
            truncate="end"
            style={{ flex: 1, minWidth: 0 }}
          >
            {summary.text}
          </Text>
          <IconChevronDown
            size={16}
            aria-hidden
            style={{
              flex: 'none',
              transform: opened ? 'rotate(180deg)' : undefined,
              transition: 'transform 150ms ease',
            }}
          />
        </Group>
      </UnstyledButton>
      <Collapse expanded={opened}>
        <Box pt={2} pb="sm">
          {children}
        </Box>
      </Collapse>
    </Box>
  );
}
