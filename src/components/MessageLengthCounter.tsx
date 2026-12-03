import { StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme';
import { MESSAGE_MAX_LENGTH } from './EditMessageSheet';

/** Desde qué fracción del límite se muestra el contador (como la web: 80 %). */
const COUNTER_FROM = 0.8;

/** El contenido supera el máximo de messaging (no se puede enviar). */
export const isMessageTooLong = (length: number): boolean => length > MESSAGE_MAX_LENGTH;

/**
 * Contador "n/2000" del composer (CA4: se indica el límite y no se envía), igual que
 * la web: aparece desde el 80 % y se pone rojo al pasarse. Va en su propia línea,
 * arriba del campo y alineado a la derecha, así no tapa el texto ni empuja los
 * botones en pantallas chicas. `length` es lo que se va a enviar (recortado, con
 * los tokens de mención), lo mismo que mide core y valida messaging.
 */
export function MessageLengthCounter({ length }: { length: number }) {
  if (length < MESSAGE_MAX_LENGTH * COUNTER_FROM) return null;
  const tooLong = isMessageTooLong(length);
  return (
    // El View agrupa el contador para el lector de pantalla, con el motivo si se pasó.
    <View
      accessible
      accessibilityLabel={
        tooLong
          ? `${length} de ${MESSAGE_MAX_LENGTH} caracteres: el mensaje es demasiado largo`
          : `${length} de ${MESSAGE_MAX_LENGTH} caracteres`
      }
      accessibilityLiveRegion={tooLong ? 'polite' : 'none'}
      style={styles.counterBox}
      testID="message-length-counter"
    >
      <Text style={[styles.counter, tooLong && styles.counterTooLong]}>
        {length}/{MESSAGE_MAX_LENGTH}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  counterBox: { alignSelf: 'flex-end', marginBottom: 4, marginRight: 8 },
  counter: {
    color: colors.textTertiary,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  counterTooLong: { color: colors.danger, fontWeight: '700' },
});
