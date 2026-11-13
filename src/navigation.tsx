import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";

import type {
  Channel,
  GoogleUsernameRequired,
  ServerSummary,
} from "@discordia/core";
import type { PropsWithChildren } from "react";

/** Pestañas del centro de notificaciones. */
export type NotificationsTab = "unread" | "history";

/** Pestañas del editor de un rol (preparado para Permisos y Miembros). */
export type RoleEditorTab = "permissions" | "members";

export type Route =
  /** `mfaToken`: el login con Google pidió el 2FA; LoginScreen abre el paso del código. */
  | { name: "login"; mfaToken?: string }
  | { name: "register" }
  | { name: "forgot" }
  /** Primer login con Google: elegir el nombre de usuario antes de crear la cuenta (CA1). */
  | { name: "choose-username"; signup: GoogleUsernameRequired }
  | { name: "home" }
  | { name: "server"; server: ServerSummary; key?: number }
  | { name: "channel"; channel: Channel; server: ServerSummary }
  | { name: "channel-permissions"; channel: Channel; server: ServerSummary }
  /** Canal con solo sus ids (historial, push): ChannelLinkScreen resuelve los objetos. */
  | { name: "channel-link"; serverId: string; channelId: string; back?: Route }
  /** `back`: a dónde vuelve (la pantalla que abrió la campana); sin él, al inicio. */
  | { name: "notifications"; tab?: NotificationsTab; back?: Route }
  | { name: "message-search"; server: ServerSummary }
  | { name: "profile" }
  | { name: "premium" }
  /** Seguridad de la cuenta (2FA). `back`: a dónde vuelve "‹"; sin él, al perfil. */
  | { name: "security"; back?: Route }
  /** Perfil público de otro usuario (CA1); `back` es a dónde vuelve "‹". */
  | { name: "public-profile"; userId: string; back?: Route }
  | { name: "direct-messages" }
  | { name: "direct-message"; conversationId: string; recipientId?: never }
  | { name: "direct-message"; recipientId: string; conversationId?: never }
  | { name: "members"; server: ServerSummary }
  | { name: "roles"; server: ServerSummary }
  | {
      name: "role-editor";
      server: ServerSummary;
      roleId: string;
      tab?: RoleEditorTab;
    }
  /** Vetos activos del servidor (solo el owner llega acá, desde Miembros). */
  | { name: "bans"; server: ServerSummary }
  /** Reportes del servidor (solo moderadores: desde Miembros o el aviso en vivo). */
  | { name: "reports"; server: ServerSummary }
  | { name: "transfers"; serverId?: string; server?: ServerSummary };

export type NavigationGuard = (next: Route, proceed: () => void) => void;

/** Servidor al que pertenece la pantalla, o undefined si no es de ningún servidor. */
export function routeServerId(route: Route): string | undefined {
  switch (route.name) {
    case "server":
    case "channel":
    case "message-search":
    case "members":
    case "bans":
    case "reports":
    case "roles":
    case "role-editor":
    case "channel-permissions":
      return route.server.id;
    case "channel-link":
      return route.serverId;
    case "transfers":
      return route.serverId ?? route.server?.id;
    default:
      return undefined;
  }
}

interface NavigationValue {
  route: Route;
  go: (route: Route) => void;
  registerGuard: (guard: NavigationGuard) => () => void;
  /** Security revocation invalidates server drafts; never keep a revoked route open. */
  exitRevokedServer: () => void;
}

const NavigationContext = createContext<NavigationValue | null>(null);

export function useNav(): NavigationValue {
  const context = useContext(NavigationContext);
  if (!context) {
    throw new Error("useNav must be used within a NavigationProvider");
  }
  return context;
}

export function NavigationProvider({ children }: PropsWithChildren) {
  const [route, setRoute] = useState<Route>({ name: "login" });
  const guard = useRef<NavigationGuard | null>(null);

  const registerGuard = useCallback((nextGuard: NavigationGuard) => {
    guard.current = nextGuard;
    return () => {
      if (guard.current === nextGuard) guard.current = null;
    };
  }, []);

  const go = useCallback((next: Route) => {
    if (guard.current) guard.current(next, () => setRoute(next));
    else setRoute(next);
  }, []);

  const exitRevokedServer = useCallback(() => {
    guard.current = null;
    setRoute({ name: "home" });
  }, []);

  const value = useMemo(
    () => ({ route, go, registerGuard, exitRevokedServer }),
    [route, go, registerGuard, exitRevokedServer],
  );

  return (
    <NavigationContext.Provider value={value}>
      {children}
    </NavigationContext.Provider>
  );
}
