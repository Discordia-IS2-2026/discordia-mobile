import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { avatarPalette, colors } from '../theme';

export type AvatarStatus = 'online' | 'away' | 'offline' | 'dnd';
export type AvatarSize = 32 | 36 | 40 | 64 | 104;

const STATUS_COLOR: Record<AvatarStatus, string> = {
  online: colors.statusOnline,
  away: colors.statusAway,
  offline: colors.statusOffline,
  dnd: colors.statusDnd,
};

/**
 * Radios de la web (Avatar: rounded-xl en 36 y 40, 20 en 64, 28 en 96): un cuadrado
 * redondeado con la misma proporción en cada tamaño.
 */
const RADIUS: Record<AvatarSize, number> = {
  32: 11,
  36: 12,
  40: 12,
  64: 20,
  104: 30,
};

/**
 * Degradados de la web (tokens.css, `tone-1` … `tone-8`, de arriba a la izquierda a
 * abajo a la derecha), en sRGB. `self` es el del usuario actual (`tone-self`).
 */
export const AVATAR_TONES = [
  ['#8e51ff', '#4f39f6'],
  ['#f6339a', '#ff8904'],
  ['#00bc7d', '#00b8db'],
  ['#2b7fff', '#8e51ff'],
  ['#e12afb', '#7f22fe'],
  ['#ffb900', '#f54900'],
  ['#00d3f2', '#155dfc'],
  ['#00d492', '#009689'],
] as const;
export const SELF_TONE = ['#7c86ff', '#7008e7'] as const;
export type AvatarGradient = readonly [string, string];

/**
 * Como `toneFor` de la web: el tono sale de un hash del id, así la misma persona
 * tiene el mismo color en toda la app (y en la web).
 */
export function avatarTone(id: string): AvatarGradient {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

/**
 * Como `initialsOf` de la web: una letra, o hasta `max` si hay varias palabras (los
 * servidores usan 2). Un nombre que arranca con un símbolo o emoji usa ese símbolo.
 */
export function avatarInitials(name: string, max = 1): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = [...words[0]][0];
  if (!/[\p{L}\p{N}]/u.test(first)) return first;
  const letters =
    max > 1 && words.length > 1
      ? words.slice(0, max).map((word) => [...word][0])
      : [first];
  return letters.join('').toUpperCase();
}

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

/** Iniciales de los íconos de servidor del rail: una letra o dos si hay varias palabras. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

interface AvatarProps {
  name: string;
  /** Id estable del usuario o servidor: define el tono del degradado (como en la web). */
  id?: string;
  uri?: string | null;
  size?: AvatarSize;
  status?: AvatarStatus | null;
  /** `self`: el usuario actual. Si se omite, sale del id (o del nombre). */
  tone?: 'self' | AvatarGradient;
  /** Fondo liso en vez del degradado (p. ej. "sin registrar" en la auditoría). */
  color?: string;
  /** Cantidad máxima de iniciales (los servidores usan 2). */
  initials?: number;
  /** Color del borde del punto de estado (debe coincidir con el fondo). */
  statusBorderColor?: string;
  style?: StyleProp<ViewStyle>;
}

/** Avatar con foto o iniciales sobre un degradado estable por id, como el de la web. */
export function Avatar({
  name,
  id,
  uri,
  size = 40,
  status = null,
  tone,
  color,
  initials = 1,
  statusBorderColor = colors.panel,
  style,
}: AvatarProps) {
  const corner = RADIUS[size];
  const dot = STATUS_SIZE[size];
  // Una foto que no carga vuelve a las iniciales (como la web).
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const showImage = Boolean(uri) && uri !== failedUri;
  const gradient = tone === 'self' ? SELF_TONE : (tone ?? avatarTone(id ?? name));

  return (
    <View style={[{ width: size, height: size }, style]}>
      <View
        style={[
          styles.base,
          {
            width: size,
            height: size,
            borderRadius: corner,
          },
          color ? { backgroundColor: color } : null,
        ]}
      >
        {!showImage && !color ? (
          <LinearGradient
            colors={gradient}
            end={{ x: 1, y: 1 }}
            start={{ x: 0, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {showImage ? (
          <Image
            accessibilityIgnoresInvertColors
            onError={() => setFailedUri(uri ?? null)}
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
            {avatarInitials(name, initials)}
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
    fontWeight: '700',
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
