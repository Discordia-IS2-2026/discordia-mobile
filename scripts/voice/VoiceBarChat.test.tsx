import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
const nav = vi.hoisted(() => ({ go: vi.fn() }));
vi.mock('../../src/voice/useVoice', () => ({ useVoice: () => voice.value }));
vi.mock('../../src/navigation', () => ({ useOptionalNav: () => nav }));
vi.mock('@discordia/core', async (importOriginal) => ({
  ...(await importOriginal<typeof Core>()),
  useMyMemberTimeout: () => ({
    timedOutUntil: null,
    isTimedOut: false,
    isLoading: false,
    error: null,
    reload: vi.fn(),
  }),
}));

const { VoiceBar } = await import('../../src/components/voice/VoiceBar');

const value = (over: Partial<VoiceContextValue> = {}) =>
  ({
    status: 'connected',
    activeChannel: { id: 'voz', name: 'General', serverId: 's1' },
    isMuted: false,
    error: null,
    micError: null,
    canPublish: true,
    isCameraOn: false,
    cameraError: null,
    canShareScreen: false,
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

beforeEach(() => nav.go.mockReset());

describe('VoiceBar: chat del canal de voz', () => {
  it('abre el chat de texto del canal sin salir de la llamada', () => {
    voice.value = value();
    render(<VoiceBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Abrir el chat del canal' }));
    expect(nav.go).toHaveBeenCalledWith({ name: 'channel-link', serverId: 's1', channelId: 'voz' });
    expect(voice.value.leave).not.toHaveBeenCalled();
  });

  it('en una llamada privada no hay chat de canal', () => {
    voice.value = value({
      activeCall: {
        id: 'x',
        conversationId: 'c',
        peer: { id: 'p', name: 'Pepe', avatarUrl: null },
        role: 'caller',
        phase: 'active',
      },
    } as Partial<VoiceContextValue>);
    render(<VoiceBar />);
    expect(screen.queryByRole('button', { name: 'Abrir el chat del canal' })).toBeNull();
  });
});
