import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@discordia/core';

import type { Route } from '../navigation';
import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';
import { recoveryCodeNoticeText } from '../twoFactor';
import { XIcon } from './icons';

/**
 * CA4: después de entrar con un código de recuperación. Queda visible (no se cierra
 * solo, y sigue al reabrir la app) hasta que se cierra o se va a Seguridad, como en web.
 */
export function RecoveryCodeNotice({ back }: { back?: Route }) {
  const { recoveryCodeNotice, dismissRecoveryCodeNotice } = useAuth();
  const { go } = useNav();

  // Contextos armados a mano (tests) no traen los campos del 2FA.
  if (!recoveryCodeNotice || !dismissRecoveryCodeNotice) return null;

  return (
    <View accessibilityRole="alert" style={styles.notice}>
      <View style={styles.body}>
        <Text style={styles.text}>
          {recoveryCodeNoticeText(recoveryCodeNotice.recoveryCodesRemaining)}
        </Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => {
            dismissRecoveryCodeNotice();
            go({ name: 'security', back });
          }}
        >
          <Text style={styles.link}>Ir a la seguridad de la cuenta</Text>
        </Pressable>
      </View>
      <Pressable
        accessibilityLabel="Cerrar aviso"
        accessibilityRole="button"
        hitSlop={8}
        onPress={dismissRecoveryCodeNotice}
        style={styles.close}
      >
        <XIcon color={warningText} size={16} />
      </Pressable>
    </View>
  );
}

const warningText = '#f3dfa8';

const styles = StyleSheet.create({
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: '#6b5a2e',
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: '#2a2416',
  },
  body: {
    flex: 1,
    gap: spacing.sm,
  },
  text: {
    color: warningText,
    fontSize: 13,
    lineHeight: 19,
  },
  link: {
    color: '#ffe8a3',
    fontSize: 13,
    fontWeight: '800',
    textDecorationLine: 'underline',
  },
  close: {
    padding: spacing.xs,
  },
});
