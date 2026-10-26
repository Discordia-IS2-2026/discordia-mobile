import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AccessibilityInfo, PanResponder, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing } from '../theme';
import { moveItem } from '../reordering';
import { MutedIcon } from './MutedIcon';

const ROW_HEIGHT = 34;
interface Item { id: string; name: string; pinned?: boolean; heading?: boolean }
interface Props<T extends Item> {
  items: T[];
  disabled: boolean;
  onChange: (items: T[]) => void;
  onDragging: (active: boolean) => void;
  editable?: boolean;
  reorder?: (items: readonly T[], from: number, to: number) => T[];
  blockEnd?: (items: readonly T[], from: number) => number;
  accessibleDestination?: (items: readonly T[], from: number, direction: number) => number;
  onItemPress?: (item: T) => void;
  onItemLongPress?: (item: T) => void;
  /** Qué filas tienen opciones por long-press (por defecto, todas las que no son encabezado). */
  hasItemOptions?: (item: T) => boolean;
  /** Filas con mensajes sin leer: en negrita y con una marca (no en modo edición). */
  isUnread?: (item: T) => boolean;
  /** Filas silenciadas: con la campana tachada (no en modo edición). Nombre y badges no cambian. */
  isMuted?: (item: T) => boolean;
  /**
   * Algo a la derecha del nombre (no en modo edición), por ejemplo el badge de
   * menciones, y su texto accesible: se suma al de la fila, que lo tapa.
   */
  trailing?: (item: T) => { element: ReactNode; label: string } | null;
  /** Ícono u ornamento a la izquierda del nombre (canales). */
  leading?: (item: T) => ReactNode;
  /** Acción a la derecha de una categoría (por ejemplo, crear canal). */
  headingAction?: (item: T) => ReactNode;
  /** Fila resaltada como activa. */
  selectedId?: string | null;
  onRefresh?: () => void;
  refreshing?: boolean;
  bottomInset?: number;
}
interface Drag { from: number; to: number; dy: number; initialScroll: number; pageY: number }

export function DragOrderList<T extends Item>({ items, disabled, onChange, onDragging, editable = true,
  reorder = moveItem, blockEnd, accessibleDestination, onItemPress, onItemLongPress, hasItemOptions = () => true, isUnread, isMuted, trailing, leading, headingAction, selectedId, onRefresh, refreshing = false, bottomInset = 0 }: Props<T>) {
  const scroll = useRef<ScrollView>(null);
  const viewport = useRef<View>(null);
  const bounds = useRef({ top: 0, height: 0 });
  const offset = useRef(0);
  const active = useRef<Drag | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const callbacks = useRef({ items, onChange, onDragging, reorder });
  callbacks.current = { items, onChange, onDragging, reorder };

  function redraw() {
    const state = active.current;
    if (!state) return;
    const delta = state.dy + offset.current - state.initialScroll;
    const to = Math.max(0, Math.min(callbacks.current.items.length - 1, state.from + Math.round(delta / ROW_HEIGHT)));
    active.current = { ...state, to };
    setDrag({ ...active.current });
  }

  function finish(commit: boolean) {
    const state = active.current;
    active.current = null;
    setDrag(null);
    callbacks.current.onDragging(false);
    if (state && commit) {
      callbacks.current.onChange(callbacks.current.reorder(callbacks.current.items, state.from, state.to));
      AccessibilityInfo.announceForAccessibility(`Nueva posicion: ${state.to + 1}`);
    }
  }

  useEffect(() => {
    // Scroll at the edges while dragging, so offscreen destinations are reachable.
    const timer = setInterval(() => {
      const state = active.current;
      if (!state || !bounds.current.height) return;
      const { top, height } = bounds.current;
      const direction = state.pageY < top + 40 ? -1 : state.pageY > top + height - 40 ? 1 : 0;
      const max = Math.max(0, callbacks.current.items.length * ROW_HEIGHT - height);
      const next = Math.max(0, Math.min(max, offset.current + direction * 12));
      if (next !== offset.current) {
        offset.current = next;
        scroll.current?.scrollTo({ y: next, animated: false });
        redraw();
      }
    }, 40);
    return () => clearInterval(timer);
  }, []);

  const responders = useMemo(() => items.map((item, index) => PanResponder.create({
    onStartShouldSetPanResponder: () => editable && !disabled && !item.pinned,
    onMoveShouldSetPanResponder: () => editable && !disabled && !item.pinned,
    onPanResponderGrant: (event) => {
      viewport.current?.measureInWindow((_x, top, _width, height) => { bounds.current = { top, height }; });
      active.current = { from: index, to: index, dy: 0, initialScroll: offset.current, pageY: event.nativeEvent.pageY };
      setDrag({ ...active.current });
      callbacks.current.onDragging(true);
    },
    onPanResponderMove: (_event, gesture) => {
      if (!active.current) return;
      active.current = { ...active.current, dy: gesture.dy, pageY: gesture.moveY };
      redraw();
    },
    onPanResponderRelease: () => finish(true),
    onPanResponderTerminate: () => finish(false),
    onPanResponderTerminationRequest: () => false,
  })), [items, disabled, editable]);

  const preview = drag ? reorder(items, drag.from, drag.to) : items;
  const positions = new Map(preview.map((item, index) => [item.id, index]));
  const movingEnd = drag ? (blockEnd?.(items, drag.from) ?? drag.from) : -1;

  return (
    <View ref={viewport} collapsable={false} style={styles.viewport}>
      <ScrollView ref={scroll} scrollEnabled={!drag && !disabled} scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: bottomInset, paddingHorizontal: 12 }}
        refreshControl={!editable && onRefresh ? <RefreshControl onRefresh={onRefresh} refreshing={refreshing} /> : undefined}
        onScroll={(event) => { offset.current = event.nativeEvent.contentOffset.y; }}>
        {items.map((item, index) => {
          const isActive = Boolean(drag && index >= drag.from && index <= movingEnd);
          let translateY = ((positions.get(item.id) ?? index) - index) * ROW_HEIGHT;
          if (drag) {
            if (isActive) {
              translateY = Math.max(-drag.from * ROW_HEIGHT, Math.min((items.length - 1 - movingEnd) * ROW_HEIGHT,
                drag.dy + offset.current - drag.initialScroll));
            }
          }
          const unread = !editable && !item.heading && Boolean(isUnread?.(item));
          const muted = !editable && !item.heading && Boolean(isMuted?.(item));
          const extra = !editable && !item.heading ? (trailing?.(item) ?? null) : null;
          const longPress = !editable && !item.heading && Boolean(onItemLongPress) && hasItemOptions(item);
          const label = [item.name, muted && 'silenciado', unread && 'tiene mensajes sin leer', extra?.label].filter(Boolean).join(', ');
          return (
            <Pressable key={item.id} disabled={editable || item.heading} onPress={() => onItemPress?.(item)}
              onLongPress={longPress ? () => onItemLongPress?.(item) : undefined}
              accessibilityHint={longPress ? 'Mantené presionado para abrir las opciones del canal' : undefined}
              accessibilityActions={longPress ? [{ name: 'longpress', label: 'Opciones del canal' }] : undefined}
              onAccessibilityAction={(event) => {
                if (longPress && event.nativeEvent.actionName === 'longpress') onItemLongPress?.(item);
              }}
              accessibilityLabel={unread || muted || extra ? label : undefined}
              style={[styles.row, item.heading && styles.heading, { transform: [{ translateY }], zIndex: isActive ? 2 : 0 }, isActive && styles.active, !item.heading && item.id === selectedId && styles.selected]}>
              {unread && <View accessible accessibilityLabel="tiene mensajes sin leer" style={styles.unreadMark} />}
              {!item.heading && leading ? <View style={styles.leading}>{leading(item)}</View> : null}
              <Text style={[styles.name, item.heading && styles.headingText, unread && styles.unreadName, !item.heading && item.id === selectedId && styles.selectedName]} numberOfLines={1}>{item.name}</Text>
              {muted && <View style={styles.trailing}><MutedIcon /></View>}
              {item.heading && headingAction ? <View style={styles.headingAction}>{headingAction(item)}</View> : null}
              {extra && <View style={styles.trailing}>{extra.element}</View>}
              {editable && !item.pinned && (
              <View {...responders[index].panHandlers} style={styles.handle} accessible
                accessibilityRole="adjustable" accessibilityLabel={`Reordenar ${item.name}`}
                accessibilityHint="Arrastra para cambiar la posicion"
                accessibilityState={{ disabled }}
                accessibilityValue={{ min: 1, max: items.length, now: index + 1 }}
                accessibilityActions={[{ name: 'increment', label: 'Bajar' }, { name: 'decrement', label: 'Subir' }]}
                onAccessibilityAction={(event) => {
                  if (disabled || active.current) return;
                  const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
                  const to = accessibleDestination?.(items, index, direction) ?? index + direction;
                  if (to < 0 || to >= items.length) return;
                  onChange(reorder(items, index, to));
                  AccessibilityInfo.announceForAccessibility(`Nueva posicion: ${to + 1}`);
                }}>
                <Text style={styles.grip}>☰</Text>
              </View>
              )}
            </Pressable>
          );
        })}
        {items.length === 0 && <Text style={styles.empty}>No hay elementos para reordenar.</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { flex: 1, minHeight: ROW_HEIGHT * 2 },
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: spacing.sm, borderRadius: 8, backgroundColor: colors.panel },
  active: { backgroundColor: colors.panelElevated, borderWidth: 1, borderColor: colors.accent, borderRadius: radius.sm, elevation: 5 },
  selected: { backgroundColor: colors.panelSunken },
  selectedName: { color: colors.textStrong },
  leading: { width: 18, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, color: colors.textSecondary, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // Como en la web: marca a la izquierda y nombre en negrita.
  unreadMark: { position: 'absolute', left: 0, width: 3, height: 18, borderTopRightRadius: 2,
    borderBottomRightRadius: 2, backgroundColor: colors.textStrong },
  unreadName: { color: colors.textStrong, fontWeight: '600' },
  trailing: { marginLeft: spacing.sm, marginRight: spacing.sm },
  heading: { backgroundColor: colors.panel, paddingLeft: 6, paddingRight: 4 },
  headingText: { color: colors.textTertiary, fontSize: 10, lineHeight: 14, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase' },
  headingAction: { paddingHorizontal: 6, paddingVertical: 4 },
  handle: { width: 56, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  grip: { color: colors.accent, fontSize: 22 },
  empty: { color: colors.textMuted, padding: spacing.lg },
});
