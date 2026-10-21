import type { ReactNode } from "react";

// Host adapters for UI tests: real screen/hooks/navigation, with native primitives
// rendered in jsdom. Native layout and gestures still need a device check.
interface NativeProps {
  children?: ReactNode;
  accessibilityLabel?: string;
  accessibilityRole?: string;
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  [key: string]: unknown;
}
export function View({
  children,
  accessibilityLabel,
  accessibilityRole,
}: NativeProps) {
  return (
    <div aria-label={accessibilityLabel} role={accessibilityRole}>
      {children}
    </div>
  );
}
export const KeyboardAvoidingView = View;
export function Text({ children, accessibilityRole }: NativeProps) {
  return <span role={accessibilityRole}>{children}</span>;
}
export function Pressable({
  children,
  accessibilityLabel,
  disabled,
  onPress,
  onLongPress,
}: NativeProps) {
  return (
    <div
      role="button"
      aria-label={accessibilityLabel}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onClick={() => {
        if (!disabled) onPress?.();
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        if (!disabled) onLongPress?.();
      }}
    >
      {children}
    </div>
  );
}
export function TextInput({
  accessibilityLabel,
  value,
  onChangeText,
  editable,
  placeholder,
  maxLength,
}: {
  accessibilityLabel?: string;
  value?: string;
  onChangeText?: (value: string) => void;
  editable?: boolean;
  placeholder?: string;
  maxLength?: number;
}) {
  return (
    <textarea
      aria-label={accessibilityLabel}
      value={value}
      disabled={editable === false}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(event) => onChangeText?.(event.target.value)}
    />
  );
}
export function Modal({
  children,
  visible,
}: NativeProps & { visible: boolean }) {
  return visible ? <div role="dialog">{children}</div> : null;
}
export function FlatList<T>({
  data,
  renderItem,
  keyExtractor,
  ListEmptyComponent,
  ListFooterComponent,
}: {
  data: T[];
  renderItem: (args: { item: T; index: number }) => ReactNode;
  keyExtractor: (item: T, index: number) => string;
  ListEmptyComponent?: ReactNode;
  ListFooterComponent?: ReactNode;
}) {
  return (
    <div>
      {data.length
        ? data.map((item, index) => (
            <div key={keyExtractor(item, index)}>
              {renderItem({ item, index })}
            </div>
          ))
        : ListEmptyComponent}
      {ListFooterComponent}
    </div>
  );
}
export function Image({ source }: { source: { uri: string } }) {
  return <img src={source.uri} alt="" />;
}
export function ActivityIndicator() {
  return <div role="progressbar" />;
}
export function RefreshControl() {
  return null;
}
export const Platform = { OS: "android" };
export const StyleSheet = {
  create: <T,>(styles: T) => styles,
  absoluteFill: {},
};
