import { Pressable, StyleSheet, View } from 'react-native';

import { useOwnershipTransfers, useUnread } from '@discordia/core';

import { mentionCountLabel } from '../mentionCount';
import { useNav } from '../navigation';
import type { Route } from '../navigation';
import { colors } from '../theme';
import { BellIcon } from './icons';
import { MentionBadge } from './MentionBadge';

/** Tope del número de la campana, como en la web ("9+"). */
const BELL_MAX_MENTIONS = 9;

/**
 * Campana del encabezado (inicio, servidor, canal), igual que la de la web
 * (TopNavigation): un punto blanco si hay algo sin leer (canales, DMs o avisos de
 * transferencia) y el badge rojo con las menciones; pueden verse juntos. `back` es la pantalla actual: el
 * "volver" de Notificaciones regresa ahí.
 */
export function NotificationBell({ back, disabled = false }: { back: Route; disabled?: boolean }) {
  const { go } = useNav();
  const { unreadServerIds, totalDirectUnreadCount, totalMentionCount } = useUnread();
  // Los avisos de transferencia solo prenden el punto: no suman al número de menciones.
  const { unreadCount: ownershipUnreadCount } = useOwnershipTransfers();
  // El punto incluye los DMs y los avisos de transferencia; el badge cuenta solo menciones.
  const hasUnread =
    unreadServerIds.size > 0 || totalDirectUnreadCount > 0 || ownershipUnreadCount > 0;
  const label =
    totalMentionCount > 0
      ? `Notificaciones, ${mentionCountLabel(totalMentionCount)}`
      : hasUnread
        ? 'Notificaciones, tiene mensajes sin leer'
        : 'Notificaciones';

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => go({ name: 'notifications', back })}
    >
      <BellIcon size={18} />
      {hasUnread ? (
        <View accessible accessibilityLabel="tiene mensajes sin leer" style={styles.dot} />
      ) : null}
      {/* Un lugar de ancho fijo anclado a la esquina: medido contra el botón (18 de ancho)
          "9+" no entraba y se partía en dos líneas, y solo se veía el "9". */}
      <View pointerEvents="none" style={styles.badgeSlot}>
        <MentionBadge count={totalMentionCount} max={BELL_MAX_MENTIONS} style={styles.badge} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Arriba a la derecha, con un anillo del color del encabezado (como la web).
  dot: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 2,
    borderColor: colors.panelSunken,
    backgroundColor: colors.textStrong,
  },
  // Abajo a la derecha, para no tapar el punto.
  badgeSlot: {
    position: 'absolute',
    right: -9,
    bottom: -9,
    width: 40,
    alignItems: 'flex-end',
  },
  // El borde de 2 se suma afuera del badge de 18 (MentionBadge): si no se agranda la
  // caja, el número se corre y se corta.
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 3,
    borderWidth: 2,
    borderColor: colors.panelSunken,
  },
});
