import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as React from 'react';
import type { PinnedMessage } from '@discordia/core';

import { permissionLabels } from '../src/roles/permissionLabels';
import { PinnedMessagesSheet } from '../src/components/PinnedMessagesSheet';

vi.mock('react-native', async () => {
  const { createElement: h } = await import('react');
  const container = ({ children }: { children?: React.ReactNode }) => h('div', null, children);
  return {
    View: container,
    ScrollView: container,
    ActivityIndicator: () => h('span', null, 'cargando'),
    Text: ({ children }: { children?: React.ReactNode }) => h('span', null, children),
    Image: () => h('img', { alt: '' }),
    Pressable: ({
      children,
      onPress,
      accessibilityLabel,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
      accessibilityLabel?: string;
    }) => h('button', { type: 'button', onClick: onPress, 'aria-label': accessibilityLabel }, children),
    Modal: ({ children, visible }: { children?: React.ReactNode; visible?: boolean }) =>
      visible ? h('div', { role: 'dialog' }, children) : null,
    StyleSheet: { create: (styles: unknown) => styles, absoluteFill: {} },
    Platform: { OS: 'android' },
  };
});

afterEach(cleanup);

const pin: PinnedMessage = {
  messageId: 'msg-1',
  pinnedBy: 'mod',
  pinnedAt: '2026-11-22T10:00:00.000Z',
  message: {
    messageId: 'msg-1',
    channelId: 'channel-1',
    authorId: 'ana',
    content: 'Leer las reglas, <@bruno>',
    mentions: ['bruno'],
    edited: false,
    deleted: false,
    pinned: true,
    createdAt: '2026-11-21T10:00:00.000Z',
    reactionsCount: 0,
  },
};

const profiles = {
  ana: { id: 'ana', name: 'Ana', avatar_url: null },
  mod: { id: 'mod', name: 'Moderadora', avatar_url: null },
};

const sheet = (props: Partial<React.ComponentProps<typeof PinnedMessagesSheet>> = {}) =>
  render(
    <PinnedMessagesSheet
      currentUserId="yo"
      error={null}
      loading={false}
      onClose={vi.fn()}
      onJump={vi.fn()}
      onRetry={vi.fn()}
      pins={[pin]}
      profiles={profiles}
      renderContent={(message) => message.content.replace('<@bruno>', '@Bruno')}
      visible
      {...props}
    />,
  );

describe('PinnedMessagesSheet (mobile)', () => {
  it('muestra autor, contenido y quién lo fijó, sin desfijar si no hay permiso', () => {
    sheet();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByText('Leer las reglas, @Bruno')).toBeInTheDocument();
    expect(screen.getByText(/Fijado por Moderadora/)).toBeInTheDocument();
    expect(screen.queryByText('Desfijar')).not.toBeInTheDocument();
  });

  it('con permiso desfija y desde cualquiera salta al mensaje', () => {
    const onUnpin = vi.fn();
    const onJump = vi.fn();
    sheet({ onUnpin, onJump });
    fireEvent.click(screen.getByText('Desfijar'));
    expect(onUnpin).toHaveBeenCalledWith('msg-1');
    fireEvent.click(screen.getByText('Ir al mensaje'));
    expect(onJump).toHaveBeenCalledWith('msg-1');
  });

  it('carga, error y estado vacío', () => {
    const onRetry = vi.fn();
    const { rerender } = sheet({ pins: null, loading: true });
    expect(screen.getByText('Cargando mensajes fijados…')).toBeInTheDocument();

    rerender(
      <PinnedMessagesSheet
        currentUserId="yo"
        error="sin red"
        loading={false}
        onClose={vi.fn()}
        onJump={vi.fn()}
        onRetry={onRetry}
        pins={null}
        profiles={profiles}
        renderContent={(message) => message.content}
        visible
      />,
    );
    fireEvent.click(screen.getByText('Reintentar'));
    expect(onRetry).toHaveBeenCalled();

    cleanup();
    sheet({ pins: [] });
    expect(screen.getByText('Este canal no tiene mensajes fijados.')).toBeInTheDocument();
  });

  it('el editor de roles conoce el permiso de fijar mensajes', () => {
    expect(permissionLabels.PIN_MESSAGES.title).toBe('Fijar mensajes');
  });
});
