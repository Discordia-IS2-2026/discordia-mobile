import {
  forwardRef,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { TextInputProps } from 'react-native';

import { EyeIcon, EyeOffIcon } from './icons';

type Selection = { start: number; end: number };
type Snapshot = { focused: boolean; selection: Selection };

/** Keep the native input mounted: changing its key loses focus and autofill state. */
export const PasswordInput = forwardRef<
  TextInput,
  Omit<TextInputProps, 'secureTextEntry' | 'multiline'>
>(function PasswordInput(
  { style, editable = true, onSelectionChange, ...props },
  ref,
) {
  const [visible, setVisible] = useState(false);
  const input = useRef<TextInput | null>(null);
  const selection = useRef<Selection | null>(null);
  const pressSnapshot = useRef<Snapshot | null>(null);
  const restore = useRef<Snapshot | null>(null);
  const attach = useCallback(
    (node: TextInput | null) => {
      input.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  const capture = (): Snapshot => {
    const end = (props.value ?? props.defaultValue ?? '').length;
    return {
      focused: restore.current?.focused ?? input.current?.isFocused() ?? false,
      selection: props.selection
        ? {
            start: props.selection.start,
            end: props.selection.end ?? props.selection.start,
          }
        : (selection.current ?? { start: end, end }),
    };
  };

  useLayoutEffect(() => {
    if (!restore.current) return;
    // iOS changes attributedText; Android changes inputType and may reset selection.
    // Apply the saved selection after the secureTextEntry native update.
    const frame = requestAnimationFrame(() => {
      const snapshot = restore.current;
      if (!snapshot) return;
      if (snapshot.focused) input.current?.focus();
      input.current?.setNativeProps({ selection: snapshot.selection });
      restore.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [visible]);

  return (
    <View>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        {...props}
        editable={editable}
        multiline={false}
        onSelectionChange={(event) => {
          if (!restore.current) {
            selection.current = event.nativeEvent.selection;
            onSelectionChange?.(event);
          }
        }}
        ref={attach}
        secureTextEntry={!visible}
        style={[style, styles.input]}
      />
      <Pressable
        accessibilityLabel={
          visible ? 'Ocultar contraseña' : 'Mostrar contraseña'
        }
        accessibilityRole="button"
        disabled={!editable}
        onPressIn={() => {
          pressSnapshot.current = capture();
        }}
        onPress={() => {
          restore.current = pressSnapshot.current ?? capture();
          pressSnapshot.current = null;
          setVisible((current) => !current);
        }}
        style={styles.toggle}
      >
        {visible ? <EyeOffIcon size={20} /> : <EyeIcon size={20} />}
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  input: { paddingRight: 48 },
  toggle: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
