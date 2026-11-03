import { createContext, useContext } from 'react';

/**
 * Aviso que la pantalla del PIN (PinGate) le deja al login: sesión vencida,
 * demasiados intentos, cuenta suspendida. null = el login de siempre.
 */
export const LoginNoticeContext = createContext<string | null>(null);

export const useLoginNotice = (): string | null => useContext(LoginNoticeContext);
