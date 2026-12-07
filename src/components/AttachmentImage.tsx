import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ImageBounds } from './attachmentImageGeometry';

export interface ViewableImage {
  uri: string;
  name: string;
  contentType: string;
  width?: number;
  height?: number;
}

/** The caller reserves the viewport: load/error/retry never change its size. */
export function AttachmentImage({ image, onDimensions }: {
  image: ViewableImage;
  onDimensions?: (size: ImageBounds) => void;
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Image
        accessibilityLabel={image.name}
        accessibilityIgnoresInvertColors
        key={attempt}
        source={{ uri: image.uri }}
        resizeMode="contain"
        // Remote camera photos must be downsampled before Android allocates a
        // full-resolution bitmap. `auto` primarily resizes local file sources.
        resizeMethod={image.contentType === 'image/gif' ? 'auto' : 'resize'}
        style={StyleSheet.absoluteFill}
        onLoad={(event) => {
          setStatus('ready');
          const { width, height } = event.nativeEvent.source;
          if (width > 0 && height > 0) onDimensions?.({ width, height });
        }}
        onError={() => setStatus('error')}
      />
      {status === 'loading' && <View pointerEvents="none" style={styles.overlay}>
        <ActivityIndicator accessibilityLabel={`Cargando ${image.name}`} color="#fff" />
      </View>}
      {status === 'error' && <View style={styles.overlay}>
        <Text style={styles.text}>No se pudo cargar la imagen.</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Reintentar ${image.name}`}
          onPress={(event) => { event.stopPropagation(); setStatus('loading'); setAttempt((value) => value + 1); }}>
          <Text style={styles.retry}>Reintentar</Text>
        </Pressable>
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(0,0,0,0.35)' },
  text: { color: '#fff', textAlign: 'center', fontSize: 12 },
  retry: { color: '#fff', fontWeight: '700', padding: 8 },
});
