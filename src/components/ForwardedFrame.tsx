import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FORWARDED_LABEL, forwardedSourceLabel } from '@discordia/core';
import type { ForwardedInfo } from '@discordia/core';

import { colors, spacing } from '../theme';

/**
 * Mensaje reenviado (como en Discord): el contenido con una línea al costado, la
 * etiqueta "Reenviado" arriba y, si quien reenvió lo eligió, de dónde viene.
 * Sin `forwarded` devuelve el contenido tal cual.
 */
export function ForwardedFrame({
  forwarded,
  children,
  light = false,
}: {
  forwarded: ForwardedInfo | undefined;
  children: ReactNode;
  /** Sobre una burbuja de color (mensajes propios en DMs). */
  light?: boolean;
}) {
  if (!forwarded) return <>{children}</>;
  const source = forwardedSourceLabel(forwarded.source);
  return (
    <View style={[styles.frame, light && styles.frameLight]}>
      <Text style={[styles.label, light && styles.textLight]}>↪ {FORWARDED_LABEL}</Text>
      {children}
      {source && (
        <Text numberOfLines={1} style={[styles.source, light && styles.textLight]}>
          {source}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderLeftWidth: 2,
    borderLeftColor: colors.borderStrong,
    paddingLeft: spacing.sm,
    gap: 2,
  },
  frameLight: {
    borderLeftColor: 'rgba(255,255,255,0.45)',
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontStyle: 'italic',
  },
  source: {
    color: colors.textMuted,
    fontSize: 11,
  },
  textLight: {
    color: 'rgba(255,255,255,0.8)',
  },
});
