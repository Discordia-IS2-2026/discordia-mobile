import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memberTimeoutLabel, myTimeoutNotice } from '@discordia/core';
import type * as Core from '@discordia/core';

import type { VoiceContextValue } from '../../src/voice/VoiceContext';

vi.mock('react-native', async () => ({
  ...(await import('../nativeTestHost')),
  Keyboard: { addListener: () => ({ remove: () => undefined }) },
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const voice = vi.hoisted(() => ({ value: {} as VoiceContextValue }));
const timeout = vi.hoisted(() => ({ until: null as string | null, servers: [] as unknown[] }));
vi.mock('../../src/voice/useVoice', () => ({ useVoice: () => voice.value }));
vi.mock('@discordia/core', async (importOriginal) => ({
  ...(await importOriginal<typeof Core>()),
  useMyMemberTimeout: (serverId: string | undefined) => {
    timeout.servers.push(serverId);
    return {
      timedOutUntil: timeout.until,
      isTimedOut: Boolean(timeout.until),
      isLoading: false,
      error: null,
      reload: vi.fn(),
    };
  },
}));

const { VoiceBar } = await import('../../src/components/voice/VoiceBar');

const UNTIL = new Date(Date.now() + 10 * 60_000).toISOString();
const value = (over: Partial<VoiceContextValue> = {}) =>
  ({
    status: 'connected',
    activeChannel: { id: 'c', name: 'General', serverId: 's1' },
    isMuted: true,
    error: null,
    micError: null,
    canPublish: true,
    isCameraOn: false,
    cameraError: null,
    canShareScreen: true,
    isSharingScreen: false,
    screenError: null,
    activeCall: null,
    callNotice: null,
    locallyMuted: {},
    toggleLocalMute: vi.fn(),
    localVolumes: {},
    setLocalVolume: vi.fn(),
    dismissCallNotice: vi.fn(),
    toggleMute: vi.fn(),
    toggleCamera: vi.fn(),
    toggleScreenShare: vi.fn(),
    leave: vi.fn(),
    dismissError: vi.fn(),
    ...over,
  }) as unknown as VoiceContextValue;
const controls = () =>
  ['Activar micrófono', 'Encender cámara', 'Compartir pantalla'].map((name) =>
    screen.getByRole('button', { name }),
  );

beforeEach(() => {
  timeout.until = null;
  timeout.servers = [];
});

describe('VoiceBar mobile con aislamiento temporal', () => {
  it('sin poder publicar: micrófono, cámara y pantalla deshabilitados con "Aislado hasta …"', () => {
    timeout.until = UNTIL;
    voice.value = value({ canPublish: false });
    render(<VoiceBar />);
    for (const control of controls()) {
      expect(control).toHaveAttribute('aria-disabled', 'true');
      expect(control.querySelector('[data-hint]')).toHaveAttribute('data-hint', memberTimeoutLabel(UNTIL));
    }
    expect(screen.getByText(myTimeoutNotice(UNTIL))).toBeInTheDocument();
    expect(timeout.servers).toContain('s1');
    // Salir del canal sigue disponible.
    expect(screen.getByRole('button', { name: 'Salir del canal de voz' })).not.toHaveAttribute('aria-disabled');
  });

  it('con el permiso devuelto se rehabilitan los botones sin tocar el micrófono', () => {
    timeout.until = UNTIL;
    voice.value = value({ canPublish: false });
    const { rerender } = render(<VoiceBar />);
    timeout.until = null;
    voice.value = { ...voice.value, canPublish: true };
    rerender(<VoiceBar />);
    for (const control of controls()) expect(control).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText(/Estás aislado/)).toBeNull();
    expect(voice.value.toggleMute).not.toHaveBeenCalled();
  });

  it('en una llamada privada no consulta el aislamiento (no es de un servidor)', () => {
    voice.value = value({
      activeCall: { id: 'x', conversationId: 'c', peer: { id: 'p', name: 'Pepe', avatarUrl: null }, role: 'caller', phase: 'active' },
    });
    render(<VoiceBar />);
    expect(timeout.servers.every((serverId) => serverId === undefined)).toBe(true);
  });
});
