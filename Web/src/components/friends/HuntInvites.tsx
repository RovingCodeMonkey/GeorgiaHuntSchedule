import { Badge, Button, Group, Stack, Text } from '@mantine/core';
import type { JSX, ReactNode } from 'react';
import { areaPageLink } from '../../app/addresses';
import { INVITE_STATUS_LABELS, inviteDaysLabel, inviteHuntLabel } from '../../friends/invites';
import { useHuntInvites, useInviteActions, type HuntInviteDto } from '../../friends/useInvites';
import { Section } from '../Section';
import { AnchorLink } from '../AnchorLink';
import { UserAvatar } from '../UserAvatar';

const STATUS_COLORS: Readonly<Record<HuntInviteDto['status'], string>> = {
  pending: 'gray',
  accepted: 'green',
  declined: 'red',
};

/**
 * The Friends page's "Hunt invites": invites to the user (Accept marks the hunt Going for those
 * days) and the ones they sent, with their answers. Renders nothing while there are none.
 */
export function HuntInvites(): JSX.Element | null {
  const invites = useHuntInvites();
  const actions = useInviteActions();
  const { incoming = [], outgoing = [] } = invites.data ?? {};
  if (incoming.length === 0 && outgoing.length === 0) return null;
  return (
    <Section title="Hunt invites" description="Accepting marks the hunt Going for you, for the days invited.">
      {incoming.map((invite) => (
        <InviteRow
          key={invite.id}
          invite={invite}
          person={invite.from_user}
          who={`${invite.from_user.name} invited you`}
        >
          <Button size="xs" onClick={() => void actions.accept(invite)}>
            Accept
          </Button>
          <Button size="xs" variant="default" onClick={() => void actions.decline(invite)}>
            Decline
          </Button>
        </InviteRow>
      ))}
      {outgoing.map((invite) => (
        <InviteRow key={invite.id} invite={invite} person={invite.to_user} who={`You invited ${invite.to_user.name}`}>
          <Badge variant="light" color={STATUS_COLORS[invite.status]}>
            {INVITE_STATUS_LABELS[invite.status]}
          </Badge>
          <Button size="xs" variant="subtle" color="gray" onClick={() => void actions.cancel(invite)}>
            {invite.status === 'pending' ? 'Withdraw' : 'Remove'}
          </Button>
        </InviteRow>
      ))}
    </Section>
  );
}

function InviteRow({
  invite,
  person,
  who,
  children,
}: {
  readonly invite: HuntInviteDto;
  readonly person: { readonly name: string; readonly image: string | null };
  readonly who: string;
  readonly children: ReactNode;
}): JSX.Element {
  const hunt = inviteHuntLabel(invite);
  return (
    <Group justify="space-between" wrap="wrap" gap="sm" align="flex-start" role="group" aria-label={`${who}: ${hunt}`}>
      <Group gap="sm" wrap="nowrap" align="flex-start" style={{ minWidth: 0, flex: 1 }}>
        <UserAvatar name={person.name} image={person.image} size={36} />
        <Stack gap={0} style={{ minWidth: 0 }}>
          <Text size="sm" fw={500}>
            {who}
          </Text>
          <Text size="sm">
            {invite.hunt.public_land_id === null ? (
              hunt
            ) : (
              <AnchorLink
                {...areaPageLink(invite.hunt.public_land_id, invite.hunt.location_name)}
                search={{ season: invite.hunt.season_start_year }}
                size="sm"
              >
                {hunt}
              </AnchorLink>
            )}
          </Text>
          <Text size="xs" c="dimmed">
            {inviteDaysLabel(invite)}
          </Text>
          {invite.note && (
            <Text size="xs" fs="italic">
              “{invite.note}”
            </Text>
          )}
        </Stack>
      </Group>
      <Group gap="xs" wrap="nowrap">
        {children}
      </Group>
    </Group>
  );
}
