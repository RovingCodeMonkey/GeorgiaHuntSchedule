import '@mantine/core/styles/PasswordInput.layer.css';
import { PasswordInput, Stack } from '@mantine/core';
import type { UseFormReturnType } from '@mantine/form';
import type { JSX } from 'react';
import type { NewPasswordValues } from '../../auth/password';

/** New password + confirmation; works with a form whose values include `password` and `confirm`. */
export function NewPasswordFields<T extends NewPasswordValues>({
  form,
  minLength,
  label = 'New password',
}: {
  readonly form: UseFormReturnType<T>;
  readonly minLength: number;
  readonly label?: string;
}): JSX.Element {
  return (
    <Stack gap="sm">
      <PasswordInput
        label={label}
        description={`At least ${minLength} characters. A phrase of a few words is easy to remember and hard to guess.`}
        autoComplete="new-password"
        required
        key={form.key('password')}
        {...form.getInputProps('password')}
      />
      <PasswordInput
        label="Confirm password"
        autoComplete="new-password"
        required
        key={form.key('confirm')}
        {...form.getInputProps('confirm')}
      />
    </Stack>
  );
}
