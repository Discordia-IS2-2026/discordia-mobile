import { useCallback, useEffect, useState } from "react";
import type { PropsWithChildren } from "react";

// Antes que nada: qué hacer con un push que llega con la app abierta.
import "./src/push/notificationHandler";

import {
  AuthProvider,
  FriendsProvider,
  NotificationSettingsProvider,
  OwnershipTransfersProvider,
  configureDiscordia,
  getUserErrorMessage,
  PresenceProvider,
  SoundPreferencesProvider,
  useAuth,
  usePresenceControls,
} from "@discordia/core";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { CameraGrid } from "./src/components/voice/CameraGrid";
import { ScreenShareStage } from "./src/components/voice/ScreenShareStage";
import { IncomingCallBanner } from "./src/components/voice/IncomingCallBanner";
import { MessageSoundPlayer } from "./src/sounds/MessageSoundPlayer";
import { SoundsScreen } from "./src/screens/SoundsScreen";
import { VoiceBar } from "./src/components/voice/VoiceBar";
import { usePushNavigation } from "./src/push/usePushNavigation";
import { usePushRegistration } from "./src/push/usePushRegistration";
import { DirectMessagesProvider } from "./src/directMessages";
import { DirectMessagesScreen } from "./src/screens/DirectMessagesScreen";
import { DirectMessageScreen } from "./src/screens/DirectMessageScreen";
import { buildConfig } from "./src/config";
import { NavigationProvider, useNav } from "./src/navigation";
import { PinGate } from "./src/pin/PinGate";
import { ServersProvider, useServers } from "./src/servers";
import { createMobileStorage } from "./src/storage";
import { colors, spacing } from "./src/theme";
import { VoiceProvider } from "./src/voice/VoiceProvider";
import { BansScreen } from "./src/screens/BansScreen";
import { ReportsScreen } from "./src/screens/ReportsScreen";
import { AuditLogScreen } from "./src/screens/AuditLogScreen";
import { WordFilterScreen } from "./src/screens/WordFilterScreen";
import { ChannelLinkScreen } from "./src/screens/ChannelLinkScreen";
import { ChannelScreen } from "./src/screens/ChannelScreen";
import { MessageSearchScreen } from "./src/screens/MessageSearchScreen";
import { ServerMediaScreen } from "./src/screens/ServerMediaScreen";
import { ServerBoostsScreen } from "./src/screens/ServerBoostsScreen";
import { ChooseUsernameScreen } from "./src/screens/ChooseUsernameScreen";
import { ForgotPasswordScreen } from "./src/screens/ForgotPasswordScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { LoginScreen } from "./src/screens/LoginScreen";
import { MembersScreen } from "./src/screens/MembersScreen";
import { NotificationsScreen } from "./src/screens/NotificationsScreen";
import { OwnershipTransfersScreen } from "./src/screens/OwnershipTransfersScreen";
import { ProfileScreen } from "./src/screens/ProfileScreen";
import { PremiumScreen } from "./src/screens/PremiumScreen";
import { PointsScreen } from "./src/screens/PointsScreen";
import { PremiumProvider } from "./src/premium/PremiumProvider";
import { SecurityScreen } from "./src/screens/SecurityScreen";
import { PublicProfileScreen } from "./src/screens/PublicProfileScreen";
import { RegisterScreen } from "./src/screens/RegisterScreen";
import { ServerRolesScreen } from "./src/screens/ServerRolesScreen";
import { ChannelPermissionsScreen } from "./src/screens/ChannelPermissionsScreen";
import { ServerScreen } from "./src/screens/ServerScreen";
import { ServerLinkScreen } from "./src/screens/ServerLinkScreen";
import { MobileUnreadProvider } from "./src/unread/MobileUnreadProvider";
import { MembershipRevocationWatcher } from "./src/MembershipRevocationWatcher";
import { ReportNotificationsWatcher } from "./src/ReportNotificationsWatcher";
import { FriendRequestWatcher } from "./src/friends/FriendRequestWatcher";
import { FriendsScreen } from "./src/screens/FriendsScreen";
import { PlatformStatusProvider } from "./src/platformStatus";
import {
  ActivityIndicator,
  AppState,
  StyleSheet,
  Text,
  View,
} from "react-native";

function Splash() {
  return (
    <View style={styles.splash}>
      <ActivityIndicator color={colors.accent} size="large" />
      <Text style={styles.splashText}>Conectando con Discordia...</Text>
    </View>
  );
}

function Screens() {
  const { user } = useAuth();
  const { route, go } = useNav();

  useEffect(() => {
    if (!user) {
      go({ name: "login" });
    }
  }, [user, go]);

  // Con sesión (al abrir la app con la sesión guardada) se arranca en el inicio: la
  // pestaña del logo del rail. Va antes que usePushNavigation para que tocar un push
  // siga abriendo su destino.
  const isAuthRoute =
    route.name === "login" ||
    route.name === "register" ||
    route.name === "forgot" ||
    route.name === "choose-username";
  useEffect(() => {
    if (user && isAuthRoute) go({ name: "home" });
  }, [user, isAuthRoute, go]);

  // Tocar un push abre su conversación; sin sesión, espera al login.
  usePushNavigation(user?.id ?? null, go);

  if (!user) {
    // SCRUM-48: con el PIN activo, al abrir en frío se pide el PIN antes del login.
    return (
      <PinGate>
        {route.name === "register" ? (
          <RegisterScreen />
        ) : route.name === "forgot" ? (
          <ForgotPasswordScreen />
        ) : route.name === "choose-username" ? (
          <ChooseUsernameScreen signup={route.signup} />
        ) : (
          <LoginScreen />
        )}
      </PinGate>
    );
  }

  return (
    <ServersProvider key={`servers:${user.id}`}>
      <DirectMessagesProvider key={user.id}>
        <MembershipRevocationWatcher />
        <ReportNotificationsWatcher />
        <FriendRequestWatcher />
        <PlatformStatusProvider key={user.id}>
          <PremiumProvider>
            <ServerScopedOwnershipTransfers>
              <AuthenticatedContent />
            </ServerScopedOwnershipTransfers>
          </PremiumProvider>
        </PlatformStatusProvider>
      </DirectMessagesProvider>
    </ServersProvider>
  );
}

/**
 * Transferencias de propiedad (como AppShell de la web): necesita la lista de
 * servidores para que las solicitudes de un servidor suspendido no cuenten.
 * Escucha el socket de notificaciones de MobileUnreadProvider.
 */
function ServerScopedOwnershipTransfers({ children }: PropsWithChildren) {
  const { servers } = useServers();
  const isServerSuspended = useCallback(
    (id: string) =>
      servers.some((server) => server.id === id && server.status === "suspended"),
    [servers],
  );
  return (
    <OwnershipTransfersProvider isServerSuspended={isServerSuspended}>
      {children}
    </OwnershipTransfersProvider>
  );
}

function AuthenticatedContent() {
  const { user } = useAuth();
  const { route } = useNav();
  // Login o sesión restaurada: registra el teléfono para push (una vez por usuario).
  usePushRegistration(user?.id ?? null);
  switch (route.name) {
    case "register":
    case "forgot":
      return <LoginScreen />;
    case "profile":
      return <ProfileScreen />;
    case "premium":
      return <PremiumScreen back={route.back} />;
    case "points":
      return <PointsScreen back={route.back} />;
    case "security":
      return <SecurityScreen back={route.back} />;
    case "sounds":
      return <SoundsScreen />;
    case "public-profile":
      return (
        <PublicProfileScreen
          key={route.userId}
          userId={route.userId}
          back={route.back}
        />
      );
    case "direct-messages":
      return <DirectMessagesScreen />;
    case "friends":
      return <FriendsScreen initialTab={route.tab} />;
    case "direct-message":
      return (
        <DirectMessageScreen
          key={route.conversationId ?? route.recipientId}
          conversationId={route.conversationId}
          recipientId={route.recipientId}
        />
      );
    case "members":
      return <MembersScreen server={route.server} />;
    case "bans":
      return <BansScreen server={route.server} />;
    case "reports":
      return (
        <ReportsScreen
          key={`reports:${route.server.id}`}
          server={route.server}
        />
      );
    case "audit-log":
      return (
        <AuditLogScreen
          key={`audit-log:${route.server.id}`}
          server={route.server}
        />
      );
    case "word-filter":
      return (
        <WordFilterScreen
          key={`word-filter:${route.server.id}`}
          server={route.server}
        />
      );
    case "roles":
      return (
        <ServerRolesScreen
          key={`roles:${route.server.id}`}
          server={route.server}
        />
      );
    case "role-editor":
      return (
        <ServerRolesScreen
          key={`roles:${route.server.id}`}
          server={route.server}
          roleId={route.roleId}
          initialTab={route.tab}
        />
      );
    case "transfers":
      return (
        <OwnershipTransfersScreen
          serverId={route.serverId}
          server={route.server}
        />
      );
    case "channel":
      return (
        <ChannelScreen
          key={`${route.server.id}:${route.channel.id}:${route.messageId ?? ""}`}
          channel={route.channel}
          initialMessageId={route.messageId}
          server={route.server}
        />
      );
    case "thread":
      return (
        <ChannelScreen
          key={`${route.server.id}:${route.thread.id}:${route.messageId ?? ""}`}
          channel={route.thread}
          initialMessageId={route.messageId}
          parentChannel={route.parent}
          server={route.server}
        />
      );
    case "channel-permissions":
      return (
        <ChannelPermissionsScreen
          key={`${route.server.id}:${route.channel.id}`}
          channel={route.channel}
          server={route.server}
        />
      );
    case "channel-link":
      return (
        <ChannelLinkScreen
          key={`${route.serverId}:${route.channelId}:${route.messageId ?? ""}`}
          serverId={route.serverId}
          channelId={route.channelId}
          messageId={route.messageId}
          back={route.back}
        />
      );
    case "server-link":
      return (
        <ServerLinkScreen
          key={route.serverId}
          serverId={route.serverId}
          back={route.back}
        />
      );
    case "notifications":
      return <NotificationsScreen initialTab={route.tab} back={route.back} />;
    case "message-search":
      return <MessageSearchScreen server={route.server} />;
    case "server-media":
      return <ServerMediaScreen kind={route.kind} server={route.server} />;
    case "server-boosts":
      return <ServerBoostsScreen server={route.server} />;
    case "server":
      return (
        <ServerScreen
          key={`${route.server.id}:${route.key ?? 0}`}
          openDefaultChannel={route.openDefaultChannel}
          openSettings={route.openSettings}
          server={route.server}
          settingsBack={route.settingsBack}
        />
      );
    case "home":
    default:
      return <HomeScreen />;
  }
}

// La llamada de voz vive POR ENCIMA de las pantallas: seguir en el canal al navegar (SCRUM-21/22).
// La barra de voz se ve en todas las pantallas mientras haya una conexion; sin sesion no hay voz.
// CA2: tocar la pantalla o volver a primer plano cuenta como actividad. La captura no
// quita el gesto a los componentes (devuelve false) y el provider limita cuántos se envían.
function ActivityRoot({ children }: PropsWithChildren) {
  const { reportActivity } = usePresenceControls();

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") reportActivity();
    });
    return () => subscription.remove();
  }, [reportActivity]);

  return (
    <View
      onStartShouldSetResponderCapture={() => {
        reportActivity();
        return false;
      }}
      style={styles.root}
    >
      {children}
    </View>
  );
}

function Content() {
  return (
    <PresenceProvider>
      <MobileUnreadProvider>
        <SoundPreferencesProvider>
        {/* Amigos: escucha friend.updated del socket de notificaciones. */}
        <FriendsProvider>
        <NotificationSettingsProvider>
          <VoiceProvider>
            <ActivityRoot>
              {/* Overlay arriba de la pantalla: solo si alguien tiene la camara encendida. */}
              <CameraGrid />
              <View style={styles.screen}>
                <Screens />
              </View>
              <VoiceBar />
              {/* Flotante sobre todas las pantallas: sigue visible al navegar. */}
              <ScreenShareStage />
              {/* Llamada privada entrante: aviso sobre toda la app, en cualquier pantalla. */}
              <IncomingCallBanner />
              {/* Sonido de mensaje con la app abierta. */}
              <MessageSoundPlayer />
            </ActivityRoot>
          </VoiceProvider>
        </NotificationSettingsProvider>
        </FriendsProvider>
        </SoundPreferencesProvider>
      </MobileUnreadProvider>
    </PresenceProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <AppRoot />
    </SafeAreaProvider>
  );
}

function AppRoot() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const storage = await createMobileStorage();
        configureDiscordia({ ...buildConfig(), storage });
        if (!cancelled) setReady(true);
      } catch (caught) {
        if (!cancelled)
          setError(
            getUserErrorMessage(caught, "No pudimos inicializar la app."),
          );
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <View style={styles.splash}>
        <Text style={styles.splashError}>{error}</Text>
      </View>
    );
  }

  if (!ready) {
    return <Splash />;
  }

  return (
    <NavigationProvider>
      <AuthProvider>
        <Content />
      </AuthProvider>
    </NavigationProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  screen: { flex: 1 },
  splash: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.lg,
    backgroundColor: colors.background,
  },
  splashText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  splashError: {
    color: colors.danger,
    fontSize: 14,
    textAlign: "center",
    marginHorizontal: spacing.xl,
  },
});
