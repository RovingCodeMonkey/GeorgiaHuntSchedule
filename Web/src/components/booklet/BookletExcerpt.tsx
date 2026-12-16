import { Anchor, Badge, Box, Collapse, Group, Skeleton, Stack, Table, Text, VisuallyHidden } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useId, type JSX, type ReactNode } from 'react';
import type { BookletExcerptDto, HuntDto, ListingExcerpt, TableExcerpt } from '../../api/client';
import { useHuntBooklet } from '../../api/queries';
import {
  excerptPageLabel,
  iconNames,
  listingView,
  pagesLabel,
  tableView,
  type ExcerptBlock,
  type ShownLine,
} from '../../booklet/excerpt';
import classes from './BookletExcerpt.module.css';

type Size = 'xs' | 'sm';

/**
 * One booklet listing or statewide table as printed, in the booklet's words (typed lines, never markup).
 * `current` marks the hunt's own lines (accent background, `aria-current`, "This hunt" for screen
 * readers); `foldDirections` puts the area's directions behind a "Directions" toggle (hunt cards).
 */
export function BookletExcerpt({
  excerpt,
  current = [],
  foldDirections = false,
  size = 'xs',
}: {
  readonly excerpt: BookletExcerptDto;
  readonly current?: readonly number[];
  readonly foldDirections?: boolean;
  readonly size?: Size;
}): JSX.Element {
  return excerpt.body.kind === 'listing' ? (
    <Listing body={excerpt.body} current={current} foldDirections={foldDirections} size={size} />
  ) : (
    <BookletTable body={excerpt.body} current={current} size={size} />
  );
}

function Listing({
  body,
  current,
  foldDirections,
  size,
}: {
  readonly body: ListingExcerpt;
  readonly current: readonly number[];
  readonly foldDirections: boolean;
  readonly size: Size;
}): JSX.Element {
  const view = listingView(body, current, foldDirections);
  const [directionsOpen, { toggle }] = useDisclosure(false);
  const copiedPages = pagesLabel(view.copiedPages);
  return (
    <Stack gap={4}>
      <Blocks blocks={view.own} size={size} />
      {view.directions.length > 0 && (
        <Box>
          <Anchor component="button" type="button" size={size} onClick={toggle} aria-expanded={directionsOpen}>
            {directionsOpen ? 'Hide directions' : 'Directions'}
          </Anchor>
          <Collapse expanded={directionsOpen}>
            <Stack gap={4} pt={4}>
              <Blocks blocks={view.directions} size={size} />
            </Stack>
          </Collapse>
        </Box>
      )}
      {view.copied.length > 0 && (
        <>
          <Text size={size} c="dimmed" fs="italic" pt={4}>
            From the listing it refers to{copiedPages ? `, ${copiedPages}` : ''}:
          </Text>
          <Blocks blocks={view.copied} size={size} />
        </>
      )}
    </Stack>
  );
}

function Blocks({ blocks, size }: { readonly blocks: readonly ExcerptBlock[]; readonly size: Size }): JSX.Element {
  return (
    <>
      {blocks.map((block) =>
        block.type === 'list' ? (
          <ul key={block.items[0]?.index ?? 0} className={classes.list}>
            {block.items.map((item) => (
              <li key={item.index} {...currentProps(item)}>
                <LineText item={item} size={size} />
              </li>
            ))}
          </ul>
        ) : (
          <Box key={block.item.index} {...currentProps(block.item)}>
            <LineText item={block.item} size={size} />
          </Box>
        ),
      )}
    </>
  );
}

function currentProps(item: ShownLine): { className?: string; 'aria-current'?: 'true' } {
  return item.current ? { className: classes.current, 'aria-current': 'true' } : {};
}

const PHONE_PATTERN = /(?<!\d)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}(?!\d)/g;

/** Links US phone numbers inside booklet text as clickable `tel:` anchors. */
function renderWithPhoneLinks(text: string, size: Size): ReactNode {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(PHONE_PATTERN)) {
    const start = match.index;
    const raw = match[0];
    if (start > lastIndex) parts.push(text.slice(lastIndex, start));
    const tel = raw.replace(/[^\d+]/g, '');
    parts.push(
      <Anchor key={`${String(start)}-${tel}`} href={`tel:${tel}`} size={size}>
        {raw}
      </Anchor>,
    );
    lastIndex = start + raw.length;
  }
  if (parts.length === 0) return text;
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

/** One line's words in its kind's style, then its icons as outlined badges named from the legend. */
function LineText({ item, size }: { readonly item: ShownLine; readonly size: Size }): JSX.Element {
  const { line } = item;
  const icons = iconNames(line);
  const style = LINE_STYLES[line.kind];
  const text = line.text.trim();
  return (
    <Group gap={4} wrap="wrap" align="baseline">
      {item.current && <VisuallyHidden>This hunt: </VisuallyHidden>}
      {text && (
        <Text size={line.kind === 'title' && size === 'xs' ? 'sm' : size} {...style}>
          {renderWithPhoneLinks(text, size)}
        </Text>
      )}
      {icons.map((name) => (
        <Badge key={name} variant="outline" size="xs" radius="sm" tt="none">
          {name}
        </Badge>
      ))}
    </Group>
  );
}

const LINE_STYLES: Record<ShownLine['line']['kind'], { fw?: number; c?: string; tt?: 'uppercase' }> = {
  title: { fw: 700 },
  icons: {},
  info: { c: 'dimmed' },
  box: { fw: 700 },
  label: { fw: 600 },
  hunt: {},
  heading: { fw: 700, c: 'dimmed', tt: 'uppercase' },
  body: {},
  item: {},
};

function BookletTable({
  body,
  current,
  size,
}: {
  readonly body: TableExcerpt;
  readonly current: readonly number[];
  readonly size: Size;
}): JSX.Element {
  const view = tableView(body, current);
  return (
    <Stack gap={4}>
      {view.title && (
        <Text size={size} fw={700}>
          {view.title}
        </Text>
      )}
      {view.rows.map(({ row, index }) => (
        <Table key={index} variant="vertical" layout="fixed" withTableBorder fz={size} verticalSpacing={2}>
          <Table.Tbody>
            {view.headings.map((heading, column) => (
              <Table.Tr key={heading}>
                <Table.Th scope="row" w="40%">
                  {heading}
                </Table.Th>
                <Table.Td>{renderWithPhoneLinks(row.cells[column] ?? '', size)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      ))}
      {view.notes && (
        <Text size={size} className={classes.notes}>
          {renderWithPhoneLinks(view.notes, size)}
        </Text>
      )}
    </Stack>
  );
}

/** Today's one line, for hunts without a stored excerpt (or when it can't load). */
export function BookletLine({ hunt, size = 'xs' }: { readonly hunt: HuntDto; readonly size?: Size }): JSX.Element {
  return (
    <Text size={size}>
      <Text span fw={600} size={size}>
        Booklet (PDF page {hunt.source_page}):{' '}
      </Text>
      {hunt.source_text}
    </Text>
  );
}

/**
 * "From the booklet": the hunt's listing or table row, loaded once `enabled` (Details open), its page
 * first, a note on staff-corrected hunts, directions folded. Falls back to today's line when the hunt has
 * no excerpt or it can't load.
 */
export function HuntBooklet({
  hunt,
  enabled,
  size = 'xs',
}: {
  readonly hunt: HuntDto;
  readonly enabled: boolean;
  readonly size?: Size;
}): JSX.Element {
  const booklet = useHuntBooklet(hunt.id, enabled && hunt.has_excerpt);
  const headingId = useId();
  if (!hunt.has_excerpt || booklet.isError) return <BookletLine hunt={hunt} size={size} />;
  if (!booklet.data) return <Skeleton h={80} radius="sm" />;
  const { data } = booklet;
  return (
    <Stack gap={4} role="group" aria-labelledby={headingId}>
      <Text size={size}>
        <Text span fw={600} size={size} id={headingId}>
          From the booklet
        </Text>{' '}
        <Text span c="dimmed" size={size}>
          ({excerptPageLabel(data.season, data.excerpt.body)})
        </Text>
      </Text>
      {data.staff_edited && (
        <Text size={size} c="orange" fw={600}>
          Staff corrected this hunt; the booklet printed:
        </Text>
      )}
      <BookletExcerpt excerpt={data.excerpt} current={data.lines} foldDirections size={size} />
    </Stack>
  );
}
