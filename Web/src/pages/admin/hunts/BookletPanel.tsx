import '@mantine/core/styles/Tabs.layer.css';
import { ActionIcon, Anchor, Box, Group, Paper, SegmentedControl, Stack, Tabs, Text, Title } from '@mantine/core';
import { IconExternalLink, IconZoomIn, IconZoomOut } from '@tabler/icons-react';
import { useState, type JSX } from 'react';
import { bookletPageUrl, type AdminHuntDetailDto } from '../../../admin/api';
import { boxOnPicture, firstHuntPage, huntBoxes } from '../../../admin/booklet';
import { AnchorLink } from '../../../components/AnchorLink';
import { BookletExcerpt } from '../../../components/booklet/BookletExcerpt';
import { bookletName } from '../../../booklet/excerpt';

type HuntBooklet = NonNullable<AdminHuntDetailDto['booklet']>;
type BookletPages = NonNullable<AdminHuntDetailDto['booklet_pages']>;

/** Zoom steps for the printed page: a fraction of the panel's width. */
const ZOOMS = [1, 1.5, 2, 3] as const;

/**
 * The booklet beside a hunt's edit form: our text of its listing (what hunters see), and the printed page
 * with the hunt's line outlined, to check one against the other. Hunters never see the picture.
 */
export function BookletPanel({ hunt }: { readonly hunt: AdminHuntDetailDto }): JSX.Element | null {
  const { booklet } = hunt;
  if (!booklet) return null;
  return (
    <Paper withBorder radius="md" p={{ base: 'md', sm: 'lg' }} component="section" aria-label="Booklet">
      <Stack gap="sm">
        <Title order={2} size="h4">
          Booklet
        </Title>
        {booklet.staff_edited && (
          <Text size="sm" c="orange" fw={600}>
            Staff corrected this hunt; the booklet printed:
          </Text>
        )}
        {/* keepMounted off: the picture loads only when its tab is opened. */}
        <Tabs defaultValue="text" keepMounted={false}>
          <Tabs.List>
            <Tabs.Tab value="text">Our text</Tabs.Tab>
            <Tabs.Tab value="page">Printed page</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="text" pt="sm">
            <BookletExcerpt excerpt={booklet.excerpt} current={booklet.lines} size="sm" />
          </Tabs.Panel>
          <Tabs.Panel value="page" pt="sm">
            {hunt.booklet_pages && hunt.booklet_pages.pages.length > 0 ? (
              <PrintedPage season={booklet.season} booklet={booklet} pages={hunt.booklet_pages} />
            ) : (
              <Text size="sm" c="dimmed">
                This server has no page pictures for the {bookletName(booklet.season)}. Attach its PDF on{' '}
                <AnchorLink to="/admin/imports" size="sm">
                  Booklet imports
                </AnchorLink>
                .
              </Text>
            )}
          </Tabs.Panel>
        </Tabs>
      </Stack>
    </Paper>
  );
}

function PrintedPage({
  season,
  booklet,
  pages,
}: {
  readonly season: number;
  readonly booklet: HuntBooklet;
  readonly pages: BookletPages;
}): JSX.Element {
  const numbers = pages.pages.map((p) => p.page);
  const [page, setPage] = useState(() => firstHuntPage(booklet, numbers) ?? numbers[0] ?? 1);
  const [zoom, setZoom] = useState(0);
  const picture = pages.pages.find((p) => p.page === page) ?? pages.pages[0];
  if (!picture) return <></>;
  const boxes = huntBoxes(booklet).get(picture.page) ?? [];
  const url = bookletPageUrl(season, picture.page);
  const factor = ZOOMS[zoom] ?? 1;
  return (
    <Stack gap="xs">
      <Group justify="space-between" gap="xs">
        {numbers.length > 1 ? (
          <SegmentedControl
            size="xs"
            aria-label="Page"
            value={String(picture.page)}
            onChange={(value) => {
              setPage(Number(value));
            }}
            data={numbers.map((n) => ({ value: String(n), label: `Page ${String(n)}` }))}
          />
        ) : (
          <Text size="sm">PDF page {picture.page}</Text>
        )}
        <Group gap={4}>
          <ActionIcon
            variant="default"
            aria-label="Zoom out"
            disabled={zoom === 0}
            onClick={() => {
              setZoom((z) => Math.max(0, z - 1));
            }}
          >
            <IconZoomOut size={16} />
          </ActionIcon>
          <ActionIcon
            variant="default"
            aria-label="Zoom in"
            disabled={zoom === ZOOMS.length - 1}
            onClick={() => {
              setZoom((z) => Math.min(ZOOMS.length - 1, z + 1));
            }}
          >
            <IconZoomIn size={16} />
          </ActionIcon>
          <Anchor href={url} target="_blank" rel="noopener" size="sm" ml="xs">
            <Group gap={4} component="span">
              Open full size <IconExternalLink size={14} />
            </Group>
          </Anchor>
        </Group>
      </Group>
      <Box style={{ overflow: 'auto', maxHeight: '80vh' }} data-testid="printed-page">
        <Box pos="relative" w={`${String(factor * 100)}%`}>
          <img
            src={url}
            alt={`Page ${String(picture.page)} of the ${bookletName(season)}`}
            width={picture.width}
            height={picture.height}
            loading="lazy"
            style={{ display: 'block', width: '100%', height: 'auto' }}
          />
          {boxes.map((box, i) => {
            const at = boxOnPicture(box, picture, pages.scale);
            return (
              <Box
                key={i}
                aria-hidden
                data-hunt-line
                pos="absolute"
                style={{
                  left: `${String(at.left)}%`,
                  top: `${String(at.top)}%`,
                  width: `${String(at.width)}%`,
                  height: `${String(at.height)}%`,
                  outline: '2px solid var(--mantine-primary-color-filled)',
                  background: 'color-mix(in srgb, var(--mantine-primary-color-filled) 12%, transparent)',
                  borderRadius: 2,
                  pointerEvents: 'none',
                }}
              />
            );
          })}
        </Box>
      </Box>
      <Text size="xs" c="dimmed">
        {boxes.length > 0 ? 'This hunt’s line is outlined.' : 'This hunt’s line is on another page.'} {pages.count}{' '}
        pages stored for this booklet.
      </Text>
    </Stack>
  );
}
