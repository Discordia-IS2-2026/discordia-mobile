import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AuthProvider,
  configureDiscordia,
  createMemoryStorage,
  getStoredSession,
  storeSession,
  useAuth,
} from '@discordia/core';
import type { AuthSession, StorageAdapter } from '@discordia/core';

import { AccessibilityInfo, Alert, Linking, Share, Text, pressHardwareBack } from './nativeTestHost';
import { RecoveryCodeNotice } from '../src/components/RecoveryCodeNotice';
import { NavigationProvider, useNav } from '../src/navigation';
import type { Route } from '../src/navigation';
import { LoginScreen } from '../src/screens/LoginScreen';
import { SecurityScreen } from '../src/screens/SecurityScreen';

const mocks = vi.hoisted(() => ({
  setStringAsync: vi.fn(async (_text: string) => true),
}));

vi.mock('react-native', () => import('./nativeTestHost'));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo-clipboard', () => ({ setStringAsync: mocks.setStringAsync }));
// react-native-qrcode-svg dibuja con react-native-svg (nativo): acá alcanza con el valor.
vi.mock('react-native-qrcode-svg', () => ({
  default: ({ value }: { value: string }) => <span data-qr-value={value} />,
}));

const PROBLEMS = 'https://api.discordia.com/problems/';
const PASSWORD = 'Abcdefg1';
const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const OTPAUTH = `otpauth://totp/Discordia:ana%40example.com?secret=${SECRET}&issuer=Discordia`;
const CODES = Array.from({ length: 10 }, (_, i) => `AAAA-BBBB-CCCC-${String(i).padStart(4, '2')}`);
const NEW_CODES = Array.from({ length: 10 }, (_, i) => `ZZZZ-YYYY-XXXX-${String(i).padStart(4, '3')}`);
const NOTICE_KEY = 'discordia.auth.recovery-code-notice';

const session: AuthSession = {
  user: { id: 'u1', name: 'Ana', email: 'ana@example.com', role: 'user', created_at: '' },
  access_token: 'access',
  refresh_token: 'refresh',
  expires_in: 900,
};
const challenge = { mfa_required: true, mfa_token: 'mfa-token', expires_in: 300 };

type Reply = Response | Error;

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function problem(slug: string, status: number, detail = `detalle ${slug}`, headers = {}) {
  return json({ type: `${PROBLEMS}${slug}`, status, detail }, status, headers);
}

function twoFactorSession(recoveryCodeUsed: boolean, remaining: number | null = null) {
  return json({
    ...session,
    recovery_code_used: recoveryCodeUsed,
    recovery_codes_remaining: remaining,
  });
}

/** Backend falso: una cola de respuestas por path; /users/me responde según `enabled`. */
function fakeBackend(
  enabled: boolean,
  replies: Record<string, Reply[]> = {},
  { hasPassword }: { hasPassword?: boolean } = {},
) {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async (url) => {
    const path = new URL(url).pathname;
    const queue = replies[path];
    if (queue?.length) {
      const next = queue.shift()!;
      if (next instanceof Error) throw next;
      return next;
    }
    if (path === '/users/me') {
      // Sin `hasPassword`, como un backend anterior a has_password: sin el campo.
      return json({
        ...session.user,
        bio: null,
        avatar_url: null,
        two_factor_enabled: enabled,
        ...(hasPassword === undefined ? {} : { has_password: hasPassword }),
      });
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

/** Lo mismo que Screens en App.tsx: sin sesión, el login; con sesión, inicio o Seguridad. */
function Screens() {
  const { user } = useAuth();
  const { route } = useNav();
  if (!user) return <LoginScreen />;
  if (route.name === 'security') return <SecurityScreen back={route.back} />;
  if (route.name === 'profile') return <Text>Perfil</Text>;
  return (
    <>
      <Text>Inicio</Text>
      <RecoveryCodeNotice back={{ name: 'home' }} />
    </>
  );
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

function renderApp(route?: Route) {
  return render(
    <NavigationProvider>
      <AuthProvider>
        <StartAt route={route} />
        <Screens />
      </AuthProvider>
    </NavigationProvider>,
  );
}

async function renderSecurity(
  enabled: boolean,
  replies: Record<string, Reply[]> = {},
  options: { hasPassword?: boolean } = {},
) {
  storeSession(session);
  const backend = fakeBackend(enabled, replies, options);
  renderApp({ name: 'security' });
  await screen.findByText(enabled ? 'Activada' : 'Desactivada');
  return backend;
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const alert = () => screen.getByRole('alert');

let storage: StorageAdapter;
let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  storage = createMemoryStorage();
  configureDiscordia({
    apiUrl: 'https://gateway.example',
    messagingUrl: 'https://messaging.example',
    storage,
  });
  user = userEvent.setup();
  mocks.setStringAsync.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function submitCredentials() {
  await user.type(screen.getByLabelText('Correo electrónico'), 'ana@example.com');
  await user.type(screen.getByLabelText('Contraseña'), PASSWORD);
  await user.click(button('Entrar'));
}

async function reachCodeStep(replies: Reply[]) {
  const backend = fakeBackend(false, { '/auth/login': [json(challenge)], '/auth/login/2fa': replies });
  renderApp();
  await submitCredentials();
  await screen.findByText('Verificación en dos pasos');
  return backend;
}

async function typeTotp(code = '123456') {
  await user.type(screen.getByLabelText('Código de verificación'), code);
  await user.click(button('Verificar'));
}

describe('login', () => {
  it('sin 2FA entra directo como antes', async () => {
    const { calls } = fakeBackend(false, { '/auth/login': [json(session)] });
    renderApp();

    await submitCredentials();

    expect(await screen.findByText('Inicio')).toBeInTheDocument();
    expect(calls('/auth/login')[0].body).toEqual({ email: 'ana@example.com', password: PASSWORD });
    expect(getStoredSession()).toEqual(session);
    expect(screen.queryByText(/iniciá sesión desde la web/)).not.toBeInTheDocument();
  });

  it('con credenciales incorrectas muestra el mensaje del backend', async () => {
    fakeBackend(false, {
      '/auth/login': [problem('invalid-credentials', 401, 'Email o contraseña incorrectos.')],
    });
    renderApp();

    await submitCredentials();

    expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.');
  });

  it('mfa_required lleva al paso del código, con teclado numérico y foco', async () => {
    await reachCodeStep([]);

    const input = screen.getByLabelText('Código de verificación');
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(input).toHaveAttribute('data-keyboard-type', 'number-pad');
    expect(input).toHaveAttribute('data-text-content-type', 'oneTimeCode');
    expect(button('Verificar')).toHaveAttribute('aria-disabled', 'true');
    expect(getStoredSession()).toBeNull();
    expect(screen.queryByText(/iniciá sesión desde la web/)).not.toBeInTheDocument();
  });

  it('con TOTP completa el login, sin Authorization en /auth/login/2fa', async () => {
    const { calls } = await reachCodeStep([twoFactorSession(false)]);

    await user.type(screen.getByLabelText('Código de verificación'), '12a34567');
    expect(screen.getByLabelText('Código de verificación')).toHaveValue('123456');
    await user.click(button('Verificar'));

    expect(await screen.findByText('Inicio')).toBeInTheDocument();
    expect(calls('/auth/login/2fa')).toEqual([
      { body: { mfa_token: 'mfa-token', code: '123456' }, authorization: null },
    ]);
    expect(getStoredSession()).toEqual(session);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('cambia a código de recuperación y vuelve a la app autenticadora', async () => {
    await reachCodeStep([]);

    await user.click(button('Usar un código de recuperación'));
    const recovery = screen.getByLabelText('Código de recuperación');
    expect(recovery).toHaveFocus();
    expect(recovery).toHaveAttribute('placeholder', 'XXXX-XXXX-XXXX-XXXX');
    await user.type(recovery, 'abcd-efgh-jkmn-pqrs');
    expect(recovery).toHaveValue('ABCD-EFGH-JKMN-PQRS');
    expect(button('Verificar')).not.toHaveAttribute('aria-disabled');

    await user.click(button('Volver a usar la app autenticadora'));
    expect(screen.getByLabelText('Código de verificación')).toHaveValue('');
  });

  it('CA4: con un código de recuperación entra y deja un aviso con los que quedan', async () => {
    const { calls } = await reachCodeStep([twoFactorSession(true, 7)]);

    await user.click(button('Usar un código de recuperación'));
    await user.type(screen.getByLabelText('Código de recuperación'), 'ABCD-EFGH-JKMN-PQRS');
    await user.click(button('Verificar'));

    expect(await screen.findByText('Inicio')).toBeInTheDocument();
    expect(calls('/auth/login/2fa')[0].body).toEqual({
      mfa_token: 'mfa-token',
      code: 'ABCD-EFGH-JKMN-PQRS',
    });
    expect(alert()).toHaveTextContent(
      'Usaste un código de recuperación. Te quedan 7. Te recomendamos generar códigos nuevos.',
    );

    // No se cierra solo; el acceso lleva a Seguridad y lo descarta.
    fakeBackend(true);
    await user.click(button('Ir a la seguridad de la cuenta'));
    expect(await screen.findByText('Activada')).toBeInTheDocument();
    expect(screen.queryByText(/Usaste un código de recuperación/)).not.toBeInTheDocument();
  });

  it('CA4: el aviso se cierra con la X y sigue al reabrir la app hasta cerrarlo', async () => {
    storeSession(session);
    storage.setItem(NOTICE_KEY, JSON.stringify({ recoveryCodesRemaining: 1 }));
    fakeBackend(false);
    renderApp();

    expect(alert()).toHaveTextContent('Te queda 1.');
    await user.click(button('Cerrar aviso'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(storage.getItem(NOTICE_KEY)).toBeNull();
  });

  it('código incorrecto: muestra el mensaje y sigue en el paso del código', async () => {
    await reachCodeStep([problem('invalid-mfa-code', 400)]);

    await typeTotp('000000');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Código incorrecto o vencido. Probá con el código actual de tu app.',
    );
    expect(screen.getByText('Verificación en dos pasos')).toBeInTheDocument();
    expect(getStoredSession()).toBeNull();
  });

  it('401: vuelve al email y la contraseña con el mensaje', async () => {
    await reachCodeStep([problem('mfa-token-invalid', 401)]);

    await typeTotp();

    expect(await screen.findByText('Volver a entrar')).toBeInTheDocument();
    expect(alert()).toHaveTextContent(
      'La verificación ya no es válida. Iniciá sesión de nuevo.',
    );
    expect(screen.getByLabelText('Correo electrónico')).toHaveValue('ana@example.com');
    expect(screen.getByLabelText('Contraseña')).toHaveValue('');
  });

  it.each([
    ['240', 'Demasiados intentos. Probá de nuevo en 4 minutos.'],
    ['30', 'Demasiados intentos. Probá de nuevo en 1 minuto.'],
  ])('429 con Retry-After %s muestra la espera', async (retryAfter, message) => {
    await reachCodeStep([
      problem('too-many-attempts', 429, 'Demasiados intentos', { 'Retry-After': retryAfter }),
    ]);

    await typeTotp();

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('429 sin Retry-After pide esperar unos minutos', async () => {
    await reachCodeStep([json({ detail: 'Demasiados intentos' }, 429)]);

    await typeTotp();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Demasiados intentos. Probá de nuevo en unos minutos.',
    );
  });

  it('403 cuenta suspendida: el mensaje del backend, sin sesión', async () => {
    const suspended = 'Tu cuenta está suspendida. Comunicate con el staff de la plataforma.';
    await reachCodeStep([problem('account-suspended', 403, suspended)]);

    await typeTotp();

    expect(await screen.findByRole('alert')).toHaveTextContent(suspended);
    expect(getStoredSession()).toBeNull();
  });

  it.each([
    ['503', () => problem('temporarily-unavailable', 503)],
    ['un error de red', () => new TypeError('Network request failed')],
  ])('%s: "Reintentar" vuelve a mandar el mismo código', async (_, failure) => {
    const { calls } = await reachCodeStep([failure(), twoFactorSession(false)]);

    await typeTotp();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos verificar el código. Revisá tu conexión e intentá de nuevo.',
    );
    await user.click(button('Reintentar'));

    expect(await screen.findByText('Inicio')).toBeInTheDocument();
    expect(calls('/auth/login/2fa').map((call) => call.body.code)).toEqual(['123456', '123456']);
  });

  it('"Volver al inicio de sesión" y el botón atrás de Android vuelven al primer paso', async () => {
    fakeBackend(false, { '/auth/login': [json(challenge), json(challenge)] });
    renderApp();
    await submitCredentials();
    await screen.findByText('Verificación en dos pasos');

    await user.click(button('Volver al inicio de sesión'));
    expect(screen.getByText('Volver a entrar')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Contraseña'), PASSWORD);
    await user.click(button('Entrar'));
    await screen.findByText('Verificación en dos pasos');
    let handled = false;
    act(() => {
      handled = pressHardwareBack();
    });
    expect(handled).toBe(true);
    expect(screen.getByText('Volver a entrar')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

async function openEnable() {
  await user.click(button('Activar'));
  await user.type(screen.getByLabelText('Contraseña'), PASSWORD);
  await user.click(button('Continuar'));
  await screen.findByText('Escaneá el código QR');
}

async function enableUntilCodes() {
  await openEnable();
  await user.type(screen.getByLabelText('Código de 6 dígitos de la app'), '123456');
  await user.click(button('Activar'));
  await screen.findByText('Guardá tus códigos de recuperación');
}

const enableReplies = () => ({
  '/auth/2fa/setup': [json({ otpauth_uri: OTPAUTH, secret: SECRET })],
  '/auth/2fa/confirm': [json({ recovery_codes: CODES })],
});

describe('Seguridad: estado', () => {
  it('sin 2FA: "Desactivada" y "Activar"', async () => {
    const { calls } = await renderSecurity(false);

    expect(button('Activar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desactivar' })).not.toBeInTheDocument();
    expect(calls('/users/me')[0].authorization).toBe('Bearer access');
  });

  it('con 2FA: "Activada", "Generar códigos nuevos" y "Desactivar"', async () => {
    await renderSecurity(true);

    expect(button('Generar códigos nuevos')).toBeInTheDocument();
    expect(button('Desactivar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activar' })).not.toBeInTheDocument();
  });

  it('si /users/me falla deja reintentar', async () => {
    storeSession(session);
    fakeBackend(false, { '/users/me': [problem('temporarily-unavailable', 503)] });
    renderApp({ name: 'security' });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos cargar la seguridad de tu cuenta.',
    );
    await user.click(button('Reintentar'));
    expect(await screen.findByText('Desactivada')).toBeInTheDocument();
  });

  it('"‹" y atrás de Android vuelven a donde se entró', async () => {
    await renderSecurity(false);

    await user.click(button('Volver'));
    expect(await screen.findByText('Perfil')).toBeInTheDocument();
  });
});

describe('Seguridad: activar (CA1)', () => {
  it('contraseña → QR y clave → código → 10 códigos → "Ya los guardé" → activa', async () => {
    const announce = vi.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const { calls } = await renderSecurity(false, enableReplies());

    await user.click(button('Activar'));
    expect(screen.getByText('PASO 1 DE 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Contraseña')).toHaveFocus();
    expect(screen.getByLabelText('Contraseña')).toHaveAttribute('data-secure', 'true');
    await user.type(screen.getByLabelText('Contraseña'), PASSWORD);
    await user.click(button('Continuar'));

    expect(await screen.findByText('Escaneá el código QR')).toBeInTheDocument();
    expect(announce).toHaveBeenLastCalledWith('Escaneá el código QR');
    expect(screen.getByText('PASO 2 DE 3')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Escaneá el código con tu app autenticadora (por ejemplo, Google Authenticator).',
      ),
    ).toBeInTheDocument();
    const qr = screen.getByRole('image', {
      name: 'Código QR para agregar tu cuenta de Discordia a la app autenticadora',
    });
    expect(qr.querySelector('[data-qr-value]')).toHaveAttribute('data-qr-value', OTPAUTH);
    expect(screen.getByText(/no podés escanear tu propia pantalla/)).toBeInTheDocument();
    expect(screen.getByText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')).toBeInTheDocument();

    const codeInput = screen.getByLabelText('Código de 6 dígitos de la app');
    expect(codeInput).toHaveAttribute('data-keyboard-type', 'number-pad');
    expect(codeInput).toHaveAttribute('data-text-content-type', 'oneTimeCode');
    await user.type(codeInput, '12a3456');
    expect(codeInput).toHaveValue('123456');
    await user.click(button('Activar'));

    expect(await screen.findByText('Guardá tus códigos de recuperación')).toBeInTheDocument();
    expect(announce).toHaveBeenLastCalledWith('Guardá tus códigos de recuperación');
    expect(screen.getByText('PASO 3 DE 3')).toBeInTheDocument();
    expect(
      screen.getByText('Guardalos en un lugar seguro: no se van a volver a mostrar.'),
    ).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Códigos de recuperación' });
    expect(within(list).getAllByText(/^[A-Z0-9]{4}-/).map((item) => item.textContent)).toEqual(
      CODES,
    );

    await user.click(button('Ya los guardé'));

    expect(screen.getByText('Activada')).toBeInTheDocument();
    expect(button('Generar códigos nuevos')).toBeInTheDocument();
    expect(alert()).toHaveTextContent('Activaste la verificación en dos pasos.');
    expect(calls('/auth/2fa/setup')).toEqual([
      { body: { password: PASSWORD }, authorization: 'Bearer access' },
    ]);
    expect(calls('/auth/2fa/confirm')).toEqual([
      { body: { code: '123456' }, authorization: 'Bearer access' },
    ]);
  });

  it('"Abrir en la app autenticadora" abre la otpauth_uri', async () => {
    const openURL = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await renderSecurity(false, enableReplies());
    await openEnable();

    await user.click(button('Abrir en la app autenticadora'));

    expect(openURL).toHaveBeenCalledWith(OTPAUTH);
    expect(screen.queryByText(/No encontramos una app/)).not.toBeInTheDocument();
  });

  it('sin app que abra la otpauth_uri: mensaje claro que sugiere copiar la clave', async () => {
    vi.spyOn(Linking, 'openURL').mockRejectedValue(new Error('No Activity found'));
    await renderSecurity(false, enableReplies());
    await openEnable();

    await user.click(button('Abrir en la app autenticadora'));

    expect(
      await screen.findByText(
        'No encontramos una app que abra el código. Instalá una app autenticadora (por ejemplo, Google Authenticator) o copiá la clave y cargala a mano.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Escaneá el código QR')).toBeInTheDocument();
  });

  it('copia la clave sin espacios', async () => {
    await renderSecurity(false, enableReplies());
    await openEnable();

    await user.click(button('Copiar'));

    expect(mocks.setStringAsync).toHaveBeenCalledWith(SECRET);
    expect(await screen.findByText('Clave copiada.')).toBeInTheDocument();
  });

  it('copiar todos y compartir los códigos (el mismo texto que el .txt de web)', async () => {
    const share = vi.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await renderSecurity(false, enableReplies());
    await enableUntilCodes();

    await user.click(button('Copiar todos'));
    expect(mocks.setStringAsync).toHaveBeenCalledWith(CODES.join('\n'));
    expect(await screen.findByText('Códigos copiados.')).toBeInTheDocument();

    await user.click(button('Compartir'));
    expect(share).toHaveBeenCalledTimes(1);
    const { message, title } = share.mock.calls[0][0] as { message: string; title: string };
    expect(title).toBe('Códigos de recuperación de Discordia');
    const lines = message.split('\n');
    expect(lines[0]).toBe('Discordia - Códigos de recuperación de la verificación en dos pasos');
    expect(lines[1]).toBe('Cuenta: ana@example.com');
    expect(lines[2]).toMatch(/^Generados el \d{1,2} de \p{L}+ de \d{4}$/u);
    expect(lines.slice(3, 7)).toEqual([
      '',
      'Cada código sirve una sola vez para iniciar sesión si no tenés tu app autenticadora.',
      'Guardalos en un lugar seguro: no se van a volver a mostrar.',
      '',
    ]);
    expect(lines.slice(7, 17)).toEqual(CODES);
  });

  it('los códigos no se descartan con "‹" ni con atrás de Android sin confirmar', async () => {
    const confirm = vi.spyOn(Alert, 'alert');
    await renderSecurity(false, enableReplies());
    await enableUntilCodes();

    await user.click(button('Volver'));
    act(() => {
      pressHardwareBack();
    });

    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm.mock.calls[0][1]).toBe(
      '¿Ya guardaste los códigos de recuperación? No se van a volver a mostrar.',
    );
    expect(screen.getByText('Guardá tus códigos de recuperación')).toBeInTheDocument();

    // "Volver" no hace nada; "Sí, ya los guardé" cierra el flujo.
    const buttons = confirm.mock.calls[1][2] as { text: string; onPress?: () => void }[];
    expect(buttons.map((option) => option.text)).toEqual(['Volver', 'Sí, ya los guardé']);
    act(() => buttons[1].onPress?.());
    expect(screen.queryByText('Guardá tus códigos de recuperación')).not.toBeInTheDocument();
    expect(screen.getByText('Activada')).toBeInTheDocument();
  });

  it('en los pasos anteriores "‹" cancela sin preguntar', async () => {
    const confirm = vi.spyOn(Alert, 'alert');
    await renderSecurity(false);

    await user.click(button('Activar'));
    await user.click(button('Cancelar'));

    expect(confirm).not.toHaveBeenCalled();
    expect(button('Activar')).toBeInTheDocument();
  });

  it('código incorrecto: mensaje y sigue en el paso del código', async () => {
    await renderSecurity(false, {
      '/auth/2fa/setup': [json({ otpauth_uri: OTPAUTH, secret: SECRET })],
      '/auth/2fa/confirm': [problem('invalid-mfa-code', 400)],
    });
    await openEnable();

    await user.type(screen.getByLabelText('Código de 6 dígitos de la app'), '000000');
    await user.click(button('Activar'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Código incorrecto o vencido. Probá con el código actual de tu app.',
    );
    expect(screen.getByText('Escaneá el código QR')).toBeInTheDocument();
  });

  it('setup vencido (409): vuelve al paso de la contraseña con el mensaje del backend', async () => {
    const expired = 'La activación venció. Empezá de nuevo.';
    await renderSecurity(false, {
      '/auth/2fa/setup': [json({ otpauth_uri: OTPAUTH, secret: SECRET })],
      '/auth/2fa/confirm': [problem('mfa-setup-not-pending', 409, expired)],
    });
    await openEnable();

    await user.type(screen.getByLabelText('Código de 6 dígitos de la app'), '123456');
    await user.click(button('Activar'));

    expect(await screen.findByText('Activar la verificación en dos pasos')).toBeInTheDocument();
    expect(alert()).toHaveTextContent(expired);
    expect(screen.getByLabelText('Contraseña')).toHaveValue('');
  });

  it('429: muestra la espera en minutos', async () => {
    await renderSecurity(false, {
      '/auth/2fa/setup': [
        problem('too-many-attempts', 429, 'Demasiados intentos', { 'Retry-After': '240' }),
      ],
    });

    await user.click(button('Activar'));
    await user.type(screen.getByLabelText('Contraseña'), PASSWORD);
    await user.click(button('Continuar'));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Demasiados intentos. Probá de nuevo en 4 minutos.',
    );
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it.each([
    ['503', () => problem('temporarily-unavailable', 503)],
    ['un error de red', () => new TypeError('Network request failed')],
  ])('%s: "Reintentar" repite la acción', async (_, failure) => {
    const { calls } = await renderSecurity(false, {
      '/auth/2fa/setup': [failure(), json({ otpauth_uri: OTPAUTH, secret: SECRET })],
    });

    await user.click(button('Activar'));
    await user.type(screen.getByLabelText('Contraseña'), PASSWORD);
    await user.click(button('Continuar'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(button('Reintentar'));

    expect(await screen.findByText('Escaneá el código QR')).toBeInTheDocument();
    expect(calls('/auth/2fa/setup')).toHaveLength(2);
    expect(getStoredSession()).toEqual(session);
  });
});

describe('Seguridad: contraseña incorrecta', () => {
  it.each([
    ['activar', false, 'Activar', 'Continuar', '/auth/2fa/setup'],
    ['regenerar', true, 'Generar códigos nuevos', 'Generar códigos nuevos', '/auth/2fa/recovery-codes'],
    ['desactivar', true, 'Desactivar', 'Desactivar', '/auth/2fa/disable'],
  ])('al %s: "Contraseña incorrecta." y no cierra la sesión', async (_, enabled, open, submit, path) => {
    vi.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      // Desactivar pide confirmar antes de la contraseña.
      buttons?.find((option) => option.style === 'destructive')?.onPress?.();
    });
    await renderSecurity(enabled, { [path]: [problem('invalid-password', 403)] });

    await user.click(button(open));
    await user.type(screen.getByLabelText('Contraseña'), 'OtraCosa9');
    await user.click(button(submit));

    expect(await screen.findByRole('alert')).toHaveTextContent('Contraseña incorrecta.');
    expect(screen.getByLabelText('Contraseña')).toBeInTheDocument();
    expect(getStoredSession()).toEqual(session);
  });
});

describe('Seguridad: cuenta solo de Google', () => {
  const googleMessage =
    'Tu cuenta usa Google para iniciar sesión. Para protegerla con verificación en dos pasos, activala en tu cuenta de Google.';

  it('sin contraseña: en lugar de "Activar" explica que lo activa en Google', async () => {
    await renderSecurity(false, {}, { hasPassword: false });

    expect(screen.getByText(googleMessage)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activar' })).not.toBeInTheDocument();
  });

  it('con contraseña (has_password true) se ofrece "Activar" como siempre', async () => {
    await renderSecurity(false, {}, { hasPassword: true });

    expect(button('Activar')).toBeInTheDocument();
    expect(screen.queryByText(googleMessage)).not.toBeInTheDocument();
  });

  it.each([
    ['activar', false, 'Activar', 'Continuar', '/auth/2fa/setup'],
    ['regenerar', true, 'Generar códigos nuevos', 'Generar códigos nuevos', '/auth/2fa/recovery-codes'],
    ['desactivar', true, 'Desactivar', 'Desactivar', '/auth/2fa/disable'],
  ])('si igual llega un 409 federated-account al %s, muestra su detail', async (_, enabled, open, submit, path) => {
    const detail = 'Tu cuenta usa Google para iniciar sesión. Detalle del backend.';
    vi.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      // Desactivar pide confirmar antes de la contraseña.
      buttons?.find((option) => option.style === 'destructive')?.onPress?.();
    });
    await renderSecurity(enabled, { [path]: [problem('federated-account', 409, detail)] });

    await user.click(button(open));
    await user.type(screen.getByLabelText('Contraseña'), PASSWORD);
    await user.click(button(submit));

    expect(await screen.findByRole('alert')).toHaveTextContent(detail);
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Olvidé mi contraseña' })).not.toBeInTheDocument();
    expect(getStoredSession()).toEqual(session);
  });
});

describe('Seguridad: regenerar y desactivar', () => {
  it('regenerar muestra los 10 nuevos, avisa que los anteriores no sirven y oculta el aviso de CA4', async () => {
    storage.setItem(NOTICE_KEY, JSON.stringify({ recoveryCodesRemaining: 3 }));
    const { calls } = await renderSecurity(true, {
      '/auth/2fa/recovery-codes': [json({ recovery_codes: NEW_CODES })],
    });
    expect(screen.getByText(/Usaste un código de recuperación/)).toBeInTheDocument();

    await user.click(button('Generar códigos nuevos'));
    expect(screen.queryByText(/PASO \d DE 3/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Contraseña'), PASSWORD);
    await user.click(button('Generar códigos nuevos'));

    expect(await screen.findByText('Guardá tus códigos de recuperación')).toBeInTheDocument();
    expect(screen.getByText(/Los códigos anteriores ya no sirven\./)).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Códigos de recuperación' });
    expect(within(list).getAllByText(/^[A-Z0-9]{4}-/).map((item) => item.textContent)).toEqual(
      NEW_CODES,
    );
    expect(storage.getItem(NOTICE_KEY)).toBeNull();
    expect(calls('/auth/2fa/recovery-codes')[0].body).toEqual({ password: PASSWORD });

    await user.click(button('Ya los guardé'));
    expect(screen.queryByText(/Usaste un código de recuperación/)).not.toBeInTheDocument();
    expect(alert()).toHaveTextContent(
      'Generaste códigos de recuperación nuevos. Los anteriores ya no sirven.',
    );
  });

  it('desactivar: confirmación que explica qué cambia → contraseña → inactivo', async () => {
    const confirm = vi.spyOn(Alert, 'alert');
    const { calls } = await renderSecurity(true, {
      '/auth/2fa/disable': [new Response(null, { status: 204 })],
    });

    await user.click(button('Desactivar'));
    expect(confirm).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = confirm.mock.calls[0] as [
      string,
      string,
      { text: string; style?: string; onPress?: () => void }[],
    ];
    expect(title).toBe('Desactivar la verificación en dos pasos');
    expect(message).toMatch(/el inicio de sesión va a dejar de pedirte el código/);
    expect(buttons.map((option) => option.text)).toEqual(['Cancelar', 'Desactivar']);
    expect(calls('/auth/2fa/disable')).toEqual([]);

    act(() => buttons[1].onPress?.());
    await user.type(screen.getByLabelText('Contraseña'), PASSWORD);
    await user.click(button('Desactivar'));

    await waitFor(() => expect(screen.getByText('Desactivada')).toBeInTheDocument());
    expect(button('Activar')).toBeInTheDocument();
    expect(alert()).toHaveTextContent('Desactivaste la verificación en dos pasos.');
    expect(calls('/auth/2fa/disable')).toEqual([
      { body: { password: PASSWORD }, authorization: 'Bearer access' },
    ]);
  });

  it('desactivar: "Cancelar" en la confirmación no pide la contraseña', async () => {
    const confirm = vi.spyOn(Alert, 'alert');
    await renderSecurity(true);

    await user.click(button('Desactivar'));
    const buttons = confirm.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    act(() => buttons[0].onPress?.());

    expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument();
    expect(screen.getByText('Activada')).toBeInTheDocument();
  });
});

it('the security confirmation password has a hidden-by-default visibility toggle', async () => {
  const user = userEvent.setup();
  await renderSecurity(false);
  await user.click(button('Activar'));
  const password = screen.getByLabelText('Contraseña');
  expect(password).toHaveAttribute('data-secure', 'true');
  await user.type(password, PASSWORD);
  await user.click(button('Mostrar contraseña'));
  expect(password).not.toHaveAttribute('data-secure');
  expect(password).toHaveValue(PASSWORD);
});
