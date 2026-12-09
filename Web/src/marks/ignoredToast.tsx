import { Button, Group, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';

/** "Hunt ignored: hidden from your searches", with Undo (it puts the earlier marks back). */
export function showIgnoredToast(count: number, onUndo: () => void): void {
  const id = `ignored-${String(Date.now())}`;
  notifications.show({
    id,
    autoClose: 8000,
    message: (
      <Group justify="space-between" wrap="nowrap" gap="sm">
        <Text size="sm">
          {count === 1 ? 'Hunt ignored' : `${String(count)} hunts ignored`}: hidden from your searches.
        </Text>
        <Button
          size="compact-sm"
          variant="light"
          onClick={() => {
            notifications.hide(id);
            onUndo();
          }}
        >
          Undo
        </Button>
      </Group>
    ),
  });
}
