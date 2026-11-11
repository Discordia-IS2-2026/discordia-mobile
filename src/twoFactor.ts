import { ApiError } from '@discordia/core';

// Textos del 2FA: los MISMOS que la web (discordia-web/src/components/twoFactorMessages.ts,
// LoginPage.tsx, TwoFactorModal.tsx y RecoveryCodeNotice.tsx). Si cambian allá, cambian acá.

export const INVALID_MFA_CODE_MESSAGE =
  'Código incorrecto o vencido. Probá con el código actual de tu app.';

export const MFA_TOKEN_INVALID_MESSAGE =
  'La verificación ya no es válida. Iniciá sesión de nuevo.';

/** Seguridad, cuentas solo de Google: el segundo factor lo da Google (igual que la web). */
export const GOOGLE_ACCOUNT_TWO_FACTOR_MESSAGE =
  'Tu cuenta usa Google para iniciar sesión. Para protegerla con verificación en dos pasos, activala en tu cuenta de Google.';

/** Login: 503 o sin conexión al verificar el código. */
export const MFA_UNAVAILABLE_MESSAGE =
  'No pudimos verificar el código. Revisá tu conexión e intentá de nuevo.';

export function retryAfterMessage(retryAfterSeconds: number | null): string {
  if (!retryAfterSeconds || retryAfterSeconds <= 0) {
    return 'Demasiados intentos. Probá de nuevo en unos minutos.';
  }
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `Demasiados intentos. Probá de nuevo en ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.`;
}

export interface TwoFactorFailure {
  message: string;
  /** 503, red o un error inesperado: la misma acción puede salir bien si se reintenta. */
  canRetry: boolean;
  problemType: string | null;
}

/** Errores de la gestión del 2FA (setup, confirm, recovery-codes, disable). Ninguno cierra la sesión. */
export function describeTwoFactorError(error: unknown): TwoFactorFailure {
  if (!(error instanceof ApiError)) {
    return {
      message: 'No pudimos conectarnos. Revisá tu conexión e intentá de nuevo.',
      canRetry: true,
      problemType: null,
    };
  }
  const problemType = error.problemType;
  switch (error.status) {
    case 400:
      if (problemType === 'invalid-mfa-code') {
        return { message: INVALID_MFA_CODE_MESSAGE, canRetry: false, problemType };
      }
      break;
    case 401:
      return {
        message: 'Tu sesión expiró. Vuelve a iniciar sesión para continuar.',
        canRetry: false,
        problemType,
      };
    case 403:
      return {
        message: problemType === 'invalid-password' ? 'Contraseña incorrecta.' : error.message,
        canRetry: false,
        problemType,
      };
    case 409:
      return { message: error.message, canRetry: false, problemType };
    case 429:
      return { message: retryAfterMessage(error.retryAfterSeconds), canRetry: false, problemType };
  }
  return {
    message: 'No pudimos completar la acción en este momento. Intentá de nuevo.',
    canRetry: error.status >= 500,
    problemType,
  };
}

/** CA4: después de entrar con un código de recuperación. */
export function recoveryCodeNoticeText(remaining: number | null): string {
  const left = remaining === null ? '' : remaining === 1 ? ' Te queda 1.' : ` Te quedan ${remaining}.`;
  return `Usaste un código de recuperación.${left} Te recomendamos generar códigos nuevos.`;
}

function formatLongDate(date: Date): string {
  return date.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** El mismo texto que el .txt que descarga la web. */
export function recoveryCodesText(codes: string[], accountEmail: string | null, date: Date): string {
  const header = [
    'Discordia - Códigos de recuperación de la verificación en dos pasos',
    ...(accountEmail ? [`Cuenta: ${accountEmail}`] : []),
    `Generados el ${formatLongDate(date)}`,
    '',
    'Cada código sirve una sola vez para iniciar sesión si no tenés tu app autenticadora.',
    'Guardalos en un lugar seguro: no se van a volver a mostrar.',
    '',
  ];
  return [...header, ...codes, ''].join('\n');
}

/** El secreto en grupos de 4, más fácil de tipear a mano (las apps ignoran los espacios). */
export function groupSecret(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(' ') ?? secret;
}
