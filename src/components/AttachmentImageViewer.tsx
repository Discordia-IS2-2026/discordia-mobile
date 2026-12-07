import { useRef, useState } from 'react';
import { Alert, Modal, PanResponder, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { GestureResponderEvent, LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AttachmentImage } from './AttachmentImage';
import type { ViewableImage } from './AttachmentImage';
import { exportAttachmentImage } from './attachmentImageFiles';
import { boundImage, fitImage, moveImage, zoomImageAt } from './attachmentImageGeometry';
import type { ImagePoint, ImageTransform } from './attachmentImageGeometry';

const initial: ImageTransform = { scale: 1, x: 0, y: 0 };
const DOUBLE_TAP_MS = 300;
const TAP_SLOP = 8;
const time = (event: GestureResponderEvent) => event.nativeEvent.timestamp ?? Date.now();
const distance = (a: ImagePoint, b: ImagePoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** A modal leaves the underlying FlatList mounted at its current position. */
export function AttachmentImageViewer({ image, onClose, onPrevious, onNext }: {
  image: ViewableImage; onClose: () => void; onPrevious?: () => void; onNext?: () => void;
}) {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [box, setBox] = useState({ width: window.width, height: window.height });
  const [dimensions, setDimensions] = useState({ width: image.width ?? box.width, height: image.height ?? box.height });
  const [transform, setTransform] = useState(initial);
  const surface = useRef<View>(null);
  const origin = useRef({ x: 0, y: 0 });
  const current = useRef(initial);
  const gesture = useRef<{ base: ImageTransform; start: ImagePoint[] }>({ base: initial, start: [] });
  const tap = useRef<{ point: ImagePoint; at: number; valid: boolean } | null>(null);
  const lastTap = useRef<{ point: ImagePoint; at: number } | null>(null);
  const [interacting, setInteracting] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const fitted = fitImage(dimensions, box);
  const layout = useRef({ fitted, box });
  layout.current = { fitted, box };
  const apply = (value: ImageTransform) => {
    const bounded = boundImage(value, layout.current.fitted, layout.current.box);
    current.current = bounded; setTransform(bounded);
  };
  const reset = () => {
    gesture.current = { base: initial, start: [] };
    tap.current = null; lastTap.current = null;
    apply(initial);
  };
  const points = (event: GestureResponderEvent): ImagePoint[] => event.nativeEvent.touches.slice(0, 2)
    .map((touch) => ({ x: touch.pageX - origin.current.x, y: touch.pageY - origin.current.y }));
  const rebase = (event: GestureResponderEvent) => {
    const next = points(event);
    gesture.current = { base: current.current, start: next };
    if (next.length > 1) { if (tap.current) tap.current.valid = false; lastTap.current = null; }
  };
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width <= 0 || height <= 0) return;
    // A repeated layout notification must not undo an in-progress pinch.
    if (layout.current.box.width !== width || layout.current.box.height !== height) {
      layout.current.box = { width, height };
      setBox({ width, height }); reset();
    }
    surface.current?.measureInWindow((x, y) => { origin.current = { x, y }; });
  };
  const responder = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  if (!responder.current) responder.current = PanResponder.create({
    // Reserve ordinary image touches from the first finger; retry Pressables
    // still win in the bubble phase. Capture multi-touch before image children.
    onStartShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: (event) => event.nativeEvent.touches.length > 1,
    onMoveShouldSetPanResponder: (event) => event.nativeEvent.touches.length > 1 || current.current.scale > 1,
    onMoveShouldSetPanResponderCapture: (event) => event.nativeEvent.touches.length > 1 || current.current.scale > 1,
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
    onPanResponderGrant: (event) => {
      setInteracting(true);
      const next = points(event);
      tap.current = next.length === 1 ? { point: next[0], at: time(event), valid: true } : null;
      rebase(event);
    },
    onPanResponderStart: rebase,
    onPanResponderEnd: rebase,
    onPanResponderMove: (event) => {
      const next = points(event);
      if (tap.current && (next.length !== 1 || distance(next[0], tap.current.point) > TAP_SLOP)) {
        tap.current.valid = false; lastTap.current = null;
      }
      if (next.length !== gesture.current.start.length) {
        rebase(event);
        return;
      }
      apply(moveImage(gesture.current.base, gesture.current.start, next, layout.current.fitted, layout.current.box));
    },
    onPanResponderRelease: (event) => {
      const candidate = tap.current;
      const at = time(event);
      if (candidate?.valid && at - candidate.at <= DOUBLE_TAP_MS) {
        const previous = lastTap.current;
        if (previous && at - previous.at <= DOUBLE_TAP_MS && distance(previous.point, candidate.point) <= 24) {
          const { fitted, box } = layout.current;
          apply(zoomImageAt(current.current, current.current.scale > 1 ? 1 : 2.5, candidate.point, fitted, box));
          lastTap.current = null;
        } else lastTap.current = { point: candidate.point, at };
      } else lastTap.current = null;
      tap.current = null; gesture.current.start = []; setInteracting(false);
    },
    onPanResponderTerminate: () => {
      gesture.current.start = []; tap.current = null; lastTap.current = null; setInteracting(false);
    },
  });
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
      <View ref={surface} collapsable={false} accessibilityLabel="Imagen ampliada" style={StyleSheet.absoluteFill}
        onLayout={onLayout} {...responder.current.panHandlers}>
        <View style={styles.center}>
          <View style={{ ...fitted, transform: [{ translateX: transform.x }, { translateY: transform.y }, { scale: transform.scale }] }}>
            <AttachmentImage image={image} onDimensions={setDimensions} />
          </View>
        </View>
      </View>
      <View style={[styles.toolbar, { paddingTop: insets.top + 8 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Cerrar visor" onPress={onClose}><Text style={styles.button}>Cerrar</Text></Pressable>
        <Text style={styles.name} numberOfLines={1}>{image.name}</Text>
        {(transform.scale > 1 || transform.x !== 0 || transform.y !== 0) &&
          <Pressable accessibilityRole="button" disabled={busy} onPress={reset}><Text style={styles.button}>Restablecer zoom</Text></Pressable>}
      </View>
      <View style={[styles.actions, { paddingBottom: insets.bottom + 12 }]}>
        {onPrevious && <Pressable accessibilityRole="button" disabled={interacting} onPress={onPrevious}><Text style={styles.button}>Anterior</Text></Pressable>}
        {onNext && <Pressable accessibilityRole="button" disabled={interacting} onPress={onNext}><Text style={styles.button}>Siguiente</Text></Pressable>}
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
