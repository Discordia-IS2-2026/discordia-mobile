import { Pressable, StyleSheet } from 'react-native';

import { useUnread } from '@discordia/core';

import { mentionCountLabel, unreadMessagesLabel } from '../mentionCount';
import { useNav } from '../navigation';
import type { Route } from '../navigation';
import { colors } from '../theme';
import { BellIcon } from './icons';
import { MentionBadge } from './MentionBadge';

/**
 * Campana del encabezado (inicio, servidor, canal): abre el centro de notificaciones
 * con un badge de menciones + DMs sin leer. `back` es la pantalla actual: el "volver"
 * de Notificaciones regresa ahí.
 */
export function NotificationBell({ back, disabled = false }: { back: Route; disabled?: boolean }) {
  const { go } = useNav();
  const { totalMentionCount, totalDirectUnreadCount } = useUnread();
  const label = [
    'Notificaciones',
    totalMentionCount > 0 && mentionCountLabel(totalMentionCount),
    totalDirectUnreadCount > 0 && unreadMessagesLabel(totalDirectUnreadCount),
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => go({ name: 'notifications', back })}
    >
      <BellIcon size={18} />
      <MentionBadge
        count={totalMentionCount + totalDirectUnreadCount}
        label={(count) => (count === 1 ? '1 notificación' : `${count} notificaciones`)}
        style={styles.badge}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Sobresale de la esquina con un borde del color del encabezado. El borde de 2 se
  // suma afuera del badge de 18 (MentionBadge): si no se agranda la caja, el número
  // queda sin lugar y se corre a la derecha (y se corta).
  badge: {
    position: 'absolute',
    right: -8,
    top: -8,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 3,
    borderWidth: 2,
    borderColor: colors.panelSunken,
  },
});
