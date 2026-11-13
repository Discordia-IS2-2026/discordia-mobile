import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radius, spacing } from "../theme";

export function ActionSheet({
  children,
  title,
  visible,
  onClose,
  dismissible = true,
}: {
  children: ReactNode;
  title: string;
  visible: boolean;
  onClose: () => void;
  dismissible?: boolean;
}) {
  return (
    <Modal
      animationType="fade"
      transparent
      visible={visible}
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        {dismissible && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cerrar menú"
            style={StyleSheet.absoluteFill}
            onPress={onClose}
          />
        )}
        <View style={styles.sheet} accessibilityViewIsModal>
          <Text style={styles.title}>{title}</Text>
          {children}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
    backgroundColor: "rgba(0,0,0,0.65)",
  },
  sheet: {
    width: "100%",
    maxWidth: 420,
    padding: spacing.lg,
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    gap: spacing.sm,
  },
  title: {
    color: colors.textStrong,
    fontWeight: "800",
    fontSize: 17,
    marginBottom: spacing.sm,
  },
});
