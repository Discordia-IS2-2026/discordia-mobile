import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ApiError, profileApi, useAuth } from '@discordia/core';
import type { UserProfile } from '@discordia/core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PushPreferencesCard } from '../components/PushPreferencesCard';
import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';

function formatJoinDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const month = date.toLocaleDateString('es-AR', { month: 'long' });
  return `${month.charAt(0).toUpperCase()}${month.slice(1)} ${date.getFullYear()}`;
}

export function ProfileScreen() {
  const { user, updateUser } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    profileApi
      .getMe()
      .then((data) => {
        if (cancelled) return;
        setProfile(data);
        setName(data.name);
        setBio(data.bio ?? '');
      })
      .catch(() => {
        if (cancelled) return;
        setError('No pudimos cargar tu perfil.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSave() {
    if (!name.trim() || isSubmitting) return;
    setError(null);
    setIsSubmitting(true);

    try {
      const avatar_url = profile?.avatar_url ?? null;
      const updated = await profileApi.updateMe({
        name: name.trim(),
        bio: bio.trim() || null,
        avatar_url,
      });
      setProfile(updated);
      updateUser({ name: updated.name });
      setIsEditing(false);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'No pudimos guardar el perfil.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const initials = name.trim() ? name.trim().slice(0, 1).toUpperCase() : '?';
  const currentAvatar = profile?.avatar_url ?? null;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable onPress={() => go({ name: 'home' })} style={styles.backButton}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Tu perfil</Text>
      </View>

      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing.lg }]}>
        {isLoading ? (
          <Text style={styles.empty}>Cargando perfil...</Text>
        ) : (
          <View style={styles.card}>
            {currentAvatar ? (
              <Image source={{ uri: currentAvatar }} style={styles.avatarImage} />
            ) : (
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{initials}</Text>
              </View>
            )}

            {!isEditing ? (
              <View style={styles.profileBody}>
                <Text style={styles.name}>{profile?.name ?? user?.name}</Text>
                <Text style={styles.email}>{profile?.email ?? user?.email}</Text>
                {profile?.created_at ? (
                  <Text style={styles.joined}>Registrado en {formatJoinDate(profile.created_at)}</Text>
                ) : null}
                {profile?.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
                <Pressable onPress={() => setIsEditing(true)} style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>Editar perfil</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.profileBody}>
                <Text style={styles.label}>Nombre</Text>
                <TextInput
                  autoCorrect={false}
                  onChangeText={setName}
                  placeholder="Cómo te van a ver los demás"
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  value={name}
                />
                <Text style={styles.label}>Descripción</Text>
                <TextInput
                  maxLength={190}
                  multiline
                  onChangeText={setBio}
                  placeholder="Conta algo sobre vos"
                  placeholderTextColor={colors.textMuted}
                  style={[styles.input, styles.bioInput]}
                  value={bio}
                />
                {error && (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {error}
                  </Text>
                )}
                <Pressable
                  disabled={isSubmitting}
                  onPress={handleSave}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Guardar</Text>
                  )}
                </Pressable>
                <Pressable
                  disabled={isSubmitting}
                  onPress={() => {
                    setName(profile?.name ?? user?.name ?? '');
                    setBio(profile?.bio ?? '');
                    setError(null);
                    setIsEditing(false);
                  }}
                  style={styles.secondaryButton}
                >
                  <Text style={styles.secondaryButtonText}>Cancelar</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}
        <PushPreferencesCard />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.panel,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  backButton: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelElevated,
  },
  backText: {
    color: colors.text,
    fontSize: 20,
    lineHeight: 22,
  },
  headerTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 16,
    fontWeight: '800',
  },
  list: {
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 480,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.xl,
    backgroundColor: colors.panel,
  },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.avatar,
  },
  avatarImage: {
    width: 84,
    height: 84,
    borderRadius: radius.lg,
  },
  avatarText: {
    color: colors.background,
    fontSize: 32,
    fontWeight: '800',
  },
  profileBody: {
    width: '100%',
    marginTop: spacing.lg,
  },
  name: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  email: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  joined: {
    color: colors.textMuted,
    fontSize: 12,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  bio: {
    color: colors.text,
    fontSize: 14,
    marginTop: spacing.md,
    textAlign: 'center',
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.text,
    backgroundColor: colors.input,
  },
  bioInput: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  error: {
    color: '#f08d91',
    fontSize: 13,
    marginTop: spacing.sm,
  },
  primaryButton: {
    marginTop: spacing.xl,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  primaryButtonText: {
    color: '#fff',
    fontWeight: '800',
  },
  secondaryButton: {
    marginTop: spacing.sm,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  secondaryButtonText: {
    color: colors.textMuted,
    fontWeight: '700',
  },
  pressed: {
    backgroundColor: colors.accentHover,
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});