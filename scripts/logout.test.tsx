import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthContext, configureDiscordia, createMemoryStorage } from '@discordia/core';
import type { AuthContextValue } from '@discordia/core';

import { Alert } from './nativeTestHost';
import { NavigationProvider } from '../src/navigation';
import { ProfileScreen } from '../src/screens/ProfileScreen';

const mocks = vi.hoisted(() => ({
  calls: [] as string[],
  unregisterForPush: vi.fn(async () => {
    mocks.calls.push('unregisterForPush');
  }),
  clearPin: vi.fn(async () => {
    mocks.calls.push('clearPin');
  }),
  openPlatformStatus: vi.fn(),
}));

vi.mock('react-native', () => import('./nativeTestHost'));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('../src/push/unregisterForPush', () => ({ unregisterForPush: mocks.unregisterForPush }));
vi.mock('../src/pin/pinStore', () => ({ clearAll: mocks.clearPin }));
// Tarjetas con sus propios tests y requests: acá solo estorban.
vi.mock('../src/components/PresenceStatusCard', () => ({ PresenceStatusCard: () => null }));
vi.mock('../src/components/PushPreferencesCard', () => ({ PushPreferencesCard: () => null }));
vi.mock('../src/servers', () => ({ useServers: () => ({ servers: [] }) }));
vi.mock('../src/directMessages', () => ({ useDirectMessages: () => ({ conversations: [] }) }));
vi.mock('../src/platformStatus', () => ({ useOpenPlatformStatus: () => mocks.openPlatformStatus }));
vi.mock('@discordia/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@discordia/core')>();
  return {
    ...core,
    useUnread: () => ({ totalMentionCount: 0 }),
    useUserPresence: () => ({ presence: {} }),
    profileApi: {
      ...core.profileApi,
      getMe: vi.fn(async () => ({
        id: 'u1',
        name: 'Ana',
        email: 'ana@example.com',
        role: 'user',
        created_at: '2026-01-01T00:00:00.000Z',
        bio: null,
        avatar_url: null,
      })),
    },
  };
});

type AlertButton = { text: string; style?: string; onPress?: () => void | Promise<void> };

const logout = vi.fn(() => {
  mocks.calls.push('logout');
});

const auth = {
  user: {
    id: 'u1',
    name: 'Ana',
    email: 'ana@example.com',
    role: 'user',
    created_at: '2026-01-01T00:00:00.000Z',
  },
  accessToken: 'access',
  isAuthenticated: true,
  login: vi.fn(),
  logout,
  updateUser: vi.fn(),
} satisfies AuthContextValue;

function renderProfile() {
  return render(
    <AuthContext.Provider value={auth}>
      <NavigationProvider>
        <ProfileScreen />
      </NavigationProvider>
    </AuthContext.Provider>,
  );
}

/** Toca "Cerrar sesión" y devuelve lo que se le pasó a Alert.alert. */
async function pressLogout() {
  const alert = vi.spyOn(Alert, 'alert');
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
  expect(alert).toHaveBeenCalledTimes(1);
  const [title, message, buttons] = alert.mock.calls[0] as [string, string, AlertButton[]];
  return { title, message, buttons };
}

beforeEach(() => {
  configureDiscordia({
    apiUrl: 'https://gateway.example',
    messagingUrl: 'https://messaging.example',
    storage: createMemoryStorage(),
  });
  mocks.calls.length = 0;
  mocks.unregisterForPush.mockClear();
  mocks.clearPin.mockClear();
  mocks.openPlatformStatus.mockClear();
  logout.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SETTINGS = /^(Discordia Premium|Seguridad|Sonidos|Puntos|Estado de la plataforma)/;

describe('Ajustes de la cuenta en Perfil', () => {
  it('siguen el orden de la web: Premium, Seguridad, Sonidos, Puntos y, bajo Ayuda, Estado de la plataforma', async () => {
    renderProfile();

    await screen.findByRole('button', { name: 'Cerrar sesión' });
    const titles = screen
      .getAllByRole('button')
      .map((button) => (button.textContent ?? '').match(SETTINGS)?.[1])
      .filter(Boolean);
    expect(titles).toEqual([
      'Discordia Premium',
      'Seguridad',
      'Sonidos',
      'Puntos',
      'Estado de la plataforma',
    ]);
    // El título Ayuda va entre Puntos y Estado de la plataforma.
    const help = screen.getByText('AYUDA');
    expect(help).toHaveAttribute('role', 'header');
    const points = screen.getByRole('button', { name: 'Puntos' });
    const status = screen.getByRole('button', { name: /^Estado de la plataforma/ });
    expect(points.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(help.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('Estado de la plataforma abre la pantalla de estado', async () => {
    renderProfile();

    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: /^Estado de la plataforma/ }));
    expect(mocks.openPlatformStatus).toHaveBeenCalledTimes(1);
  });
});

describe('Cerrar sesión en Perfil', () => {
  it('aparece al final de la pantalla, después de Estado de la plataforma', async () => {
    renderProfile();

    const logoutButton = await screen.findByRole('button', { name: 'Cerrar sesión' });
    const buttons = screen.getAllByRole('button');
    expect(buttons.at(-1)).toBe(logoutButton);
    expect(
      buttons.indexOf(screen.getByRole('button', { name: /^Estado de la plataforma/ })),
    ).toBe(buttons.length - 2);
  });

  it('pide confirmación con los mismos textos de antes, sin cerrar todavía', async () => {
    renderProfile();

    const { title, message, buttons } = await pressLogout();

    expect(title).toBe('Cerrar sesión');
    expect(message).toBe('Se cierra en todas tus instancias');
    expect(buttons.map(({ text, style }) => [text, style])).toEqual([
      ['Cancelar', 'cancel'],
      ['Salir', 'destructive'],
    ]);
    expect(mocks.unregisterForPush).not.toHaveBeenCalled();
    expect(mocks.clearPin).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
  });

  it('cancelar no llama a nada', async () => {
    renderProfile();

    const { buttons } = await pressLogout();
    await act(async () => {
      await buttons[0].onPress?.();
    });

    expect(mocks.unregisterForPush).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
  });

  it('confirmar da de baja el push, borra el PIN y después cierra la sesión, en ese orden', async () => {
    renderProfile();

    const { buttons } = await pressLogout();
    await act(async () => {
      await buttons[1].onPress?.();
    });

    // SCRUM-48 (D1): el PIN y la sesión guardada se borran antes del logout de core.
    expect(mocks.calls).toEqual(['unregisterForPush', 'clearPin', 'logout']);
    expect(mocks.clearPin).toHaveBeenCalledTimes(1);
    expect(mocks.unregisterForPush).toHaveBeenCalledTimes(1);
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('logout espera a que termine la baja del push', async () => {
    let finishUnregister!: () => void;
    mocks.unregisterForPush.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishUnregister = () => {
            mocks.calls.push('unregisterForPush');
            resolve();
          };
        }),
    );
    renderProfile();

    const { buttons } = await pressLogout();
    let confirmed!: Promise<void>;
    act(() => {
      confirmed = Promise.resolve(buttons[1].onPress?.());
    });
    expect(logout).not.toHaveBeenCalled();

    await act(async () => {
      finishUnregister();
      await confirmed;
    });
    expect(mocks.calls).toEqual(['unregisterForPush', 'clearPin', 'logout']);
  });

  it('si borrar el PIN falla, igual cierra la sesión', async () => {
    mocks.clearPin.mockRejectedValueOnce(new Error('keystore no disponible'));
    renderProfile();

    const { buttons } = await pressLogout();
    await act(async () => {
      await buttons[1].onPress?.();
    });

    expect(logout).toHaveBeenCalledTimes(1);
  });
});

describe('HomeScreen', () => {
  it('ya no tiene la lógica de cerrar sesión (vive en useLogout)', () => {
    const home = readFileSync(join(__dirname, '../src/screens/HomeScreen.tsx'), 'utf8');

    expect(home).not.toMatch(/handleLogout|unregisterForPush|logout\b|styles\.logout/);
  });
});
