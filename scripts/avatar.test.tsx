import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Las funciones de la web (solo se leen): el avatar de mobile tiene que elegir el
// mismo tono y las mismas iniciales que el de la web.
import { AVATAR_TONES as WEB_TONES, initialsOf, toneFor } from '../../discordia-web/src/ui/avatarTone';
import { AVATAR_TONES, Avatar, avatarInitials, avatarTone } from '../src/components/Avatar';

vi.mock('react-native', () => import('./nativeTestHost'));

afterEach(cleanup);

describe('Avatar: igual que el de la web', () => {
  const ids = [
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '7f0c2d4e-1b3a-4c5d-8e9f-0a1b2c3d4e5f',
    'u1',
    'me',
    'Luka García',
  ];

  it('elige el mismo tono que la web para cada id (tone-1 … tone-8)', () => {
    expect(AVATAR_TONES).toHaveLength(WEB_TONES.length);
    for (const id of ids) {
      expect(AVATAR_TONES.indexOf(avatarTone(id))).toBe(WEB_TONES.indexOf(toneFor(id) as never));
    }
  });

  it('usa las mismas iniciales que la web: una letra, o dos en los servidores', () => {
    for (const name of ['Luka García', 'ana', '  Nico  Cosa ', '🎨 Design Club', '', 'élan vital']) {
      expect(avatarInitials(name)).toBe(initialsOf(name));
      expect(avatarInitials(name, 2)).toBe(initialsOf(name, 2));
    }
    expect(avatarInitials('Luka García')).toBe('L');
  });

  it('sin foto muestra una inicial; con foto, la foto; si la foto falla, vuelve a la inicial', () => {
    const { rerender } = render(<Avatar id="u1" name="Luka García" />);
    expect(screen.getByText('L')).toBeInTheDocument();
    expect(screen.queryByText('LG')).toBeNull();

    rerender(<Avatar id="u1" name="Luka García" uri="https://cdn.test/luka.png" />);
    const image = document.querySelector('img')!;
    expect(image).toHaveAttribute('src', 'https://cdn.test/luka.png');
    expect(screen.queryByText('L')).toBeNull();

    fireEvent.error(image);
    expect(screen.getByText('L')).toBeInTheDocument();
  });

  it('sigue mostrando el punto de estado', () => {
    const { container } = render(<Avatar id="u1" name="Luka" status="online" />);
    const withStatus = container.querySelectorAll('div').length;
    cleanup();
    const plain = render(<Avatar id="u1" name="Luka" />).container.querySelectorAll('div').length;
    expect(withStatus).toBe(plain + 1);
  });
});
