import { useEffect, useState } from 'react';

import { AuthProvider, configureDiscordia, getUserErrorMessage, useAuth } from '@discordia/core';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { buildConfig } from './src/config';
import { NavigationProvider, useNav } from './src/navigation';
import { createMobileStorage } from './src/storage';
import { colors, spacing } from './src/theme';
import { ChannelScreen } from './src/screens/ChannelScreen';
import { ForgotPasswordScreen } from './src/screens/ForgotPasswordScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { MembersScreen } from './src/screens/MembersScreen';
import { OwnershipTransfersScreen } from './src/screens/OwnershipTransfersScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { RegisterScreen } from './src/screens/RegisterScreen';
import { ServerScreen } from './src/screens/ServerScreen';
import { MobileUnreadProvider } from './src/unread/MobileUnreadProvider';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

function Splash() {
  return (
    <View style={styles.splash}>
      <ActivityIndicator color={colors.accent} size="large" />
      <Text style={styles.splashText}>Conectando con Discordia...</Text>
    </View>
  );
}

function Content() {
  const { user } = useAuth();
  const { route, go } = useNav();

  useEffect(() => {
    if (!user) {
      go({ name: 'login' });
    }
  }, [user, go]);

  if (!user) {
    switch (route.name) {
      case 'register':
        return <RegisterScreen />;
      case 'forgot':
        return <ForgotPasswordScreen />;
      default:
        return <LoginScreen />;
    }
  }

  // Como el AppShell de la web: los no leídos solo existen con sesión, y el
  // provider se desmonta (cierra el socket) al cerrar sesión.
  return (
    <MobileUnreadProvider>
      <AuthenticatedScreen />
    </MobileUnreadProvider>
  );
}

function AuthenticatedScreen() {
  const { route } = useNav();

  switch (route.name) {
    case 'register':
    case 'forgot':
      return <LoginScreen />;
    case 'profile':
      return <ProfileScreen />;
    case 'members':
      return <MembersScreen server={route.server} />;
    case 'transfers':
      return <OwnershipTransfersScreen serverId={route.serverId} server={route.server} />;
    case 'channel':
      return <ChannelScreen channel={route.channel} server={route.server} />;
    case 'server':
      return <ServerScreen key={route.key ?? 0} server={route.server} />;
    case 'home':
    default:
      return <HomeScreen />;
  }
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
        if (!cancelled) setError(getUserErrorMessage(caught, 'No pudimos inicializar la app.'));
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
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
    textAlign: 'center',
    marginHorizontal: spacing.xl,
  },
});