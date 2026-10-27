import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { VideoTrack } from '@livekit/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radius, spacing } from '../../theme';
import { useVoice } from '../../voice/useVoice';
import type { ScreenShare } from '../../voice/VoiceContext';

/** Un video del canal: una pantalla compartida o una camara encendida. */
interface VideoItem {
  /** `screen:<userId>` o `camera:<userId>`: una persona puede tener las dos a la vez. */
  key: string;
  kind: 'screen' | 'camera';
  identity: string;
  name: string;
  isLocal: boolean;
  trackRef: ScreenShare['trackRef'];
}

interface Position {
  x: number;
  y: number;
}

const EDGE = 8; // margen minimo con los bordes de la pantalla
const MAX_WIDTH = 420;

/** Mantiene la tarjeta entera dentro de la pantalla (nunca queda inalcanzable). */
export function clampPosition(
  position: Position,
  card: { width: number; height: number },
  area: { width: number; top: number; bottom: number },
): Position {
  const maxX = Math.max(EDGE, area.width - card.width - EDGE);
  const maxY = Math.max(area.top + EDGE, area.bottom - card.height - EDGE);
  return {
    x: Math.min(Math.max(EDGE, position.x), maxX),
    y: Math.min(Math.max(area.top + EDGE, position.y), maxY),
  };
}

/**
 * Pantallas compartidas y camaras del canal de voz activo (CA1), en una tarjeta flotante sobre
 * la app: la llamada sigue mientras se navega, y la tarjeta tambien. Desaparece cuando nadie
 * comparte ni tiene la camara encendida (CA2) o cuando cierro las pantallas que se comparten;
 * las pantallas se reabren con el "EN VIVO" del panel de voz.
 * Se mueve arrastrando la barra de arriba, se minimiza y se abre a pantalla completa.
 *
 * Mi propia pantalla no se muestra como video: mientras comparto estoy en otra app, y
 * verla dentro de la que se esta capturando daria un espejo infinito. Mi propia camara si se
 * muestra (espejada), como vista previa.
 */
export function VideoStage() {
  const { screenShares, closedScreenShares, screenFocus, closeScreenShare, cameraShares, toggleScreenShare } =
    useVoice();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const [cardSize, setCardSize] = useState({ width: 0, height: 0 });

  const area = useMemo(
    () => ({ width: window.width, top: insets.top, bottom: window.height - insets.bottom }),
    [window.width, window.height, insets.top, insets.bottom],
  );
  // Valores al dia para el PanResponder (se crea una sola vez).
  const latest = useRef({ position, cardSize, area });
  latest.current = { position, cardSize, area };
  const dragStart = useRef<Position>({ x: 0, y: 0 });

  // Pedir mirar una pantalla (desde el panel de voz) la pone al frente y la despliega.
  useEffect(() => {
    if (!screenFocus) return;
    setSelected(`screen:${screenFocus.identity}`);
    setCollapsed(false);
  }, [screenFocus]);

  // Al girar, cambiar el tamaño de la tarjeta o minimizarla, volver a encajarla.
  useEffect(() => {
    setPosition((current) => {
      if (!current) return current;
      const next = clampPosition(current, cardSize, area);
      return next.x === current.x && next.y === current.y ? current : next;
    });
  }, [area, cardSize]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        // Solo arrastra si el dedo se movio: un toque en los botones sigue siendo un toque.
        onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) + Math.abs(gesture.dy) > 4,
        onPanResponderGrant: () => {
          const { position: current, cardSize: card, area: bounds } = latest.current;
          dragStart.current = current ?? defaultPosition(card, bounds);
        },
        onPanResponderMove: (_event, gesture) => {
          const { cardSize: card, area: bounds } = latest.current;
          setPosition(
            clampPosition({ x: dragStart.current.x + gesture.dx, y: dragStart.current.y + gesture.dy }, card, bounds),
          );
        },
      }),
    [],
  );

  const visible: VideoItem[] = [
    ...screenShares
      .filter((share) => !closedScreenShares[share.identity])
      .map((share) => ({
        key: `screen:${share.identity}`,
        kind: 'screen' as const,
        identity: share.identity,
        name: share.name,
        isLocal: share.isLocal,
        trackRef: share.trackRef,
      })),
    ...cameraShares.map((camera) => ({
      key: `camera:${camera.identity}`,
      kind: 'camera' as const,
      identity: camera.identity,
      name: camera.name,
      isLocal: camera.isLocal,
      trackRef: camera.trackRef,
    })),
  ];
  const current = visible.find((item) => item.key === selected) ?? visible.find((item) => !item.isLocal) ?? visible[0];
  if (!current) return null;

  const title =
    current.kind === 'screen'
      ? current.isLocal
        ? 'Estás compartiendo tu pantalla'
        : `Pantalla de ${current.name}`
      : current.isLocal
        ? 'Tu cámara'
        : `Cámara de ${current.name}`;
  const width = Math.min(window.width - EDGE * 4, MAX_WIDTH);
  const at = position ?? defaultPosition({ width, height: cardSize.height }, area);

  return (
    <>
      <View
        accessibilityLabel="Video en vivo"
        onLayout={(event: LayoutChangeEvent) => {
          const { width: w, height: h } = event.nativeEvent.layout;
          if (w !== cardSize.width || h !== cardSize.height) setCardSize({ width: w, height: h });
        }}
        style={[styles.card, { width, left: at.x, top: at.y }]}
      >
        <View {...panResponder.panHandlers} style={styles.header} testID="screen-share-drag-handle">
          <Text style={styles.grip}>⠿</Text>
          <View style={styles.live}>
            <Text style={styles.liveText}>EN VIVO</Text>
          </View>
          <Text numberOfLines={1} style={styles.title}>
            {title}
          </Text>
          {!collapsed && !current.isLocal && (
            <Pressable
              accessibilityLabel="Pantalla completa"
              accessibilityRole="button"
              hitSlop={6}
              onPress={() => setFullscreen(true)}
              style={styles.action}
            >
              <Text style={styles.actionText}>⤢</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityLabel={collapsed ? 'Mostrar pantalla compartida' : 'Minimizar pantalla compartida'}
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => setCollapsed((value) => !value)}
            style={styles.action}
          >
            <Text style={styles.actionText}>{collapsed ? '▴' : '▾'}</Text>
          </Pressable>
          {current.kind === 'screen' && (
            <Pressable
              accessibilityLabel={current.isLocal ? 'Cerrar aviso de pantalla compartida' : `Cerrar pantalla de ${current.name}`}
              accessibilityRole="button"
              hitSlop={6}
              onPress={() => closeScreenShare(current.identity)}
              style={styles.action}
            >
              <Text style={styles.actionText}>×</Text>
            </Pressable>
          )}
        </View>

        {!collapsed && (
          <>
            {visible.length > 1 && (
              <View style={styles.tabs}>
                {visible.map((item) => (
                  <Pressable
                    accessibilityLabel={tabAccessibilityLabel(item)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: item.key === current.key }}
                    key={item.key}
                    onPress={() => setSelected(item.key)}
                    style={[styles.tab, item.key === current.key && styles.tabSelected]}
                  >
                    <Text numberOfLines={1} style={styles.tabText}>
                      {tabLabel(item)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
            {current.kind === 'screen' && current.isLocal ? (
              <View style={styles.localNotice}>
                <Text style={styles.localText}>Los demás ven tu pantalla mientras la compartas.</Text>
                <Pressable
                  accessibilityLabel="Dejar de compartir pantalla"
                  accessibilityRole="button"
                  onPress={() => void toggleScreenShare()}
                  style={styles.stopButton}
                >
                  <Text style={styles.stopText}>Dejar de compartir</Text>
                </Pressable>
              </View>
            ) : (
              <VideoSurface item={current} style={styles.video} />
            )}
          </>
        )}
      </View>

      {fullscreen && !current.isLocal && (
        <Modal animationType="fade" onRequestClose={() => setFullscreen(false)} supportedOrientations={['portrait', 'landscape']} visible>
          <View style={styles.fullscreen}>
            <VideoSurface item={current} style={styles.fullscreenVideo} />
            <Pressable
              accessibilityLabel="Salir de pantalla completa"
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setFullscreen(false)}
              style={[styles.fullscreenClose, { top: insets.top + spacing.md }]}
            >
              <Text style={styles.actionText}>×</Text>
            </Pressable>
          </View>
        </Modal>
      )}
    </>
  );
}

/** Sin moverla, la tarjeta arranca arriba a la derecha (como en la web). */
function defaultPosition(card: { width: number; height: number }, area: { width: number; top: number; bottom: number }) {
  return clampPosition({ x: area.width - card.width - EDGE * 2, y: area.top + 56 }, card, area);
}

function tabLabel(item: VideoItem) {
  if (item.kind === 'screen') return item.isLocal ? 'Tu pantalla' : item.name;
  return item.isLocal ? 'Tu cámara' : `Cámara · ${item.name}`;
}

function tabAccessibilityLabel(item: VideoItem) {
  if (item.kind === 'screen') return item.isLocal ? 'Tu pantalla' : `Ver pantalla de ${item.name}`;
  return item.isLocal ? 'Tu cámara' : `Ver cámara de ${item.name}`;
}

/** Mi camara se espeja (como un espejo); las pantallas nunca. */
function VideoSurface({ item, style }: { item: VideoItem; style: object }) {
  const label = item.kind === 'screen' ? `Pantalla de ${item.name}` : `Cámara de ${item.name}`;
  return (
    <View accessibilityLabel={label} style={style}>
      <VideoTrack
        mirror={item.kind === 'camera' && item.isLocal}
        objectFit="contain"
        style={StyleSheet.absoluteFill}
        trackRef={item.trackRef}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    zIndex: 40,
    elevation: 12,
    overflow: 'hidden',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.panelElevated,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    backgroundColor: colors.panel,
  },
  grip: { color: colors.textMuted, fontSize: 16 },
  live: { borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, backgroundColor: colors.danger },
  liveText: { color: colors.textStrong, fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  title: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '700' },
  action: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
  },
  actionText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, padding: spacing.sm },
  tab: {
    maxWidth: 160,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  tabSelected: { borderColor: colors.accent, backgroundColor: colors.accent },
  tabText: { color: colors.text, fontSize: 12 },
  video: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' },
  localNotice: { gap: spacing.sm, padding: spacing.md },
  localText: { color: colors.textSecondary, fontSize: 13 },
  stopButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.danger,
  },
  stopText: { color: colors.textStrong, fontSize: 13, fontWeight: '700' },
  fullscreen: { flex: 1, backgroundColor: '#000' },
  fullscreenVideo: { flex: 1 },
  fullscreenClose: {
    position: 'absolute',
    right: spacing.md,
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
});
