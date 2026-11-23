import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as React from 'react';
import type { PinnedMessage } from '@discordia/core';

import { permissionLabels } from '../src/roles/permissionLabels';
import { PinnedMessagesSheet } from '../src/components/PinnedMessagesSheet';
import { PinNotice } from '../src/components/PinNotice';

const alert = vi.hoisted(() => vi.fn());

vi.mock('react-native', async () => {
  const { createElement: h } = await import('react');
  const container = ({ children }: { children?: React.ReactNode }) => h('div', null, children);
  return {
    View: container,
    ScrollView: container,
    ActivityIndicator: () => h('span', null, 'cargando'),
    Alert: { alert },
    Text: ({ children, onPress }: { children?: React.ReactNode; onPress?: () => void }) =>
      onPress ? h('button', { type: 'button', onClick: onPress }, children) : h('span', null, children),
    Image: () => h('img', { alt: '' }),
    Pressable: ({
      children,
      onPress,
      onLongPress,
      accessibilityLabel,
    }: {
      children?: React.ReactNode;
      onPress?: () => void;
      onLongPress?: () => void;
      accessibilityLabel?: string;
    }) =>
      h(
        onPress ? 'button' : 'div',
        {
          type: onPress ? 'button' : undefined,
          onClick: onPress,
          onContextMenu: (event: React.MouseEvent) => {
            event.preventDefault();
            onLongPress?.();
          },
          'aria-label': accessibilityLabel,
          'data-testid': onPress ? undefined : 'pressable',
        },
        children,
      ),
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

  it('un mensaje fijado que es un GIF dice "GIF", y uno con archivo los cuenta', () => {
    const gifPin: PinnedMessage = {
      ...pin,
      message: {
        ...pin.message,
        content: '',
        attachments: [
          {
            kind: 'gif',
            url: 'https://media2.giphy.com/media/abc/giphy.mp4',
            name: 'Gato',
            contentType: 'video/mp4',
            sizeBytes: 1,
          },
        ],
      },
    };
    sheet({ pins: [gifPin] });
    expect(screen.getByText('GIF')).toBeInTheDocument();
    expect(screen.queryByText('1 archivo adjunto')).not.toBeInTheDocument();

    cleanup();
    sheet({
      pins: [
        {
          ...pin,
          message: {
            ...pin.message,
            attachments: [{ url: 'u', name: 'a.png', contentType: 'image/png', sizeBytes: 1 }],
          },
        },
      ],
    });
    expect(screen.getByText('1 archivo adjunto')).toBeInTheDocument();
  });

  it('el editor de roles conoce el permiso de fijar mensajes', () => {
    expect(permissionLabels.PIN_MESSAGES.title).toBe('Fijar mensajes');
  });
});

describe('PinNotice (mobile)', () => {
  const notice = {
    ...pin.message,
    messageId: 'notice-1',
    authorId: 'mod',
    content: '',
    pinned: undefined,
    system: { type: 'pin' as const, pinnedMessageId: 'msg-1' },
  };

  it('dice quién fijó y lleva al mensaje o a la lista', () => {
    const onJump = vi.fn();
    const onOpenPins = vi.fn();
    render(
      <PinNotice
        actorName="Moderadora"
        isOwn={false}
        message={notice}
        onJump={onJump}
        onOpenPins={onOpenPins}
        scope="este chat"
      />,
    );
    expect(screen.getByText('Moderadora')).toBeInTheDocument();
    expect(screen.getByText(/en este chat\./)).toBeInTheDocument();
    fireEvent.click(screen.getByText('un mensaje'));
    expect(onJump).toHaveBeenCalledWith('msg-1');
    fireEvent.click(screen.getByText('Ver todos los fijados'));
    expect(onOpenPins).toHaveBeenCalled();
  });

  it('quien fijó lo puede borrar manteniendo presionado', () => {
    const onRemove = vi.fn();
    alert.mockImplementation(
      (_title: string, _body: string, buttons: { text: string; onPress?: () => void }[]) =>
        buttons.find((button) => button.text === 'Eliminar')?.onPress?.(),
    );
    render(
      <PinNotice actorName="Yo" isOwn message={notice} onRemove={onRemove} scope="este canal" />,
    );
    expect(screen.getByText('Tú')).toBeInTheDocument();
    fireEvent.contextMenu(screen.getByTestId('pressable'));
    expect(onRemove).toHaveBeenCalledWith('notice-1');
  });
});
