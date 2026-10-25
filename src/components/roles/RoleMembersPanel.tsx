import { useMemo } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { useRoleMembers, useUserProfiles } from "@discordia/core";

import { colors, radius, spacing } from "../../theme";

export interface RoleMembersPanelProps {
  serverId: string;
  roleId: string;
  name: string;
  hidden?: boolean;
}

export function RoleMembersPanel({
  serverId,
  roleId,
  name,
  hidden = false,
}: RoleMembersPanelProps) {
  const members = useRoleMembers(serverId, roleId);
  const ids = useMemo(
    () => members.members.map((member) => member.userId),
    [members.members],
  );
  const profiles = useUserProfiles(ids);

  if (hidden) {
    return null;
  }

  return (
    <View accessibilityLabel={`Miembros de ${name}`} style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Miembros de {name}</Text>
        <View style={styles.subtitleRow}>
          <Text style={styles.subtitle}>Asignaciones directas del rol.</Text>
          {members.total !== null && (
            <View style={styles.totalBadge}>
              <Text style={styles.totalBadgeText}>Total: {members.total}</Text>
            </View>
          )}
        </View>
      </View>

      {members.loading && members.total === null && (
        <View accessibilityLiveRegion="polite" style={styles.statusRow}>
          <ActivityIndicator color={colors.accent} size="small" />
          <Text style={styles.statusText}>Cargando miembros...</Text>
        </View>
      )}

      {members.error && (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            {members.error}
          </Text>
          <Pressable
            accessibilityLabel="Reintentar miembros"
            accessibilityRole="button"
            disabled={members.loading}
            onPress={() =>
              void (members.nextCursor ? members.loadMore() : members.reload())
            }
            style={({ pressed }) => [
              styles.retryButton,
              members.loading && styles.disabled,
              pressed && !members.loading && styles.pressed,
            ]}
          >
            <Text style={styles.retryText}>Reintentar miembros</Text>
          </Pressable>
        </View>
      )}

      {!members.loading && !members.error && members.total === 0 && (
        <Text style={styles.emptyText}>
          Este rol no tiene miembros asignados.
        </Text>
      )}

      {members.members.length > 0 && (
        <View style={styles.list}>
          {members.members.map((member) => {
            const profile = profiles[member.userId];
            const label = profile?.name?.trim()
              ? profile.name
              : `Usuario ${member.userId}`;
            return (
              <View key={member.membershipId} style={styles.memberRow}>
                <View style={styles.avatar}>
                  {profile?.avatar_url ? (
                    <Image
                      source={{ uri: profile.avatar_url }}
                      style={styles.avatarImage}
                    />
                  ) : (
                    <Text style={styles.avatarText}>
                      {label.slice(0, 1).toUpperCase()}
                    </Text>
                  )}
                </View>
                <Text style={styles.memberName}>{label}</Text>
              </View>
            );
          })}
        </View>
      )}

      {members.nextCursor && (
        <Pressable
          accessibilityLabel="Cargar más"
          accessibilityRole="button"
          disabled={members.loading}
          onPress={() => void members.loadMore()}
          style={({ pressed }) => [
            styles.loadMoreButton,
            members.loading && styles.disabled,
            pressed && !members.loading && styles.pressed,
          ]}
        >
          <Text style={styles.loadMoreText}>
            {members.loading ? "Cargando..." : "Cargar más"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.md,
  },
  header: {
    gap: 4,
  },
  title: {
    color: colors.textStrong,
    fontSize: 15,
    fontWeight: "800",
  },
  subtitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 12,
  },
  totalBadge: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    backgroundColor: colors.panelElevated,
  },
  totalBadgeText: {
    color: colors.textStrong,
    fontSize: 11,
    fontWeight: "700",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  statusText: {
    color: colors.textMuted,
    fontSize: 13,
  },
  errorBox: {
    borderWidth: 1,
    borderColor: "#58383d",
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    backgroundColor: "#24191d",
  },
  errorText: {
    color: "#f08d91",
    fontSize: 13,
  },
  retryButton: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    backgroundColor: colors.panelElevated,
  },
  retryText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: "700",
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
    paddingVertical: spacing.lg,
  },
  list: {
    gap: spacing.sm,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.panel,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: radius.lg,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: colors.avatar,
  },
  avatarImage: {
    width: 36,
    height: 36,
    borderRadius: radius.lg,
  },
  avatarText: {
    color: colors.background,
    fontSize: 15,
    fontWeight: "800",
  },
  memberName: {
    flex: 1,
    color: colors.textStrong,
    fontSize: 14,
    fontWeight: "700",
  },
  loadMoreButton: {
    minHeight: 40,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.panelElevated,
    paddingHorizontal: spacing.md,
  },
  loadMoreText: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: "700",
  },
  pressed: {
    opacity: 0.85,
  },
  disabled: {
    opacity: 0.4,
  },
});
