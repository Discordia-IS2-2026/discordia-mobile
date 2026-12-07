import { useEffect, useId, useImperativeHandle, useRef } from "react";
import type { ReactNode, Ref } from "react";

// Host adapters for UI tests: real screen/hooks/navigation, with native primitives
// rendered in jsdom. Native layout and gestures still need a device check.
interface NativeProps {
  children?: ReactNode;
  accessible?: boolean;
  accessibilityLabel?: string;
  accessibilityRole?: string;
  onPress?: () => void;
  onPressIn?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  [key: string]: unknown;
}
/** Un View `accessible` con label y sin rol es un elemento con nombre propio (badge, punto). */
export function View({
  children,
  accessible,
  accessibilityLabel,
  accessibilityRole,
  style,
}: NativeProps) {
  const role =
    accessibilityRole ?? (accessible && accessibilityLabel ? "img" : undefined);
  return (
    <div aria-label={accessibilityLabel} role={role}
      data-native-view-style={style ? JSON.stringify(flattenStyle(style)) : undefined}>
      {children}
    </div>
  );
}
export const KeyboardAvoidingView = View;
export const ScrollView = View;
/** Un Text con onPress (un link en el mensaje) se toca como en el dispositivo. */
export function Text({ children, accessibilityRole, accessibilityLabel, onPress, style, numberOfLines, ellipsizeMode, adjustsFontSizeToFit }: NativeProps) {
  return (
    <span
      role={accessibilityRole}
      data-native-style={style ? JSON.stringify(flattenStyle(style)) : undefined}
      data-native-number-of-lines={numberOfLines}
      data-native-ellipsize-mode={ellipsizeMode}
      data-native-adjusts-font-size-to-fit={adjustsFontSizeToFit === undefined ? undefined : String(adjustsFontSizeToFit)}
      aria-label={accessibilityLabel}
      onClick={
        onPress
          ? (event) => {
              // Como en RN: el Text que responde se queda con el toque.
              event.stopPropagation();
              onPress();
            }
          : undefined
      }
    >
      {children}
    </span>
  );
}
/** Un botón; con accessibilityRole="tab", una pestaña (con su aria-selected). */
export function Pressable({
  children,
  accessibilityLabel,
  accessibilityHint,
  style,
  accessibilityRole,
  accessibilityState,
  disabled,
  onPress,
  onPressIn,
  onLongPress,
}: NativeProps & {
  accessibilityState?: {
    selected?: boolean;
    checked?: boolean;
    disabled?: boolean;
    expanded?: boolean;
    busy?: boolean;
  };
  accessibilityHint?: string;
  style?: unknown;
}) {
  const isTab = accessibilityRole === "tab";
  const hintId = useId();
  return (
    <div
      role={isTab ? "tab" : accessibilityRole === "radio" ? "radio" : "button"}
      aria-checked={
        accessibilityRole === "radio"
          ? Boolean(accessibilityState?.checked)
          : undefined
      }
      aria-describedby={accessibilityHint ? hintId : undefined}
      aria-selected={isTab ? Boolean(accessibilityState?.selected) : undefined}
      aria-label={accessibilityLabel}
      data-native-pressable-style={style && typeof style !== 'function' ? JSON.stringify(flattenStyle(style)) : undefined}
      aria-expanded={accessibilityState?.expanded}
      aria-busy={accessibilityState?.busy}
      // Como TalkBack: se anuncia deshabilitado por `disabled` o por accessibilityState
      // (un botón que se ve deshabilitado pero avisa al tocarlo). Solo `disabled` bloquea.
      aria-disabled={disabled || accessibilityState?.disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={() => { if (!disabled) onPressIn?.(); }}
      onClick={(event) => {
        if (!disabled) (onPress as ((event: unknown) => void) | undefined)?.(event);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        if (!disabled) onLongPress?.();
      }}
    >
      {/* Sin texto: duplicaría el mismo texto que muestra la pantalla y rompería getByText. */}
      {accessibilityHint ? (
        <span data-hint={accessibilityHint} hidden id={hintId} />
      ) : null}
      {typeof children === "function"
        ? (children as (state: { pressed: boolean }) => ReactNode)({
            pressed: false,
          })
        : children}
    </div>
  );
}
/** Los props de teclado y autocompletado quedan como atributos para poder verificarlos. */
export function TextInput({
  accessibilityLabel, value, onChangeText, editable, placeholder, maxLength, autoComplete,
  autoFocus, keyboardType, textContentType, secureTextEntry, onSelectionChange, onFocus, onBlur, ref,
}: {
  accessibilityLabel?: string;
  value?: string;
  onChangeText?: (value: string) => void;
  editable?: boolean;
  placeholder?: string;
  maxLength?: number;
  autoComplete?: string;
  autoFocus?: boolean;
  keyboardType?: string;
  textContentType?: string;
  secureTextEntry?: boolean;
  onSelectionChange?: (event: {nativeEvent: {selection: {start: number; end: number}}}) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  ref?: Ref<{focus: () => void; isFocused: () => boolean; setNativeProps: (props: {selection?: {start: number; end: number}}) => void}>;
}) {
  const native = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({
    focus: () => native.current?.focus(),
    isFocused: () => document.activeElement === native.current,
    setNativeProps: ({selection}) => {
      if (selection) native.current?.setSelectionRange(selection.start, selection.end);
    },
  }), []);
  return (
    <textarea
      ref={native}
      aria-label={accessibilityLabel}
      value={value}
      disabled={editable === false}
      placeholder={placeholder}
      maxLength={maxLength}
      autoComplete={autoComplete}
      autoFocus={autoFocus}
      data-keyboard-type={keyboardType}
      data-text-content-type={textContentType}
      data-secure={secureTextEntry ? "true" : undefined}
      onFocus={onFocus}
      onBlur={onBlur}
      onSelect={(event) => onSelectionChange?.({nativeEvent: {selection: {start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd}}})}
      onChange={(event) => onChangeText?.(event.target.value)}
    />
  );
}

export function Switch({
  accessibilityLabel,
  value,
  disabled,
  onValueChange,
}: {
  accessibilityLabel?: string;
  value?: boolean;
  disabled?: boolean;
  onValueChange?: (value: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      aria-label={accessibilityLabel}
      checked={Boolean(value)}
      disabled={disabled}
      onChange={() => onValueChange?.(!value)}
    />
  );
}
export function Modal({
  children,
  visible,
}: NativeProps & { visible: boolean }) {
  return visible ? <div role="dialog">{children}</div> : null;
}
let visibleListKeys: Set<string> | null = null;
const visibilityListeners = new Set<() => void>();
export function setVisibleListKeys(keys: string[] | null) {
  visibleListKeys = keys ? new Set(keys) : null;
  visibilityListeners.forEach((listener) => listener());
}
type ListScrollEvent = {
  nativeEvent: {
    contentOffset: { y: number };
    contentSize: { height: number };
    layoutMeasurement: { height: number };
  };
};
/**
 * Lo que hizo la lista con el scroll: "offset:N", "index:N", "estimated" (el
 * `scrollToEnd` de la FlatList, que estima la última fila) o "end" (el del ScrollView).
 */
export const listScrolls: string[] = [];
/** Native list configuration and layout events, exposed without simulating native pixels. */
export const messageListState = {
  props: {} as Record<string, unknown>,
  data: [] as readonly unknown[],
  contentSizeChanged: undefined as undefined | ((width: number, height: number) => void),
};
let lastListOnScroll: ((event: ListScrollEvent) => void) | undefined;
/** Simula que el usuario scrolleó la última lista montada hasta `y`. */
export function scrollList(y: number) {
  lastListOnScroll?.({
    nativeEvent: {
      contentOffset: { y },
      contentSize: { height: 3000 },
      layoutMeasurement: { height: 600 },
    },
  });
}
export function FlatList<T>({
  data,
  renderItem,
  keyExtractor,
  ListEmptyComponent,
  ListHeaderComponent,
  ListFooterComponent,
  onViewableItemsChanged,
  onContentSizeChange,
  onScroll,
  ref,
  ...positionProps
}: {
  [key: string]: unknown;
  data: readonly T[];
  renderItem: (args: { item: T; index: number }) => ReactNode;
  keyExtractor?: (item: T, index: number) => string;
  ListEmptyComponent?: ReactNode;
  ListHeaderComponent?: ReactNode;
  ListFooterComponent?: ReactNode;
  onContentSizeChange?: (width: number, height: number) => void;
  onScroll?: (event: ListScrollEvent) => void;
  ref?: Ref<unknown>;
  onViewableItemsChanged?: (info: {
    viewableItems: {
      item: T;
      key: string;
      index: number;
      isViewable: boolean;
    }[];
  }) => void;
}) {
  useImperativeHandle(ref, () => ({
    scrollToEnd: () => listScrolls.push("estimated"),
    scrollToIndex: ({ index }: { index: number }) => listScrolls.push(`index:${index}`),
    scrollToOffset: ({ offset }: { offset: number }) => listScrolls.push(`offset:${offset}`),
    getNativeScrollRef: () => ({ scrollToEnd: () => listScrolls.push("end") }),
  }));
  lastListOnScroll = onScroll;
  messageListState.props = positionProps;
  messageListState.data = data;
  messageListState.contentSizeChanged = onContentSizeChange;
  // Cambian las filas (llega, se confirma o se va un mensaje): cambia el contenido.
  const rowKeys = data.map((item, index) => keyExtractor?.(item, index) ?? index).join("|");
  useEffect(() => {
    onContentSizeChange?.(390, data.length * 60);
  }, [rowKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!onViewableItemsChanged) return;
    const update = () =>
      onViewableItemsChanged({
        viewableItems: data
          .map((item, index) => ({
            item,
            index,
            key: keyExtractor?.(item, index) ?? String(index),
            isViewable: true,
          }))
          .filter((item) => !visibleListKeys || visibleListKeys.has(item.key)),
      });
    visibilityListeners.add(update);
    update();
    return () => {
      visibilityListeners.delete(update);
    };
  }, [data, keyExtractor, onViewableItemsChanged]);
  return (
    <div>
      {ListHeaderComponent}
      {data.length
        ? data.map((item, index) => (
            <div key={keyExtractor?.(item, index) ?? index}
              data-native-list-cell={positionProps.inverted ? 'inverted' : 'normal'}>
              {renderItem({ item, index })}
            </div>
          ))
        : ListEmptyComponent}
      {ListFooterComponent}
    </div>
  );
}
/** Con accessibilityLabel es una imagen con nombre (banner, ícono); sin él, decorativa. */
export function Image({
  source,
  accessibilityLabel,
  onError,
  onLoad,
  style,
  resizeMode,
  resizeMethod,
}: {
  source?: { uri?: string };
  accessibilityLabel?: string;
  /** Una foto que no carga (los avatares vuelven a las iniciales). */
  onError?: () => void;
  onLoad?: (event: {nativeEvent: {source: {width: number; height: number}}}) => void;
  style?: { width?: number; height?: number };
  resizeMode?: string;
  resizeMethod?: string;
}) {
  return source?.uri ? (
    <img
      src={source.uri}
      alt={accessibilityLabel ?? ""}
      onError={onError}
      onLoad={(event) => onLoad?.({nativeEvent: {source: {width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight}}})}
      data-native-resize-mode={resizeMode}
      data-native-resize-method={resizeMethod}
      style={{ width: style?.width, height: style?.height }}
    />
  ) : null;
}
export function ActivityIndicator({ accessibilityLabel }: NativeProps) {
  return <div aria-label={accessibilityLabel} role="progressbar" />;
}
export function RefreshControl() {
  return null;
}
export const Platform = {
  OS: "android",
  select: <T,>(options: { android?: T; default?: T }) =>
    options.android ?? options.default,
};
function flattenStyle(style: unknown): Record<string, unknown> | undefined {
  if (!style) return undefined;
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
  return style as Record<string, unknown>;
}
export const StyleSheet = {
  create: <T,>(styles: T) => styles,
  flatten: flattenStyle,
  absoluteFill: {},
};

// Pantalla fija de un teléfono típico (dp): alcanza para los cálculos de layout.
const WINDOW = { width: 390, height: 844, scale: 3, fontScale: 1 };
export function useWindowDimensions() {
  return WINDOW;
}
export const Dimensions = {
  get: (_dimension: "window" | "screen") => WINDOW,
  addEventListener: () => ({ remove: () => undefined }),
};
export const PixelRatio = {
  get: () => WINDOW.scale,
  getFontScale: () => WINDOW.fontScale,
  roundToNearestPixel: (size: number) =>
    Math.round(size * WINDOW.scale) / WINDOW.scale,
};

type AppStateStatus = "active" | "background" | "inactive";
const appStateListeners = new Set<(state: AppStateStatus) => void>();
/** AppState controlable: los tests pasan la app a segundo plano y de vuelta. */
export const AppState = {
  currentState: "active" as AppStateStatus,
  addEventListener: (
    _event: "change",
    listener: (state: AppStateStatus) => void,
  ) => {
    appStateListeners.add(listener);
    return { remove: () => appStateListeners.delete(listener) };
  },
};
export function setAppState(state: AppStateStatus): void {
  AppState.currentState = state;
  appStateListeners.forEach((listener) => listener(state));
}

export const Alert = { alert: () => undefined };
export const Linking = {
  openSettings: async () => undefined,
  openURL: async (_url: string) => undefined,
};
export const Share = { share: async () => ({ action: "dismissedAction" }) };
/** Los oyentes del teclado, para simular que se abre o se cierra (`emitKeyboard`). */
const keyboardListeners = new Map<string, Set<() => void>>();
export const Keyboard = {
  dismiss: () => undefined,
  addListener: (event: string, listener: () => void) => {
    const listeners = keyboardListeners.get(event) ?? new Set<() => void>();
    listeners.add(listener);
    keyboardListeners.set(event, listeners);
    return { remove: () => listeners.delete(listener) };
  },
};
export function emitKeyboard(event: "keyboardDidShow" | "keyboardDidHide") {
  keyboardListeners.get(event)?.forEach((listener) => listener());
}
type BackListener = () => boolean | null | undefined;
const backListeners: BackListener[] = [];
/** Como en RN: el último registrado responde primero; si devuelve true, corta ahí. */
export const BackHandler = {
  addEventListener: (_event: "hardwareBackPress", listener: BackListener) => {
    backListeners.push(listener);
    return {
      remove: () => {
        const index = backListeners.lastIndexOf(listener);
        if (index >= 0) backListeners.splice(index, 1);
      },
    };
  },
};
/** El botón atrás de Android. Devuelve si alguna pantalla lo manejó. */
export function pressHardwareBack(): boolean {
  for (let i = backListeners.length - 1; i >= 0; i -= 1) {
    if (backListeners[i]()) return true;
  }
  return false;
}
export const AccessibilityInfo = {
  announceForAccessibility: () => undefined,
  // Con "reducir movimiento" las pantallas animadas no esperan a las animaciones.
  isReduceMotionEnabled: async () => true,
  addEventListener: () => ({ remove: () => undefined }),
};

// Animated: en jsdom las animaciones no corren; los valores solo tienen que existir.
class AnimatedValue {
  constructor(private value: number) {}
  setValue(value: number) {
    this.value = value;
  }
  interpolate() {
    return this;
  }
}
const noopAnimation = () => ({
  start: (callback?: () => void) => callback?.(),
  stop: () => undefined,
});
export const Animated = {
  View,
  Text,
  Value: AnimatedValue,
  timing: noopAnimation,
  spring: noopAnimation,
  sequence: noopAnimation,
  stagger: noopAnimation,
  loop: noopAnimation,
};
const easing = () => 0;
export const Easing = {
  linear: easing,
  quad: easing,
  cubic: easing,
  sin: easing,
  in: () => easing,
  out: () => easing,
  inOut: () => easing,
  back: () => easing,
};
export const PanResponder = { create: () => ({ panHandlers: {} }) };
