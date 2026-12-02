import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as React from 'react';

import {
  CALL_RINGTONES,
  MESSAGE_SOUNDS,
  SoundPreferencesContext,
  soundRelativePath,
} from '@discordia/core';
import type { SoundPreferences } from '@discordia/core';

// Metro resuelve los require de los mp3; en jsdom basta un número por sonido.
vi.mock('../src/sounds/soundAssets', async () => {
  const core = await import('@discordia/core');
  const ids = (list: readonly { id: string }[]) =>
    Object.fromEntries(list.map((sound, index) => [sound.id, index + 1]));
  return {
    CALL_RINGTONE_ASSETS: ids(core.CALL_RINGTONES),
    MESSAGE_SOUND_ASSETS: ids(core.MESSAGE_SOUNDS),
  };
});

const nav = vi.hoisted(() => ({ go: vi.fn() }));
vi.mock('../src/navigation', () => ({ useNav: () => nav }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native', async () => {
  const { createElement: h } = await import('react');
  const container = ({ children }: { children?: React.ReactNode }) => h('div', null, children);
  return {
    View: container,
    ScrollView: container,
    Text: ({ children }: { children?: React.ReactNode }) => h('span', null, children),
    Pressable: ({
      children,
      onPress,
      accessibilityLabel,
      disabled,
    }: {
      children?: React.ReactNode;
      onPress?: (event: { nativeEvent: { locationX: number } }) => void;
      accessibilityLabel?: string;
      disabled?: boolean;
    }) =>
      h(
        'button',
        {
          type: 'button',
          disabled,
          'aria-label': accessibilityLabel,
          onClick: (event: React.MouseEvent) =>
            onPress?.({ nativeEvent: { locationX: (event as unknown as { clientX: number }).clientX } }),
        },
        children,
      ),
    BackHandler: { addEventListener: () => ({ remove: vi.fn() }) },
    StyleSheet: { create: (styles: unknown) => styles },
  };
});

import { players } from './expoAudioStub.mjs';
import {
  playMessageSound,
  playRingtone,
  previewSound,
  resetMessageSoundCooldown,
} from '../src/sounds/soundPlayer';
import { SoundsScreen } from '../src/screens/SoundsScreen';

type FakePlayer = {
  currentTime: number;
  playing: boolean;
  removed: boolean;
  source: number;
  emit: (status: { currentTime?: number; didJustFinish?: boolean }) => void;
};
const fakePlayers = players as FakePlayer[];
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  fakePlayers.length = 0;
  resetMessageSoundCooldown();
  nav.go.mockClear();
});
afterEach(cleanup);

const MOBILE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = (path: string) => join(MOBILE_ROOT, path);

describe('catálogo y archivos de mobile', () => {
  it('cada sonido del catálogo tiene su archivo y su require en soundAssets.ts', () => {
    const assets = readFileSync(root('src/sounds/soundAssets.ts'), 'utf8');
    for (const [kind, list] of [
      ['call', CALL_RINGTONES],
      ['message', MESSAGE_SOUNDS],
    ] as const) {
      for (const sound of list) {
        const path = `assets/sounds/${soundRelativePath(kind, sound)}`;
        expect(existsSync(root(path)), path).toBe(true);
        expect(assets).toContain(`'${sound.id}': require("../../${path}")`);
      }
    }
  });
});

describe('soundPlayer (mobile)', () => {
  const song = CALL_RINGTONES.find((sound) => sound.id === 'back-in-black')!;
  const pikmin = MESSAGE_SOUNDS.find((sound) => sound.id === 'pikmin')!;

  it('el tono arranca en el segundo elegido y vuelve a él a los 30 segundos', async () => {
    const stop = playRingtone(song, 40);
    await flush();
    const player = fakePlayers[0]!;
    expect(player.currentTime).toBe(40);
    expect(player.playing).toBe(true);

    player.currentTime = 70;
    player.emit({ currentTime: 70 });
    await flush();
    expect(player.currentTime).toBe(40);

    stop();
    expect(player.removed).toBe(true);
  });

  it('el sonido de mensaje suena una vez por ráfaga y se libera al terminar', async () => {
    playMessageSound(pikmin, 10_000);
    playMessageSound(pikmin, 10_500);
    await flush();
    expect(fakePlayers).toHaveLength(1);
    fakePlayers[0]!.emit({ didJustFinish: true });
    expect(fakePlayers[0]!.removed).toBe(true);
  });

  it('una vista previa a la vez', async () => {
    const firstEnd = vi.fn();
    previewSound('message', pikmin, { onEnd: firstEnd });
    previewSound('call', song, { startSeconds: 100 });
    await flush();
    expect(firstEnd).toHaveBeenCalled();
    expect(fakePlayers[0]!.removed).toBe(true);
    expect(fakePlayers[1]!.currentTime).toBe(100);
  });
});

/**
 * El botón con ese nombre (aria-label), como getByRole('button', { name }) pero sin
 * calcular el árbol de accesibilidad de toda la pantalla: en jsdom eso tarda ~0,5 s la
 * primera vez y ~50 ms cada consulta, y con la suite en paralelo el test se pasaba de 5 s.
 */
const button = (name: string): HTMLButtonElement => {
  // Nombre accesible de estos botones: aria-label o, si no tiene, su texto.
  const matches = [...document.querySelectorAll('button')].filter(
    (element) => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === name,
  );
  expect(matches, `un solo botón "${name}"`).toHaveLength(1);
  return matches[0]!;
};

describe('SoundsScreen', () => {
  const renderScreen = (
    preferences: SoundPreferences = {
      call_ringtone: 'thunderstruck',
      call_ringtone_start: 0,
      message_sound: 'pikmin',
    },
    save = vi.fn(async (next: SoundPreferences) => next),
  ) => {
    render(
      <SoundPreferencesContext.Provider value={{ preferences, save }}>
        <SoundsScreen />
      </SoundPreferencesContext.Provider>,
    );
    return save;
  };

  it('muestra lo guardado y guarda canción, inicio y sonido de mensaje', async () => {
    const save = renderScreen({ call_ringtone: 'ride', call_ringtone_start: 30, message_sound: 'spin' });
    expect(screen.getByText('Suena de 0:30 a 1:00')).toBeInTheDocument();
    expect(button('Guardar sonidos')).toBeDisabled();

    fireEvent.click(screen.getByText('Back In Black'));
    fireEvent.click(button('Cinco segundos después'));
    fireEvent.click(button('Cinco segundos después'));
    expect(screen.getByText('Suena de 0:10 a 0:40')).toBeInTheDocument();
    fireEvent.click(screen.getAllByText('Pikmin')[0]!);
    fireEvent.click(button('Guardar sonidos'));
    await act(flush);

    expect(save).toHaveBeenCalledWith({
      call_ringtone: 'back-in-black',
      call_ringtone_start: 10,
      message_sound: 'pikmin',
    });
    expect(await screen.findByText(/se guardaron en tu cuenta/)).toBeInTheDocument();
  });

  it('el inicio no baja de 0 y volver lleva al perfil', () => {
    renderScreen();
    fireEvent.click(button('Cinco segundos antes'));
    expect(screen.getByText('Suena de 0:00 a 0:30')).toBeInTheDocument();
    fireEvent.click(button('Volver al perfil'));
    expect(nav.go).toHaveBeenCalledWith({ name: 'profile' });
  });
});
