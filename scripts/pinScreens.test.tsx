import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AuthProvider,
  configureDiscordia,
  getStoredSession,
  storeSession,
  useAuth,
} from '@discordia/core';
import type { AuthSession } from '@discordia/core';
import {
  // @ts-expect-error: stub de vitest (JS), con helpers propios para los tests.
  __failNextSecureWrite,
  // @ts-expect-error: idem.
  __holdSecureStore,
  // @ts-expect-error: idem.
  __resetSecureStore,
} from 'expo-secure-store';

import { Alert, Text } from './nativeTestHost';
import { NavigationProvider, useNav } from '../src/navigation';
import type { Route } from '../src/navigation';
import { PinGate } from '../src/pin/PinGate';
import { enablePin, getLockState, isPinEnabled, verifyPin } from '../src/pin/pinStore';
import { LoginScreen } from '../src/screens/LoginScreen';
import { SecurityScreen } from '../src/screens/SecurityScreen';
import { createMobileStorage, readProtectedSession } from '../src/storage';

const asyncStorage = vi.hoisted(() => new Map<string, string>());
vi.mock('react-native', () => import('./nativeTestHost'));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn(async () => true) }));
vi.mock('react-native-qrcode-svg', () => ({ default: () => null }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    multiGet: async (keys: string[]) => keys.map((key) => [key, asyncStorage.get(key) ?? null]),
    getItem: async (key: string) => asyncStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => void asyncStorage.set(key, value),
    removeItem: async (key: string) => void asyncStorage.delete(key),
  },
}));

const PIN = '482915';
const FAST = { iterations: 10 };
const session: AuthSession = {
  user: { id: 'u1', name: 'Ana', email: 'ana@example.com', role: 'user', created_at: '' },
  access_token: 'access-old',
  refresh_token: 'refresh-guardado',
  expires_in: 3600,
};

type Reply = Response | Error;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Backend falso: una cola de respuestas por path. */
function fakeBackend(replies: Record<string, Reply[]> = {}) {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
    const path = new URL(url).pathname;
    const next = replies[path]?.shift();
    if (next instanceof Error) throw next;
    if (next) return next;
    if (path === '/users/me') {
      return json({ ...session.user, bio: null, avatar_url: null, two_factor_enabled: false });
    }
    throw new Error(`fetch inesperado: ${path}`);
  });
  vi.stubGlobal('fetch', fetch);
  const calls = (path: string) =>
    fetch.mock.calls
      .filter(([url]) => new URL(url).pathname === path)
      .map(([, init]) => ({
        body: init?.body ? JSON.parse(init.body as string) : undefined,
        authorization: new Headers(init?.headers).get('authorization'),
      }));
  return { fetch, calls };
}

/** Arranque en frío: el storage se arma desde lo guardado, como App.tsx. */
async function boot() {
  const storage = await createMobileStorage();
  configureDiscordia({
    apiUrl: 'https://gateway.example',
    messagingUrl: 'https://messaging.example',
    storage,
  });
}

/** Un usuario que ya activó el PIN en este dispositivo, y la app cerrada. */
async function deviceWithPin() {
  await boot();
  storeSession(session);
  await enablePin(PIN, session, FAST);
  await boot();
}

/** Lo mismo que Screens en App.tsx: sin sesión, PinGate y el login; con sesión, Inicio. */
function Screens({ now }: { now?: () => number }) {
  const { user } = useAuth();
  const { route } = useNav();
  if (!user) {
    return (
      <PinGate now={now}>
        <LoginScreen />
      </PinGate>
    );
  }
  if (route.name === 'security') return <SecurityScreen />;
  return <Text>Inicio</Text>;
}

function StartAt({ route }: { route?: Route }) {
  const { go } = useNav();
  useEffect(() => {
    if (route) go(route);
    // Solo al montar: es la pantalla inicial.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function renderApp({ now, route }: { now?: () => number; route?: Route } = {}) {
  return render(
    <NavigationProvider>
      <AuthProvider>
        <StartAt route={route} />
        <Screens now={now} />
      </AuthProvider>
    </NavigationProvider>,
  );
}

const pinInput = () => screen.findByRole('textbox', { name: 'PIN' });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

async function enterPin(pin: string) {
  fireEvent.change(await pinInput(), { target: { value: pin } });
  press('Entrar');
}

beforeEach(() => {
  __resetSecureStore();
  asyncStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PinGate al abrir la app (CA2)', () => {
  it('con PIN aparece la pantalla del PIN, no el login; el correcto renueva sin Authorization y entra', async () => {
    const { calls } = fakeBackend({
      '/auth/refresh': [json({ access_token: 'access-new', refresh_token: 'refresh-guardado', expires_in: 3600 })],
    });
    await deviceWithPin();
    renderApp();

    expect(await screen.findByText('Ingresá tu PIN')).toBeInTheDocument();
    expect(screen.getByText('Para entrar como ana@example.com en este dispositivo.')).toBeInTheDocument();
    expect(screen.queryByText('Volver a entrar')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Correo electrónico' })).toBeNull();

    await enterPin(PIN);

    expect(await screen.findByText('Inicio')).toBeInTheDocument();
    expect(calls('/auth/refresh')).toEqual([
      { body: { refresh_token: 'refresh-guardado' }, authorization: null },
    ]);
    expect(getStoredSession()?.access_token).toBe('access-new');
    expect((await readProtectedSession())?.access_token).toBe('access-new');
  });

  it('los puntos dicen cuántos dígitos se ingresaron y Entrar espera al menos 6', async () => {
    fakeBackend();
    await deviceWithPin();
    renderApp();

    const input = await pinInput();
    expect(screen.getByRole('img', { name: '0 dígitos ingresados' })).toBeInTheDocument();
    fireEvent.change(input, { target: { value: '12a3' } });
    expect(input).toHaveValue('123');
    expect(screen.getByRole('img', { name: '3 dígitos ingresados' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Entrar' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.change(input, { target: { value: '1' } });
    expect(screen.getByRole('img', { name: '1 dígito ingresado' })).toBeInTheDocument();
  });

  it('"Entrar con email y contraseña" lleva al login sin borrar el PIN', async () => {
    fakeBackend();
    await deviceWithPin();
    renderApp();
    await pinInput();

    press('Entrar con email y contraseña');

    expect(await screen.findByText('Volver a entrar')).toBeInTheDocument();
    expect(await isPinEnabled()).toBe(true);
    expect((await getLockState()).status).toBe('available');
  });
});

describe('sin PIN en el dispositivo (CA4)', () => {
  it('se ve el login normal y no se pide nada', async () => {
    const { fetch } = fakeBackend();
    await boot();
    renderApp();

    expect(await screen.findByText('Volver a entrar')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'PIN' })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('PIN incorrecto y bloqueo (CA3)', () => {
  it('muestra los intentos restantes y limpia el campo; al 5.º, el aviso y el login', async () => {
    fakeBackend();
    await deviceWithPin();
    renderApp();

    await enterPin('000000');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'PIN incorrecto. Te quedan 4 intentos.',
    );
    expect(await pinInput()).toHaveValue('');
    for (const left of ['3 intentos', '2 intentos', '1 intento']) {
      await enterPin('000000');
      await waitFor(() =>
        expect(screen.getByRole('alert')).toHaveTextContent(new RegExp(`Te que(da|dan) ${left}\\.`)),
      );
    }

    await enterPin('000000');

    expect(await screen.findByText('Volver a entrar')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Demasiados intentos. Ingresá con tu email y contraseña.',
    );
    expect((await getLockState()).status).toBe('locked');
  });

  it('al reabrir durante el bloqueo muestra cuánto falta; pasado, vuelve el teclado', async () => {
    fakeBackend();
    await deviceWithPin();
    let time = Date.UTC(2026, 10, 3, 12);
    const now = () => time;
    for (let i = 0; i < 5; i++) await verifyPin('000000', { now });
    await boot();
    time += 60_000; // falta 4 minutos

    renderApp({ now });

    expect(await screen.findByText('PIN bloqueado')).toBeInTheDocument();
    expect(screen.getByText(/Podés volver a usar el PIN en 4 minutos\./)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'PIN' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Entrar con email y contraseña' })).toBeInTheDocument();

    act(() => {
      time += 4 * 60_000;
    });
    expect(await screen.findByRole('textbox', { name: 'PIN' }, { timeout: 3000 })).toBeInTheDocument();
    expect(await getLockState({ now })).toEqual({ status: 'available', attemptsLeft: 5 });
  });

  it('desde el bloqueo, el botón lleva al login', async () => {
    fakeBackend();
    await deviceWithPin();
    for (let i = 0; i < 5; i++) await verifyPin('000000');
    renderApp();

    await screen.findByText('PIN bloqueado');
    press('Entrar con email y contraseña');

    expect(await screen.findByText('Volver a entrar')).toBeInTheDocument();
  });
});

describe('errores de la renovación', () => {
  it('401: al login con el aviso y sin sesión guardada; el PIN queda configurado', async () => {
    fakeBackend({ '/auth/refresh': [json({ detail: 'El refresh token es invalido o ya fue revocado.' }, 401)] });
    await deviceWithPin();
    renderApp();

    await enterPin(PIN);

    expect(await screen.findByText('Volver a entrar')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Tu sesión venció. Ingresá con tu email y contraseña.',
    );
    await waitFor(async () => expect(await readProtectedSession()).toBeNull());
    expect(await isPinEnabled()).toBe(true);
    expect(getStoredSession()).toBeNull();
  });

  it('403 de cuenta suspendida: al login con el mensaje de suspensión', async () => {
    const detail = 'Tu cuenta está suspendida. Comunicate con el staff de la plataforma.';
    fakeBackend({ '/auth/refresh': [json({ status: 403, detail }, 403)] });
    await deviceWithPin();
    renderApp();

    await enterPin(PIN);

    expect(await screen.findByText('Volver a entrar')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(detail);
    expect(getStoredSession()).toBeNull();
  });

  it('red o 5xx: se queda en el PIN, no cuenta el intento y Reintentar entra sin volver a pedirlo', async () => {
    const { calls } = fakeBackend({
      '/auth/refresh': [
        new TypeError('Network request failed'),
        json({ detail: 'down' }, 503),
        json({ access_token: 'access-new', refresh_token: 'refresh-guardado', expires_in: 3600 }),
      ],
    });
    await deviceWithPin();
    renderApp();

    await enterPin(PIN);
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos conectarnos.');
    expect(screen.queryByText('Volver a entrar')).toBeNull();
    expect(await getLockState()).toEqual({ status: 'available', attemptsLeft: 5 });

    press('Reintentar');
    await waitFor(() => expect(calls('/auth/refresh')).toHaveLength(2));
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos conectarnos.');

    press('Reintentar');
    expect(await screen.findByText('Inicio')).toBeInTheDocument();
    expect(calls('/auth/refresh')).toHaveLength(3);
  });
});

describe('Perfil → Seguridad: Acceso con PIN', () => {
  async function openSecurity() {
    fakeBackend();
    await boot();
    storeSession(session);
    renderApp({ route: { name: 'security' } });
    expect(await screen.findByText('Acceso con PIN')).toBeInTheDocument();
  }

  it('explica que solo funciona en este dispositivo y arranca desactivado', async () => {
    await openSecurity();
    expect(screen.getByText('El PIN solo funciona en este dispositivo.')).toBeInTheDocument();
    expect(await screen.findByText('Desactivado')).toBeInTheDocument();
  });

  it('activar con dos PIN iguales guarda el PIN (CA1)', async () => {
    await openSecurity();
    press('Activar acceso con PIN');
    fireEvent.change(screen.getByRole('textbox', { name: 'PIN' }), { target: { value: PIN } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Repetí el PIN' }), {
      target: { value: PIN },
    });
    press('Activar PIN');

    expect(
      await screen.findByText(
        'Listo. La próxima vez que abras la app vas a poder entrar con tu PIN en este dispositivo.',
        {},
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
    expect(await isPinEnabled()).toBe(true);
    expect(screen.getByText('Activado')).toBeInTheDocument();
    expect((await verifyPin(PIN)).status).toBe('ok');
  });

  it.each([
    ['distintos', PIN, '482916', 'Los PIN no coinciden.'],
    ['de menos de 6 dígitos', '12345', '12345', 'El PIN tiene que tener al menos 6 dígitos, solo números.'],
  ])('dos PIN %s muestran el error y no guardan nada', async (_case, first, second, message) => {
    await openSecurity();
    press('Activar acceso con PIN');
    fireEvent.change(screen.getByRole('textbox', { name: 'PIN' }), { target: { value: first } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Repetí el PIN' }), {
      target: { value: second },
    });
    press('Activar PIN');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(await isPinEnabled()).toBe(false);
  });

  it('cambiar el PIN pide el actual: uno incorrecto descuenta un intento, el correcto guarda el nuevo', async () => {
    await openSecurity();
    await enablePin(PIN, session, FAST);
    cleanup();
    renderApp({ route: { name: 'security' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar PIN' }));

    const fill = (current: string) => {
      fireEvent.change(screen.getByRole('textbox', { name: 'PIN actual' }), { target: { value: current } });
      fireEvent.change(screen.getByRole('textbox', { name: 'PIN nuevo' }), { target: { value: '135790' } });
      fireEvent.change(screen.getByRole('textbox', { name: 'Repetí el PIN nuevo' }), {
        target: { value: '135790' },
      });
      fireEvent.click(screen.getAllByRole('button', { name: 'Cambiar PIN' }).at(-1)!);
    };

    fill('000000');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El PIN actual no es correcto. Te quedan 4 intentos.',
    );
    fill(PIN);
    expect(await screen.findByText('Cambiaste tu PIN.', {}, { timeout: 3000 })).toBeInTheDocument();
    expect((await verifyPin('135790')).status).toBe('ok');
    expect((await verifyPin(PIN)).status).toBe('incorrect');
  });

  it('desactivar pide confirmación y borra el PIN', async () => {
    await openSecurity();
    await enablePin(PIN, session, FAST);
    cleanup();
    const alert = vi.spyOn(Alert, 'alert');
    renderApp({ route: { name: 'security' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Desactivar' }));

    const [title, , buttons] = alert.mock.calls.at(-1) as [
      string,
      string,
      { text: string; onPress?: () => Promise<void> }[],
    ];
    expect(title).toBe('Desactivar el acceso con PIN');
    expect(await isPinEnabled()).toBe(true);
    await act(async () => {
      await buttons.find((button) => button.text === 'Desactivar')?.onPress?.();
    });

    expect(await screen.findByText('Desactivaste el acceso con PIN.')).toBeInTheDocument();
    expect(await isPinEnabled()).toBe(false);
    expect(getStoredSession()).toEqual(session);
  });

  it('mientras guarda muestra "Guardando..." y la pantalla sigue respondiendo', async () => {
    await openSecurity();
    press('Activar acceso con PIN');
    fireEvent.change(screen.getByRole('textbox', { name: 'PIN' }), { target: { value: PIN } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Repetí el PIN' }), {
      target: { value: PIN },
    });
    const release = __holdSecureStore();
    press('Activar PIN');

    expect(await screen.findByRole('button', { name: 'Guardando...' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('textbox', { name: 'PIN' })).toBeDisabled();
    release();

    expect(
      await screen.findByText(
        'Listo. La próxima vez que abras la app vas a poder entrar con tu PIN en este dispositivo.',
        {},
        { timeout: 3000 },
      ),
    ).toBeInTheDocument();
  });

  it('si SecureStore falla, muestra el error y se puede volver a intentar', async () => {
    await openSecurity();
    press('Activar acceso con PIN');
    fireEvent.change(screen.getByRole('textbox', { name: 'PIN' }), { target: { value: PIN } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Repetí el PIN' }), {
      target: { value: PIN },
    });
    __failNextSecureWrite();
    press('Activar PIN');

    expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent(
      'No pudimos guardar el PIN. Probá de nuevo.',
    );
    expect(screen.getByRole('button', { name: 'Activar PIN' })).not.toHaveAttribute('aria-disabled');
    expect(await isPinEnabled()).toBe(false);

    press('Activar PIN');
    expect(await screen.findByText(/^Listo\./, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(await isPinEnabled()).toBe(true);
  });
});

describe('PinGate: indicador mientras verifica', () => {
  it('muestra "Verificando…" mientras calcula y lee SecureStore', async () => {
    fakeBackend({
      '/auth/refresh': [json({ access_token: 'access-new', refresh_token: 'refresh-guardado', expires_in: 3600 })],
    });
    await deviceWithPin();
    renderApp();
    fireEvent.change(await pinInput(), { target: { value: PIN } });
    const release = __holdSecureStore();
    press('Entrar');

    expect(await screen.findByText('Verificando…')).toBeInTheDocument();
    release();
    expect(await screen.findByText('Inicio')).toBeInTheDocument();
  });
});
