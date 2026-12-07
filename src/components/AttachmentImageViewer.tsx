import { useMemo, useRef, useState } from 'react';
import { Alert, Modal, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AttachmentImage } from './AttachmentImage';
import type { ViewableImage } from './AttachmentImage';
import { exportAttachmentImage } from './attachmentImageFiles';
import { fitImage, moveImage } from './attachmentImageGeometry';
import type { ImagePoint, ImageTransform } from './attachmentImageGeometry';

const initial: ImageTransform = { scale: 1, x: 0, y: 0 };
const points = (event: GestureResponderEvent): ImagePoint[] => event.nativeEvent.touches.slice(0, 2)
  .map((touch) => ({ x: touch.pageX, y: touch.pageY }));

/** A modal leaves the underlying FlatList mounted at its current position. */
export function AttachmentImageViewer({ image, onClose, onPrevious, onNext }: {
  image: ViewableImage; onClose: () => void; onPrevious?: () => void; onNext?: () => void;
}) {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [box, setBox] = useState({ width: window.width, height: window.height });
  const [dimensions, setDimensions] = useState({ width: image.width ?? box.width, height: image.height ?? box.height });
  const [transform, setTransform] = useState(initial);
  const current = useRef(initial);
  const gesture = useRef<{ base: ImageTransform; start: ImagePoint[] }>({ base: initial, start: [] });
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const fitted = fitImage(dimensions, box);
  const layout = useRef({ fitted, box });
  layout.current = { fitted, box };
  const apply = (value: ImageTransform) => { current.current = value; setTransform(value); };
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: (event) => event.nativeEvent.touches.length > 1,
    onMoveShouldSetPanResponder: (event) => event.nativeEvent.touches.length > 1 || current.current.scale > 1,
    onPanResponderGrant: (event) => { gesture.current = { base: current.current, start: points(event) }; },
    onPanResponderMove: (event) => {
      const next = points(event);
      if (next.length !== gesture.current.start.length) {
        gesture.current = { base: current.current, start: next };
        return;
      }
      apply(moveImage(gesture.current.base, gesture.current.start, next, layout.current.fitted, layout.current.box));
    },
    onPanResponderRelease: () => { gesture.current.start = []; },
    onPanResponderTerminate: () => { gesture.current.start = []; },
  }), []);
  const exportFile = async (action: 'save' | 'share') => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try { await exportAttachmentImage(image, action); }
    catch (error) {
      // Dismissing a native picker is not a failed image download.
      if (!/cancel/i.test(String(error))) Alert.alert('No se pudo completar la operación', 'Revisá tu conexión y volvé a intentarlo.');
    } finally { busyRef.current = false; setBusy(false); }
  };
  return <Modal visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
    <View style={styles.root} accessibilityViewIsModal>
      <View accessibilityLabel="Imagen ampliada" style={StyleSheet.absoluteFill}
        onLayout={(event) => { setBox(event.nativeEvent.layout); apply(initial); }} {...responder.panHandlers}>
        <View style={styles.center}>
          <View style={{ ...fitted, transform: [{ translateX: transform.x }, { translateY: transform.y }, { scale: transform.scale }] }}>
            <AttachmentImage image={image} onDimensions={setDimensions} />
          </View>
        </View>
      </View>
      <View style={[styles.toolbar, { paddingTop: insets.top + 8 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Cerrar visor" onPress={onClose}><Text style={styles.button}>Cerrar</Text></Pressable>
        <Text style={styles.name} numberOfLines={1}>{image.name}</Text>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => apply(initial)}><Text style={styles.button}>Restablecer zoom</Text></Pressable>
      </View>
      <View style={[styles.actions, { paddingBottom: insets.bottom + 12 }]}>
        {onPrevious && <Pressable accessibilityRole="button" onPress={onPrevious}><Text style={styles.button}>Anterior</Text></Pressable>}
        {onNext && <Pressable accessibilityRole="button" onPress={onNext}><Text style={styles.button}>Siguiente</Text></Pressable>}
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void exportFile('save')}><Text style={styles.button}>Descargar</Text></Pressable>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void exportFile('share')}><Text style={styles.button}>Compartir</Text></Pressable>
        {busy && <Text style={styles.button}>Preparando archivo…</Text>}
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  toolbar: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 8 },
  name: { flex: 1, color: '#fff', fontSize: 12 },
  button: { color: '#fff', padding: 10, fontSize: 12 },
  actions: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.7)' },
});
