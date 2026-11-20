import { useMemo, useRef } from 'react';
import { Modal, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import type { AccessibilityActionEvent, GestureResponderEvent, LayoutChangeEvent } from 'react-native';

import { colors, radius, spacing } from '../../theme';
import { DEFAULT_VOLUME, VOLUME_STEP, clampVolume, volumePercent } from '../../voice/voiceVolume';

interface VolumeSliderProps {
  /** Volumen de 0 a 1. */
  value: number;
  onChange: (volume: number) => void;
  label: string;
}

/**
 * Deslizador de volumen hecho con PanResponder (sin dependencias nativas: no hace falta
 * recompilar el APK). Tocar la barra salta a ese punto y arrastrar lo ajusta. Para lectores
 * de pantalla es "adjustable": deslizar arriba/abajo sube o baja de a 10%.
 */
export function VolumeSlider({ value, onChange, label }: VolumeSliderProps) {
  const widthRef = useRef(0);
  const leftRef = useRef(0);
  // El responder se crea una vez: lee siempre el onChange mas nuevo por ref.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const responder = useMemo(() => {
    const fromPageX = (pageX: number) => {
      const width = widthRef.current;
      if (width <= 0) return;
      onChangeRef.current(clampVolume((pageX - leftRef.current) / width));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Mientras arrastro, el scroll de la pantalla no me roba el gesto.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event: GestureResponderEvent) => {
        // Los hijos no reciben toques (pointerEvents="none"): locationX es relativo a la barra.
        leftRef.current = event.nativeEvent.pageX - event.nativeEvent.locationX;
        fromPageX(event.nativeEvent.pageX);
      },
      onPanResponderMove: (_event, gesture) => fromPageX(gesture.moveX),
    });
  }, []);

  const percent = volumePercent(value);
  const onAction = (event: AccessibilityActionEvent) => {
    const delta = event.nativeEvent.actionName === 'increment' ? VOLUME_STEP : -VOLUME_STEP;
    onChange(clampVolume(value + delta));
  };

  return (
    <View
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      accessibilityLabel={label}
      accessibilityRole="adjustable"
      accessibilityValue={{ min: 0, max: 100, now: percent, text: `${percent}%` }}
      accessible
      hitSlop={{ top: 12, bottom: 12 }}
      onAccessibilityAction={onAction}
      onLayout={(event: LayoutChangeEvent) => {
        widthRef.current = event.nativeEvent.layout.width;
      }}
      style={styles.slider}
      {...responder.panHandlers}
    >
      <View pointerEvents="none" style={styles.track}>
        <View style={[styles.fill, { width: `${percent}%` }]} />
      </View>
      <View pointerEvents="none" style={[styles.thumb, { left: `${percent}%` }]} />
    </View>
  );
}

interface VolumeSheetProps {
  /** A quien se le ajusta el volumen; null = cerrada. */
  target: { identity: string; name: string } | null;
  volume: number;
  onChange: (volume: number) => void;
  onClose: () => void;
}

/** Hoja para elegir cuanto oigo a alguien (o al bot de musica). Solo cambia en mi dispositivo. */
export function VolumeSheet({ target, volume, onChange, onClose }: VolumeSheetProps) {
  const percent = volumePercent(volume);
  const name = target?.name ?? '';
  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible={target !== null}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityLabel="Cerrar volumen"
          accessibilityRole="button"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View accessibilityViewIsModal style={styles.sheet}>
          <View style={styles.header}>
            <Text numberOfLines={1} style={styles.title}>
              Volumen de {name}
            </Text>
            <Text style={styles.percent}>{percent}%</Text>
          </View>
          <View style={styles.controls}>
            <Pressable
              accessibilityLabel={`Bajar volumen de ${name}`}
              accessibilityRole="button"
              disabled={volume <= 0}
              hitSlop={6}
              onPress={() => onChange(clampVolume(volume - VOLUME_STEP))}
              style={styles.step}
            >
              <Text style={styles.stepText}>−</Text>
            </Pressable>
            <View style={styles.sliderWrap}>
              <VolumeSlider label={`Volumen de ${name}`} onChange={onChange} value={volume} />
            </View>
            <Pressable
              accessibilityLabel={`Subir volumen de ${name}`}
              accessibilityRole="button"
              disabled={volume >= 1}
              hitSlop={6}
              onPress={() => onChange(clampVolume(volume + VOLUME_STEP))}
              style={styles.step}
            >
              <Text style={styles.stepText}>+</Text>
            </Pressable>
          </View>
          <Text style={styles.hint}>Solo lo cambia para vos. Los demás lo siguen oyendo igual.</Text>
          <View style={styles.footer}>
            <Pressable
              accessibilityLabel="Restablecer volumen"
              accessibilityRole="button"
              disabled={volume === DEFAULT_VOLUME}
              onPress={() => onChange(DEFAULT_VOLUME)}
              style={[styles.button, volume === DEFAULT_VOLUME && styles.buttonDisabled]}
            >
              <Text style={styles.buttonText}>Restablecer</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="Listo"
              accessibilityRole="button"
              onPress={onClose}
              style={[styles.button, styles.buttonPrimary]}
            >
              <Text style={styles.buttonText}>Listo</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const THUMB = 22;

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    padding: spacing.lg,
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    padding: spacing.lg,
    gap: spacing.md,
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, color: colors.textStrong, fontSize: 17, fontWeight: '800' },
  percent: { color: colors.textSecondary, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  sliderWrap: { flex: 1 },
  step: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: colors.panelElevated,
  },
  stepText: { color: colors.textStrong, fontSize: 20, fontWeight: '700' },
  slider: { height: 36, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.borderStrong, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: colors.accent },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    marginLeft: -THUMB / 2,
    borderRadius: THUMB / 2,
    backgroundColor: colors.textStrong,
    borderWidth: 3,
    borderColor: colors.accent,
  },
  hint: { color: colors.textMuted, fontSize: 12 },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  button: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
  },
  buttonPrimary: { backgroundColor: colors.accent },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: colors.textStrong, fontWeight: '700' },
});
