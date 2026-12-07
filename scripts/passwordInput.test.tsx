import { useRef, useState } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { TextInput } from 'react-native';
import { PasswordInput } from '../src/components/PasswordInput';

vi.mock('react-native', () => import('./nativeTestHost'));
afterEach(cleanup);

function Example() {
  const [value, setValue] = useState('Abcdef12!');
  return (
    <PasswordInput
      accessibilityLabel="Contraseña"
      value={value}
      onChangeText={setValue}
      autoComplete="current-password"
      textContentType="password"
    />
  );
}

it('starts hidden, toggles both ways and preserves the native input, focus, content and selected range', async () => {
  const user = userEvent.setup();
  render(<Example />);
  const input = screen.getByRole('textbox', {
    name: 'Contraseña',
  }) as HTMLTextAreaElement;
  expect(input).toHaveAttribute('data-secure', 'true');
  expect(input).toHaveAttribute('autocomplete', 'current-password');
  act(() => input.focus());
  input.setSelectionRange(2, 6);
  fireEvent.select(input);
  for (const label of ['Mostrar contraseña', 'Ocultar contraseña']) {
    await user.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(input).toHaveFocus());
    expect(screen.getByRole('textbox', { name: 'Contraseña' })).toBe(input);
    expect(input).toHaveValue('Abcdef12!');
    expect(input.selectionStart).toBe(2);
    expect(input.selectionEnd).toBe(6);
  }
  expect(input).toHaveAttribute('data-secure', 'true');
  await user.type(input, 'Z', { skipClick: true });
  expect(input.value).toBe('AbZ12!');
});

it('does not focus an inactive field, and independent passwords stay hidden until toggled', async () => {
  render(
    <>
      <Example />
      <PasswordInput accessibilityLabel="Otra contraseña" value="Otra123!" />
    </>,
  );
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Mostrar contraseña' })[0],
  );
  await act(
    async () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  const inputs = screen.getAllByRole('textbox');
  expect(inputs[0]).not.toHaveFocus();
  expect(inputs[0]).not.toHaveAttribute('data-secure');
  expect(inputs[1]).toHaveAttribute('data-secure', 'true');
});

it('respects editable=false and forwards refs for next-field focus', async () => {
  function WithRef() {
    const input = useRef<TextInput>(null);
    return (
      <>
        <button onClick={() => input.current?.focus()}>Enfocar</button>
        <PasswordInput
          ref={input}
          accessibilityLabel="Contraseña"
          value="Abc123!"
        />
        <PasswordInput
          editable={false}
          accessibilityLabel="Bloqueada"
          value="Locked123!"
        />
      </>
    );
  }
  render(<WithRef />);
  fireEvent.click(screen.getByRole('button', { name: 'Enfocar' }));
  expect(screen.getByRole('textbox', { name: 'Contraseña' })).toHaveFocus();
  const toggles = screen.getAllByRole('button', { name: 'Mostrar contraseña' });
  expect(toggles[1]).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(toggles[1]);
  expect(screen.getByRole('textbox', { name: 'Bloqueada' })).toHaveAttribute(
    'data-secure',
    'true',
  );
});
