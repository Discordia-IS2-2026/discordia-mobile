import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth, useNotificationSettings, useUnread, useUserProfiles } from '@discordia/core';
import type { ServerSummary } from '@discordia/core';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import logo from '../../assets/icon.png';
import { mentionCountLabel } from '../mentionCount';
import { settingsReturnRoute, useNav } from '../navigation';
import { useServers } from '../servers';
import { colors, spacing } from '../theme';
import { avatarColor, avatarInitials, initialsOf, SELF_TONE } from './Avatar';
import { CreateServerModal } from './CreateServerModal';
import { PlusIcon } from './icons';
import { MentionBadge } from './MentionBadge';
import { MutedIcon } from './MutedIcon';
import { ServerNotificationsSheet, serverOptionsPressProps } from './ServerNotificationSettings';

interface ServerRailProps {
  activeServerId?: string | null;
}

/** Rail de servidores del diseño: 56pt a la izquierda de cada pantalla. */
export function ServerRail({ activeServerId }: ServerRailProps) {
  const { servers } = useServers();
  const { serverSetting } = useNotificationSettings();
  const { unreadServerIds, serverMentionCount } = useUnread();
  const { go, route } = useNav();
  // El inicio de la app (Home) es la pestaña del logo, como el botón de Discord.
  const homeActive = !activeServerId && route.name === 'home';
  const { user } = useAuth();
  const selfAvatarUrl = useUserProfiles(user ? [user.id] : [])[user?.id ?? '']?.avatar_url;
  const insets = useSafeAreaInsets();
  const [creating, setCreating] = useState(false);
  // Una foto que no carga vuelve a las iniciales, como el resto de los avatares.
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  // Mantener apretado un servidor: silenciar y notificaciones (como un canal).
  const [optionsServer, setOptionsServer] = useState<ServerSummary | null>(null);

  const userName = user?.name?.trim() || 'Vos';

  return (
    <View
      style={[
        styles.rail,
        {
          paddingTop: insets.top + 18,
          paddingBottom: insets.bottom + 18,
        },
      ]}
    >
      <ScrollView
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
      >
        <Pressable
          accessibilityLabel="Inicio"
          accessibilityRole="tab"
          accessibilityState={{ selected: homeActive }}
          onPress={() => go({ name: 'home' })}
          style={styles.item}
        >
          {homeActive ? <View style={styles.indicator} /> : null}
          <Image source={logo} style={styles.logo} />
        </Pressable>

        <View style={styles.divider} />

        {servers.map((server) => {
          const active = server.id === activeServerId;
          // Como en la web: barrita blanca con no leídos, badge rojo con menciones (pueden
          // ir juntos) y, si está silenciado, la campana en la otra esquina. Silenciar no
          // oculta ni la barrita ni el badge.
          const muted = serverSetting(server.id)?.muted ?? false;
          const unread = unreadServerIds.has(server.id);
          const mentions = serverMentionCount(server.id);
          const label = [
            server.name,
            muted && 'silenciado',
            unread && 'tiene mensajes sin leer',
            mentions > 0 && mentionCountLabel(mentions),
          ]
            .filter(Boolean)
            .join(', ');
          return (
            <Pressable
              accessibilityLabel={label}
              accessibilityRole="tab"
              key={server.id}
              // En el servidor abierto vuelve a la lista de canales; en otro, entra a su canal predeterminado.
              onPress={() =>
                go({ name: 'server', server, key: Date.now(), openDefaultChannel: !active })
              }
              {...serverOptionsPressProps(() => setOptionsServer(server))}
              style={styles.item}
            >
              {active ? <View style={styles.indicator} /> : null}
              {/* En el servidor abierto la barra alta ya ocupa ese lugar (la web la oculta igual). */}
              {unread && !active ? (
                <View
                  accessible
                  accessibilityLabel="tiene mensajes sin leer"
                  style={styles.unreadPill}
                />
              ) : null}
              <View style={[styles.avatar, { backgroundColor: avatarColor(server.name) }]}>
                {server.iconUrl ? (
                  <Image source={{ uri: server.iconUrl }} style={styles.avatarImage} />
                ) : (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.avatarText,
                      initialsOf(server.name).length > 1 && styles.avatarTextSmall,
                    ]}
                  >
                    {initialsOf(server.name)}
                  </Text>
                )}
              </View>
              {muted ? (
                <View style={styles.mutedBadge}>
                  <MutedIcon color={colors.textSecondary} size={10} />
                </View>
              ) : null}
              <MentionBadge count={mentions} style={styles.mentionBadge} />
            </Pressable>
          );
        })}

        <View style={styles.divider} />

        <Pressable
          accessibilityLabel="Crear servidor"
          accessibilityRole="button"
          onPress={() => setCreating(true)}
          style={styles.button}
        >
          <PlusIcon size={18} />
        </Pressable>
      </ScrollView>

      <Pressable
        accessibilityLabel="Tu perfil"
        accessibilityRole="button"
        onPress={() => go({ name: 'profile' })}
        style={styles.userButton}
      >
        {/* Como el botón de perfil del rail de la web: marco con el degradado del usuario
            actual y, adentro, la foto o dos iniciales sobre el fondo de campo. */}
        <LinearGradient
          colors={SELF_TONE}
          end={{ x: 1, y: 1 }}
          start={{ x: 0, y: 0 }}
          style={styles.userFrame}
        >
          {selfAvatarUrl && selfAvatarUrl !== failedAvatar ? (
            <Image
              onError={() => setFailedAvatar(selfAvatarUrl)}
              source={{ uri: selfAvatarUrl }}
              style={styles.userAvatar}
            />
          ) : (
            <View style={styles.userAvatar}>
              <Text numberOfLines={1} style={styles.userInitials}>
                {avatarInitials(userName, 2)}
              </Text>
            </View>
          )}
        </LinearGradient>
      </Pressable>

      {creating ? <CreateServerModal onClose={() => setCreating(false)} /> : null}
      {optionsServer ? (
        <ServerNotificationsSheet
          onClose={() => setOptionsServer(null)}
          // Como la flechita: Ajustes del servidor; al cerrarlos vuelve a la pantalla actual.
          onOpenSettings={() =>
            go({
              name: 'server',
              server: optionsServer,
              key: Date.now(),
              openSettings: true,
              settingsBack: settingsReturnRoute(route),
            })
          }
          server={optionsServer}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rail: {
    width: 56,
    paddingTop: 18,
    paddingBottom: 18,
    backgroundColor: colors.rail,
    alignItems: 'center',
  },
  // El ScrollView ocupa todo el ancho del rail y el margen de 8 va adentro: en Android
  // recorta lo que sale de sus bordes, y ahí van las barritas (izquierda) y los badges
  // (derecha). Con el margen afuera, quedaban cortados.
  scroll: {
    flex: 1,
    alignSelf: 'stretch',
  },
  list: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingBottom: spacing.sm,
  },
  item: {
    width: 40,
    height: 40,
  },
  indicator: {
    position: 'absolute',
    left: -8,
    top: 8,
    width: 3,
    height: 24,
    borderRadius: 2,
    backgroundColor: colors.textStrong,
  },
  // Barrita corta de no leídos, en el mismo borde que la del servidor abierto.
  unreadPill: {
    position: 'absolute',
    left: -8,
    top: 16,
    width: 3,
    height: 8,
    borderRadius: 2,
    backgroundColor: colors.textStrong,
  },
  // Abajo a la derecha, recortado contra el fondo del rail. El borde de 2 se suma
  // afuera del badge de 18 (MentionBadge): la caja crece para no apretar el número.
  mentionBadge: {
    position: 'absolute',
    right: -5,
    bottom: -5,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 3,
    borderWidth: 2,
    borderColor: colors.rail,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // Abajo a la izquierda, recortado contra el fondo del rail (como el badge de la web).
  mutedBadge: {
    position: 'absolute',
    left: -3,
    bottom: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.rail,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.rail,
  },
  logo: {
    width: 40,
    height: 40,
    borderRadius: 13,
  },
  avatarImage: {
    width: 40,
    height: 40,
    borderRadius: 13,
  },
  avatarText: {
    color: colors.textStrong,
    fontSize: 17,
    fontWeight: '600',
    includeFontPadding: false,
  },
  avatarTextSmall: {
    fontSize: 13,
  },
  divider: {
    width: 24,
    height: 1,
    borderRadius: 1,
    backgroundColor: colors.border,
    marginVertical: 2,
  },
  button: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelElevated,
  },
  userButton: {
    marginTop: spacing.sm,
  },
  userFrame: {
    width: 40,
    height: 40,
    padding: 2,
    borderRadius: 14,
  },
  userAvatar: {
    flex: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: colors.panelElevated,
  },
  userInitials: {
    color: colors.textStrong,
    fontSize: 12,
    fontWeight: '700',
    includeFontPadding: false,
  },
});
