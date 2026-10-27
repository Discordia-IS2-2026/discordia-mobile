import { StyleSheet, Text, View } from 'react-native';
import { VideoTrack } from '@livekit/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, spacing } from '../../theme';
import { useVoice } from '../../voice/useVoice';
import type { CameraShare } from '../../voice/VoiceContext';

/**
 * Camaras encendidas en el canal de voz activo (CA1), en un panel aparte de la pantalla
 * compartida (ScreenShareStage): arriba a la izquierda, para que no se tapen con la tarjeta de
 * pantalla, que va arriba a la derecha. Mi camara se ve espejada, como vista previa. Desaparece
 * cuando nadie tiene la camara encendida (CA2). No captura toques: lo que hay debajo sigue
 * siendo usable.
 */
export function CameraStage() {
  const { cameraShares } = useVoice();
  const insets = useSafeAreaInsets();
  if (cameraShares.length === 0) return null;

  return (
    <View accessibilityLabel="Cámaras" pointerEvents="box-none" style={[styles.stage, { top: insets.top + 56 }]}>
      {cameraShares.map((camera) => (
        <CameraTile camera={camera} key={camera.identity} />
      ))}
    </View>
  );
}

function CameraTile({ camera }: { camera: CameraShare }) {
  return (
    <View accessibilityLabel={camera.isLocal ? 'Tu cámara' : `Cámara de ${camera.name}`} style={styles.tile}>
      <VideoTrack mirror={camera.isLocal} objectFit="cover" style={StyleSheet.absoluteFill} trackRef={camera.trackRef} />
      <Text numberOfLines={1} style={styles.caption}>
        {camera.isLocal ? 'Tu cámara' : camera.name}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: 'absolute',
    left: spacing.sm,
    zIndex: 40,
    width: 120,
    gap: spacing.xs,
  },
  tile: {
    width: '100%',
    aspectRatio: 16 / 9,
    overflow: 'hidden',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: '#000',
  },
  caption: {
    position: 'absolute',
    left: 4,
    bottom: 2,
    color: colors.textStrong,
    fontSize: 10,
    fontWeight: '700',
  },
});
