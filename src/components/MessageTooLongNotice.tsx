import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme';
import { MESSAGE_MAX_LENGTH } from './EditMessageSheet';

/** Cuánto queda el aviso si el texto sigue largo (como los avisos transitorios de la web). */
export const TOO_LONG_NOTICE_MS = 3000;

export const messageTooLongNotice = (): string =>
  `No podés enviar mensajes de más de ${MESSAGE_MAX_LENGTH} caracteres.`;

/**
 * CA4: tocar Enviar pasado del máximo explica por qué no sale. `show` muestra el aviso
 * (y lo anuncia al lector de pantalla); se va solo al volver al límite o a los 3 s.
 * Cada toque reinicia el tiempo.
 */
export function useTooLongNotice(tooLong: boolean): { visible: boolean; show: () => void } {
  const [shownAt, setShownAt] = useState<number | null>(null);
  const visible = shownAt !== null && tooLong;

  useEffect(() => {
    if (!tooLong) setShownAt(null);
  }, [tooLong]);

  useEffect(() => {
    if (shownAt === null) return;
    const timer = setTimeout(() => setShownAt(null), TOO_LONG_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [shownAt]);

  const show = useCallback(() => {
    setShownAt(Date.now());
    AccessibilityInfo.announceForAccessibility(messageTooLongNotice());
  }, []);

  return { visible, show };
}

/**
 * La línea del aviso, arriba del campo y alineada a la derecha como el contador: en
 * pantallas angostas hace salto de línea (no se corta) y no comparte fila con los
 * botones, así no los empuja.
 */
export function MessageTooLongNotice({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={styles.box}
      testID="message-too-long-notice"
    >
      <Text style={styles.text}>{messageTooLongNotice()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'stretch', marginBottom: 2, marginHorizontal: 8 },
  text: {
    color: colors.danger,
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'right',
  },
});
