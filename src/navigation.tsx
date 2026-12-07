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
  ServerMediaKind,
  ServerSummary,
} from "@discordia/core";
import type { PropsWithChildren } from "react";

/** Pestañas del centro de notificaciones. */
export type NotificationsTab = "unread" | "history";

/** Pestañas del editor de un rol (preparado para Permisos y Miembros). */
export type RoleEditorTab = "permissions" | "members";

export type FriendsTab = "friends" | "pending" | "add";

export type Route =
  /** `mfaToken`: el login con Google pidió el 2FA; LoginScreen abre el paso del código. */
  | { name: "login"; mfaToken?: string }
  | { name: "register" }
  | { name: "forgot" }
  /** Primer login con Google: elegir el nombre de usuario antes de crear la cuenta (CA1). */
  | { name: "choose-username"; signup: GoogleUsernameRequired }
  | { name: "home" }
  | {
      name: "server";
      server: ServerSummary;
      key?: number;
      /** Entrar al servidor: abre #general (o el primer canal de texto) en vez de la lista. */
      openDefaultChannel?: boolean;
      /** Abre Ajustes del servidor (la hoja del long press desde el rail, el inicio o un chat). */
      openSettings?: boolean;
      /** Con openSettings: a dónde vuelve al cerrar los ajustes (el rail, el inicio o el chat). */
      settingsBack?: Route;
    }
  | {
      name: "channel";
      channel: Channel;
      server: ServerSummary;
      messageId?: string;
    }
  | {
      name: "thread";
      thread: Channel;
      parent: Channel;
      server: ServerSummary;
      messageId?: string;
    }
  | { name: "channel-permissions"; channel: Channel; server: ServerSummary }
  /**
   * Canal con solo sus ids (historial, push): ChannelLinkScreen resuelve los objetos.
   * Si es un hilo, abre el hilo (desde su canal padre) con scroll a `messageId`.
   */
  | {
      name: "channel-link";
      serverId: string;
      channelId: string;
      messageId?: string;
      back?: Route;
    }
  /**
   * Servidor con solo su id (push e historial de una transferencia ya resuelta):
   * ServerLinkScreen lo busca entre tus servidores y abre su lista de canales.
   */
  | { name: "server-link"; serverId: string; back?: Route }
  /** `back`: a dónde vuelve (la pantalla que abrió la campana); sin él, al inicio. */
  | { name: "notifications"; tab?: NotificationsTab; back?: Route }
  | { name: "message-search"; server: ServerSummary }
  /** Galería multimedia del servidor (imágenes, videos y archivos). */
  | { name: "server-media"; server: ServerSummary; kind?: ServerMediaKind }
  /** Boosts del servidor: nivel, beneficios, boostear y retirar (cualquier miembro). */
  | { name: "server-boosts"; server: ServerSummary }
  | { name: "profile" }
  /** Premium returns to its entry screen, preserving revocation checks on `back`. */
  | { name: "premium"; back?: Route }
  | { name: "points"; back?: Route }
  /** Seguridad de la cuenta (2FA). `back`: a dónde vuelve "‹"; sin él, al perfil. */
  | { name: "security"; back?: Route }
  /** Tono de llamada y sonido de mensaje (vuelve al perfil). */
  | { name: "sounds" }
  /** Perfil público de otro usuario (CA1); `back` es a dónde vuelve "‹". */
  | { name: "public-profile"; userId: string; back?: Route }
  | { name: "direct-messages" }
  /** Amigos (US Amigos): lista, solicitudes pendientes y agregar por nombre de usuario. */
  | { name: "friends"; tab?: FriendsTab }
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
  | { name: "audit-log"; server: ServerSummary }
  /** Palabras prohibidas del servidor (solo moderadores: desde Miembros). */
  | { name: "word-filter"; server: ServerSummary }
  | { name: "transfers"; serverId?: string; server?: ServerSummary };

export type NavigationGuard = (next: Route, proceed: () => void) => void;

/** Servidor al que pertenece la pantalla, o undefined si no es de ningún servidor. */
export function routeServerId(route: Route): string | undefined {
  switch (route.name) {
    case "server":
    case "channel":
    case "thread":
    case "message-search":
    case "server-media":
    case "server-boosts":
    case "members":
    case "bans":
    case "reports":
    case "audit-log":
    case "word-filter":
    case "roles":
    case "role-editor":
    case "channel-permissions":
      return route.server.id;
    case "channel-link":
    case "server-link":
      return route.serverId;
    case "transfers":
      return route.serverId ?? route.server?.id;
    default:
      return undefined;
  }
}

/** Includes nested return destinations, not just the currently visible screen. */
export function routeServerIds(route: Route): string[] {
  const id = routeServerId(route);
  return [
    ...(id ? [id] : []),
    ...("back" in route && route.back ? routeServerIds(route.back) : []),
  ];
}

export function sanitizeRevokedRoute(
  route: Route,
  revoked: ReadonlySet<string>,
): Route {
  const id = routeServerId(route);
  if (id && revoked.has(id)) return { name: "home" };
  if ("back" in route && route.back) {
    const back = sanitizeRevokedRoute(route.back, revoked);
    if (back !== route.back) return { ...route, back };
  }
  return route;
}

interface NavigationValue {
  route: Route;
  go: (route: Route, from?: Route) => void;
  registerGuard: (guard: NavigationGuard) => () => void;
  /** Security revocation invalidates server drafts; never keep a revoked route open. */
  exitRevokedServer: (serverId?: string) => void;
  restoreServerAccess: (serverId: string) => void;
}

const NavigationContext = createContext<NavigationValue | null>(null);

/**
 * La pantalla a la que vuelven los Ajustes del servidor abiertos desde otra: la misma,
 * pero sin volver a abrir ajustes (si ya era un servidor abierto con openSettings).
 */
export function settingsReturnRoute(route: Route): Route {
  if (route.name !== "server") return route;
  return { ...route, openSettings: undefined, settingsBack: undefined };
}

export function useNav(): NavigationValue {
  const context = useContext(NavigationContext);
  if (!context) {
    throw new Error("useNav must be used within a NavigationProvider");
  }
  return context;
}

/** Igual que useNav, pero null fuera de un NavigationProvider (barras globales, tests). */
export function useOptionalNav(): NavigationValue | null {
  return useContext(NavigationContext);
}

export function NavigationProvider({ children }: PropsWithChildren) {
  const [route, setRoute] = useState<Route>({ name: "login" });
  const guard = useRef<NavigationGuard | null>(null);
  const revoked = useRef(new Set<string>());
  const routeRef = useRef(route);
  routeRef.current = route;

  const registerGuard = useCallback((nextGuard: NavigationGuard) => {
    guard.current = nextGuard;
    return () => {
      if (guard.current === nextGuard) guard.current = null;
    };
  }, []);

  const go = useCallback((next: Route, from?: Route) => {
    if (from && routeRef.current !== from) return;
    // Conditional redirects cannot overwrite a newer user navigation, even when
    // both updates are queued before React commits the new route.
    const proceed = () =>
      setRoute((current) => {
        if (from && current !== from) return current;
        if (
          current.name === "server" &&
          next.name === "server" &&
          current.server.id === next.server.id &&
          current.key === next.key &&
          Boolean(current.openDefaultChannel) ===
            Boolean(next.openDefaultChannel) &&
          Boolean(current.openSettings) === Boolean(next.openSettings) &&
          current.settingsBack === next.settingsBack
        )
          return current;
        return sanitizeRevokedRoute(next, revoked.current);
      });
    if (guard.current)
      guard.current(sanitizeRevokedRoute(next, revoked.current), proceed);
    else proceed();
  }, []);

  const exitRevokedServer = useCallback((serverId?: string) => {
    if (!serverId) {
      guard.current = null;
      setRoute({ name: "home" });
      return;
    }
    revoked.current.add(serverId);
    if (routeServerId(routeRef.current) === serverId) guard.current = null;
    setRoute((current) => sanitizeRevokedRoute(current, revoked.current));
  }, []);
  const restoreServerAccess = useCallback((serverId: string) => {
    revoked.current.delete(serverId);
  }, []);

  const value = useMemo(
    () => ({
      route,
      go,
      registerGuard,
      exitRevokedServer,
      restoreServerAccess,
    }),
    [route, go, registerGuard, exitRevokedServer, restoreServerAccess],
  );

  return (
    <NavigationContext.Provider value={value}>
      {children}
    </NavigationContext.Provider>
  );
}
