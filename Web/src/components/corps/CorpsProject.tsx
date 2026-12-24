import { Anchor, Group, List, Paper, Stack, Text, Title } from '@mantine/core';
import { IconExternalLink, IconLicense } from '@tabler/icons-react';
import { useId, type JSX } from 'react';
import type { HuntCorpsDto, LandCorpsDto } from '@ga-hunts/api/rpc';
import { asOfLabel, CORPS_RULE_NOTE, corpsHuntLabel, corpsLine, permitSentence } from '../../corps/corps';
import { ACTIONS } from '../../stats/names';
import { countUse } from '../../stats/track';

/** A link off the site (new tab), marked as leaving it. */
function OutLink({
  href,
  onClick,
  children,
}: {
  readonly href: string;
  readonly onClick?: () => void;
  readonly children: string;
}): JSX.Element {
  return (
    <Anchor href={href} target="_blank" rel="noreferrer" size="sm" inline onClick={onClick}>
      <Group component="span" gap={4} wrap="nowrap" display="inline-flex">
        {children}
        <IconExternalLink size={14} aria-hidden />
      </Group>
    </Anchor>
  );
}

function PermitLink({ href }: { readonly href: string }): JSX.Element {
  return (
    <OutLink
      href={href}
      onClick={() => {
        countUse(ACTIONS.corpsPermit);
      }}
    >
      Get the permit
    </OutLink>
  );
}

/** The card's data line: "Corps permit needed". */
export function CorpsLine({ corps }: { readonly corps: HuntCorpsDto }): JSX.Element {
  return (
    <Group gap={4} wrap="nowrap" align="flex-start">
      <IconLicense size={15} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
      <Text size="sm" c="dimmed">
        {corpsLine(corps)}
      </Text>
    </Group>
  );
}

/** A hunt card's Details at a Corps lake: permit, the project's rules, its contact. */
export function CorpsDetails({ corps }: { readonly corps: HuntCorpsDto }): JSX.Element {
  return (
    <Stack gap={4}>
      {corps.rule_made && (
        <Text size="xs" c="dimmed">
          {CORPS_RULE_NOTE}
        </Text>
      )}
      <Text size="xs">
        <Text span fw={600} size="xs">
          {corps.name}:{' '}
        </Text>
        {permitSentence(corps)}
        {corps.rules.length > 0 && ` ${corps.rules.join(' ')}`}
      </Text>
      <Group gap="md">
        {corps.permit.url && <PermitLink href={corps.permit.url} />}
        {corps.url && <OutLink href={corps.url}>Project page</OutLink>}
        {corps.phone && (
          <Anchor href={`tel:${corps.phone}`} size="sm">
            {corps.phone}
          </Anchor>
        )}
      </Group>
    </Stack>
  );
}

/** The area page's panel for a Corps lake: permit, the hunts its rules allow, its rules, contact. */
export function AreaCorps({ corps }: { readonly corps: LandCorpsDto }): JSX.Element {
  const titleId = useId();
  return (
    <Paper withBorder p="sm" radius="md" component="section" aria-labelledby={titleId}>
      <Stack gap="xs">
        <Title order={3} size="h5" id={titleId}>
          {corps.name}: US Army Corps of Engineers
        </Title>
        <Text size="sm">{permitSentence(corps)}</Text>
        {corps.hunts.length > 0 ? (
          <div>
            <Text size="sm" fw={600}>
              Hunting the project allows
            </Text>
            <List size="sm" spacing={2}>
              {corps.hunts.map((h) => (
                <List.Item key={`${h.animal}-${h.weapon ?? ''}-${h.during ?? ''}`}>
                  {corpsHuntLabel(h)}
                  {h.note && (
                    <Text span size="sm" c="dimmed">
                      {' '}
                      · {h.note}
                    </Text>
                  )}
                </List.Item>
              ))}
            </List>
            <Text size="xs" c="dimmed" mt={4}>
              The site lists these hunts with Georgia’s seasons for the lake’s counties, only where DNR’s booklet
              doesn’t list them.
            </Text>
          </div>
        ) : (
          <Text size="sm" c="dimmed">
            The project’s published rules don’t name the hunts it allows: call the project office before you go.
          </Text>
        )}
        {corps.rules.length > 0 && (
          <List size="sm" spacing={2}>
            {corps.rules.map((r) => (
              <List.Item key={r}>{r}</List.Item>
            ))}
          </List>
        )}
        <Group gap="md">
          {corps.permit.url && <PermitLink href={corps.permit.url} />}
          {corps.url && <OutLink href={corps.url}>Project page</OutLink>}
          {corps.phone && (
            <Anchor href={`tel:${corps.phone}`} size="sm">
              {corps.phone}
            </Anchor>
          )}
        </Group>
        <Text size="xs" c="dimmed">
          {asOfLabel(corps.as_of)}
        </Text>
      </Stack>
    </Paper>
  );
}
