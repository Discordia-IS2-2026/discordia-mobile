import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { avatarPalette, colors } from '../theme';

export type AvatarStatus = 'online' | 'away' | 'offline' | 'dnd';
export type AvatarSize = 32 | 36 | 40 | 64 | 104;

const STATUS_COLOR: Record<AvatarStatus, string> = {
  online: colors.statusOnline,
  away: colors.statusAway,
  offline: colors.statusOffline,
  dnd: colors.statusDnd,
};

/** Radios exactos del sistema de diseño. */
const RADIUS: Record<AvatarSize, number> = {
  32: 10,
  36: 12,
  40: 13,
  64: 20,
  104: 34,
};

const STATUS_SIZE: Record<AvatarSize, number> = {
  32: 10,
  36: 10,
  40: 10,
  64: 12,
  104: 16,
};

/** Color estable a partir de un identificador o nombre. */
export function avatarColor(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 100000;
  }
  return avatarPalette[hash % avatarPalette.length];
}

/** Iniciales para avatares sin imagen: una letra o dos si hay varias palabras. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

interface AvatarProps {
  name: string;
  uri?: string | null;
  size?: AvatarSize;
  status?: AvatarStatus | null;
  /** Color explícito; si se omite se deriva del nombre. */
  color?: string;
  /** Color del borde del punto de estado (debe coincidir con el fondo). */
  statusBorderColor?: string;
  shape?: 'squircle' | 'circle';
  style?: StyleProp<ViewStyle>;
}

export function Avatar({
  name,
  uri,
  size = 40,
  status = null,
  color,
  statusBorderColor = colors.panel,
  shape = 'squircle',
  style,
}: AvatarProps) {
  const corner = shape === 'circle' ? size / 2 : RADIUS[size];
  const dot = STATUS_SIZE[size];
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(uri) && !failed;

  return (
    <View style={[{ width: size, height: size }, style]}>
      <View
        style={[
          styles.base,
          {
            width: size,
            height: size,
            borderRadius: corner,
            backgroundColor: color ?? avatarColor(name),
          },
        ]}
      >
        {showImage ? (
          <Image
            accessibilityIgnoresInvertColors
            onError={() => setFailed(true)}
            source={{ uri: uri ?? undefined }}
            style={{ width: size, height: size, borderRadius: corner }}
          />
        ) : (
          <Text
            numberOfLines={1}
            style={[
              styles.initials,
              { fontSize: Math.round(size * 0.36) },
              size === 104 && styles.initialsLarge,
            ]}
          >
            {initialsOf(name)}
          </Text>
        )}
      </View>
      {status ? (
        <View
          style={[
            styles.status,
            {
              width: dot,
              height: dot,
              borderRadius: dot / 2,
              backgroundColor: STATUS_COLOR[status],
              borderColor: statusBorderColor,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initials: {
    color: colors.textStrong,
    fontWeight: '600',
    includeFontPadding: false,
  },
  initialsLarge: {
    fontSize: 40,
    lineHeight: 48,
  },
  status: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    borderWidth: 2,
  },
});
