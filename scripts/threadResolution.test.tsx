import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as React from 'react';
import type { ThreadChannel } from '@discordia/core';

import { MessageThreadCard } from '../src/components/ThreadNotices';
import { ThreadsSheet } from '../src/components/ThreadsSheet';

vi.mock('react-native', async () => {
  const { createElement: h } = await import('react');
  const container = ({ children }: { children?: React.ReactNode }) => h('div', null, children);
  return {
    View: container,
    ScrollView: container,
    ActivityIndicator: () => h('span', null, 'cargando'),
    Text: ({ children }: { children?: React.ReactNode }) => h('span', null, children),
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

const thread = (overrides: Partial<ThreadChannel>): ThreadChannel => ({
  id: 'thread',
  serverId: 'server',
  name: 'Duda con el deploy',
  type: 'THREAD',
  topic: null,
  categoryId: null,
  position: 0,
  createdAt: '2026-11-20T10:00:00.000Z',
  parentChannelId: 'parent',
  ownerId: 'ana',
  archived: false,
  archivedAt: null,
  sourceMessageId: null,
  resolved: false,
  resolvedAt: null,
  acceptedMessageId: null,
  effectivePermissions: ['VIEW_CHANNEL'],
  renames: [],
  ...overrides,
});

describe('hilos resueltos (mobile)', () => {
  it('la lista de hilos marca los resueltos', () => {
    render(
      <ThreadsSheet
        error={null}
        loading={false}
        onClose={vi.fn()}
        onRetry={vi.fn()}
        onSelect={vi.fn()}
        threads={[
          thread({ id: 'a', name: 'Resuelto', resolved: true, acceptedMessageId: 'msg' }),
          thread({ id: 'b', name: 'Abierto' }),
        ]}
        visible
      />,
    );
    expect(screen.getAllByText('· Resuelto', { exact: false })).toHaveLength(1);
  });

  it('la tarjeta del hilo en el canal padre dice si está resuelto', () => {
    const onOpen = vi.fn();
    const { rerender } = render(
      <MessageThreadCard archived={false} name="Duda" onOpen={onOpen} resolved />,
    );
    expect(screen.getByText('· Resuelto', { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir el hilo Duda' }));
    expect(onOpen).toHaveBeenCalled();

    rerender(<MessageThreadCard archived={false} name="Duda" onOpen={onOpen} />);
    expect(screen.queryByText('· Resuelto', { exact: false })).not.toBeInTheDocument();
  });
});
