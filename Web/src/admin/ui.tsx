import { Alert, Badge, Button, Group, Loader, Modal, Stack, Text, Title, type ButtonProps } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconAlertCircle } from '@tabler/icons-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { useState, type JSX, type ReactNode } from 'react';
import { adminErrorMessage } from './messages';

/** A section's title, a line about it, and its main actions. */
export function AdminPageHeader({
  title,
  description,
  actions,
}: {
  readonly title: string;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
}): JSX.Element {
  return (
    <Group justify="space-between" align="flex-end" wrap="wrap" gap="sm">
      <Stack gap={2}>
        <Title order={1} size="h2">
          {title}
        </Title>
        {description && (
          <Text size="sm" c="dimmed">
            {description}
          </Text>
        )}
      </Stack>
      {actions && <Group gap="xs">{actions}</Group>}
    </Group>
  );
}

/** Loading spinner or error alert for a query; children once data is there. */
export function QueryView<T>({
  query,
  children,
}: {
  readonly query: UseQueryResult<T>;
  readonly children: (data: T) => ReactNode;
}): JSX.Element {
  if (query.isPending) {
    return (
      <Group justify="center" p="xl">
        <Loader role="status" aria-label="Loading" />
      </Group>
    );
  }
  if (query.isError) {
    return (
      <Alert color="red" icon={<IconAlertCircle size={18} />} title="Could not load this">
        {adminErrorMessage(query.error)}
      </Alert>
    );
  }
  return <>{children(query.data)}</>;
}

export function ErrorAlert({ error }: { readonly error: unknown }): JSX.Element | null {
  if (error == null) return null;
  return (
    <Alert color="red" icon={<IconAlertCircle size={18} />} role="alert">
      {adminErrorMessage(error)}
    </Alert>
  );
}

const ORIGIN_LABELS = {
  import: { label: 'Booklet', color: 'gray' },
  manual: { label: 'Staff edit', color: 'orange' },
  'hog-rule': { label: 'Hog rule', color: 'grape' },
  'corps-rule': { label: 'Corps rule', color: 'teal' },
} as const;

/**
 * Where a hunt came from; staff rows are protected from re-imports, hog-rule rows are made from the
 * land's other seasons and corps-rule rows from a Corps project's rules (both read-only).
 */
export function OriginBadge({ origin }: { readonly origin: keyof typeof ORIGIN_LABELS }): JSX.Element {
  const { label, color } = ORIGIN_LABELS[origin];
  return (
    <Badge variant="light" color={color} size="sm">
      {label}
    </Badge>
  );
}

/**
 * A button that asks before doing something hard to undo. The action's error is shown in the
 * dialog, which stays open until the action succeeds.
 */
export function ConfirmButton({
  label,
  title,
  message,
  confirmLabel,
  onConfirm,
  color = 'red',
  ...button
}: {
  readonly label: string;
  readonly title: string;
  readonly message: ReactNode;
  readonly confirmLabel: string;
  readonly onConfirm: () => Promise<unknown>;
  readonly color?: string;
} & Omit<ButtonProps, 'children' | 'onClick'>): JSX.Element {
  const [opened, { open, close }] = useDisclosure(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const confirm = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="light" color={color} onClick={open} {...button}>
        {label}
      </Button>
      <Modal opened={opened} onClose={close} title={title} centered>
        <Stack gap="md">
          <Text size="sm">{message}</Text>
          <ErrorAlert error={error} />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button color={color} loading={busy} onClick={() => void confirm()}>
              {confirmLabel}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
