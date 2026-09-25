import { useEffect, useState } from 'react';

import { AuthProvider, configureDiscordia, getUserErrorMessage, useAuth } from '@discordia/core';

import { buildConfig } from './src/config';
import { NavigationProvider, useNav } from './src/navigation';
import { createMobileStorage } from './src/storage';
import { colors, radius, spacing } from './src/theme';
import { ChannelScreen } from './src/screens/ChannelScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { ServerScreen } from './src/screens/ServerScreen';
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
    return <LoginScreen />;
  }

  switch (route.name) {
    case 'server':
      return <ServerScreen server={route.server} />;
    case 'channel':
      return <ChannelScreen channel={route.channel} server={route.server} />;
    case 'home':
    default:
      return <HomeScreen />;
  }
}

export default function App() {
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