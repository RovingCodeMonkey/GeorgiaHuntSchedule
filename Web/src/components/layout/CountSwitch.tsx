import { Box, Menu, Switch } from '@mantine/core';
import type { JSX } from 'react';
import { useUiStore } from '../../state/ui';

/** Staff's part of the ⋮ menu: keeps this browser's visits out of the visit counts. Loaded for staff only. */
export function CountSwitch(): JSX.Element {
  const notCounted = useUiStore((s) => s.notCounted);
  const setNotCounted = useUiStore((s) => s.setNotCounted);
  return (
    <>
      <Menu.Divider />
      <Menu.Label>Visit counts</Menu.Label>
      <Box px="xs" pb="xs">
        <Switch
          label="Don’t count this device"
          checked={notCounted}
          onChange={(e) => {
            setNotCounted(e.currentTarget.checked);
          }}
        />
      </Box>
    </>
  );
}
