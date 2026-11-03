import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';

import { ApiError, apiClient, removeStoredSession, useAuth } from '@discordia/core';
import type { AuthSession } from '@discordia/core';

import { PinLockedScreen, PinUnlockScreen } from '../screens/PinUnlockScreen';
import { readProtectedSession } from '../storage';
import { LoginNoticeContext } from './loginNotice';
import { getLockState, verifyPin } from './pinStore';

export const SESSION_EXPIRED_MESSAGE = 'Tu sesión venció. Ingresá con tu email y contraseña.';
export const TOO_MANY_ATTEMPTS_MESSAGE = 'Demasiados intentos. Ingresá con tu email y contraseña.';
/** El detail del 403 de users; se usa el del backend si viene, como el login. */
export const ACCOUNT_SUSPENDED_MESSAGE =
  'Tu cuenta está suspendida. Comunicate con el staff de la plataforma.';
export const CONNECTION_FAILED_MESSAGE = 'No pudimos conectarnos.';

type GateState =
  | { kind: 'checking' }
  | { kind: 'pin'; email: string | null }
  | { kind: 'locked'; lockedUntil: number }
  /** El login de siempre (children), con un aviso opcional. */
  | { kind: 'open'; notice: string | null };

type Renewed = Pick<AuthSession, 'access_token' | 'refresh_token' | 'expires_in'>;

export const attemptsLeftMessage = (attemptsLeft: number) =>
  `PIN incorrecto. Te ${attemptsLeft === 1 ? 'queda 1 intento' : `quedan ${attemptsLeft} intentos`}.`;

interface PinGateProps {
  /** Las pantallas sin sesión (login, registro, etc.). */
  children: ReactNode;
  /** epoch ms; inyectable para testear el bloqueo. */
  now?: () => number;
}

/**
 * SCRUM-48: al abrir la app en frío con el PIN activo, se pide el PIN antes que el
 * login. Solo con getLockState "available" (teclado) o "locked" (cuánto falta); con
 * "disabled" o "no-session" muestra el login de siempre. Se monta solo sin usuario:
 * al volver de segundo plano no aparece.
 *
 * PIN correcto: renueva la sesión con POST /auth/refresh SIN Authorization (así un
 * 401 no dispara el cierre de sesión de core) y entra con login(). El servidor sigue
 * validando vencimiento, revocación y suspensión.
 */
export function PinGate({ children, now = Date.now }: PinGateProps) {
  const { login } = useAuth();
  const [state, setState] = useState<GateState>({ kind: 'checking' });
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  // PIN ya verificado cuya renovación falló por la red: "Reintentar" no lo vuelve a pedir.
  const [verified, setVerified] = useState<AuthSession | null>(null);

  const check = useCallback(async () => {
    try {
      const lock = await getLockState({ now });
      if (lock.status === 'available') {
        const session = await readProtectedSession();
        setState({ kind: 'pin', email: session?.user.email ?? null });
      } else if (lock.status === 'locked') {
        setState({ kind: 'locked', lockedUntil: lock.lockedUntil });
      } else {
        setState({ kind: 'open', notice: null });
      }
    } catch {
      // Sin SecureStore no hay PIN que verificar: el login de siempre.
      setState({ kind: 'open', notice: null });
    }
  }, [now]);

  useEffect(() => {
    void check();
  }, [check]);

  const open = (notice: string | null) => {
    setPin('');
    setError(null);
    setVerified(null);
    setState({ kind: 'open', notice });
  };

  async function renew(session: AuthSession) {
    setVerified(session);
    setError(null);
    try {
      const renewed = await apiClient.post<Renewed>('/auth/refresh', {
        refresh_token: session.refresh_token,
      });
      login({ ...session, ...renewed });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        removeStoredSession();
        open(SESSION_EXPIRED_MESSAGE);
      } else if (caught instanceof ApiError && caught.status === 403) {
        removeStoredSession();
        open(caught.message || ACCOUNT_SUSPENDED_MESSAGE);
      } else {
        // Red o 5xx: el PIN era correcto, no cuenta como intento.
        setError(CONNECTION_FAILED_MESSAGE);
      }
    }
  }

  async function submit() {
    if (isBusy) return;
    setIsBusy(true);
    try {
      if (verified) {
        await renew(verified);
        return;
      }
      const result = await verifyPin(pin, { now });
      setPin('');
      switch (result.status) {
        case 'ok':
          await renew(result.session);
          break;
        case 'incorrect': {
          const message = attemptsLeftMessage(result.attemptsLeft);
          setError(message);
          AccessibilityInfo.announceForAccessibility(message);
          break;
        }
        case 'locked':
          open(TOO_MANY_ATTEMPTS_MESSAGE);
          break;
        case 'invalid':
          setError('El PIN tiene al menos 6 dígitos.');
          break;
        case 'disabled':
        case 'no-session':
          open(null);
          break;
      }
    } catch {
      setError('No pudimos verificar el PIN. Probá de nuevo.');
    } finally {
      setIsBusy(false);
    }
  }

  switch (state.kind) {
    case 'checking':
      return null;
    case 'pin':
      return (
        <PinUnlockScreen
          email={state.email}
          error={error}
          isBusy={isBusy}
          onChange={(value) => {
            setPin(value);
            if (!verified) setError(null);
          }}
          onSubmit={() => void submit()}
          onUsePassword={() => open(null)}
          pin={pin}
          retrying={verified !== null}
        />
      );
    case 'locked':
      return (
        <PinLockedScreen
          lockedUntil={state.lockedUntil}
          now={now}
          onExpired={check}
          onUsePassword={() => open(null)}
        />
      );
    case 'open':
      return (
        <LoginNoticeContext.Provider value={state.notice}>{children}</LoginNoticeContext.Provider>
      );
  }
}
