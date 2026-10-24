import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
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

import { Avatar } from '../components/Avatar';
import { Card } from '../components/Card';
import { Chip } from '../components/Chip';
import { PushPreferencesCard } from '../components/PushPreferencesCard';
import { useNav } from '../navigation';
import { colors, radius, spacing } from '../theme';

function formatJoinDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const month = date.toLocaleDateString('es-AR', { month: 'long' });
  return `${month} ${date.getFullYear()}`;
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

  const displayName = profile?.name ?? user?.name ?? '';
  const email = profile?.email ?? user?.email ?? '';
  const handle = email.includes('@') ? email.slice(0, email.indexOf('@')) : email;
  const joined = profile?.created_at ? formatJoinDate(profile.created_at) : '';
  const currentBio = profile?.bio ?? '';

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing.xxl }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.hero, { paddingTop: insets.top + spacing.md }]}>
          <View style={styles.glowOne} />
          <View style={styles.glowTwo} />

          <Pressable
            accessibilityLabel="Volver"
            onPress={() => go({ name: 'home' })}
            style={[styles.backButton, { top: insets.top + spacing.md }]}
          >
            <Text style={styles.backText}>‹</Text>
          </Pressable>

          <View style={styles.heroBottom}>
            <Avatar
              name={displayName || '?'}
              uri={profile?.avatar_url}
              size={104}
              status="online"
              statusBorderColor={colors.background}
            />
            {!isEditing ? (
              <Pressable
                onPress={() => setIsEditing(true)}
                style={({ pressed }) => [styles.editButton, pressed && styles.pressed]}
              >
                <Text style={styles.editButtonText}>Editar perfil</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={styles.content}>
          {isLoading ? (
            <Text style={styles.empty}>Cargando perfil...</Text>
          ) : isEditing ? (
            <Card>
              <Text style={styles.label}>Nombre</Text>
              <TextInput
                autoCorrect={false}
                onChangeText={setName}
                placeholder="Cómo te van a ver los demás"
                placeholderTextColor={colors.textTertiary}
                style={styles.input}
                value={name}
              />
              <Text style={styles.label}>Descripción</Text>
              <TextInput
                maxLength={190}
                multiline
                onChangeText={setBio}
                placeholder="Contá algo sobre vos"
                placeholderTextColor={colors.textTertiary}
                style={[styles.input, styles.bioInput]}
                value={bio}
              />
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
              <Pressable
                disabled={isSubmitting}
                onPress={handleSave}
                style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
              >
                {isSubmitting ? (
                  <ActivityIndicator color={colors.textStrong} size="small" />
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
            </Card>
          ) : (
            <>
              <View style={styles.identity}>
                <Text style={styles.name}>{displayName}</Text>
                {handle ? <Text style={styles.handle}>@{handle}</Text> : null}
                {currentBio ? <Text style={styles.bio}>{currentBio}</Text> : null}
              </View>

              <View style={styles.chips}>
                <Chip label="En línea" color={colors.statusOnline} backgroundColor={colors.panelSunken} />
                {joined ? <Chip label={`Desde ${joined}`} selected /> : null}
              </View>

              <Card>
                <Text style={styles.sectionLabel}>ACERCA DE MÍ</Text>
                {joined ? <Text style={styles.cardText}>Miembro desde {joined}</Text> : null}
                {email ? <Text style={styles.cardText}>{email}</Text> : null}
              </Card>
            </>
          )}

          <PushPreferencesCard />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    flexGrow: 1,
  },
  hero: {
    height: 224,
    paddingHorizontal: spacing.lg,
    backgroundColor: '#7c3aed',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  glowOne: {
    position: 'absolute',
    top: -90,
    left: 90,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: '#a855f7',
    opacity: 0.6,
  },
  glowTwo: {
    position: 'absolute',
    bottom: -110,
    right: -60,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: '#c026d3',
    opacity: 0.5,
  },
  backButton: {
    position: 'absolute',
    left: spacing.lg,
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },
  backText: {
    color: colors.textStrong,
    fontSize: 24,
    lineHeight: 26,
    marginTop: -2,
  },
  heroBottom: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    marginBottom: -52,
    gap: spacing.md,
  },
  editButton: {
    height: 34,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    marginBottom: spacing.sm,
  },
  editButtonText: {
    color: colors.textStrong,
    fontSize: 12,
    fontWeight: '600',
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: 64,
    gap: spacing.lg,
  },
  identity: {
    gap: spacing.xs,
  },
  name: {
    color: colors.text,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '600',
  },
  handle: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  bio: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginTop: spacing.xs,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  sectionLabel: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.6,
    marginBottom: spacing.sm,
  },
  cardText: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginTop: spacing.xs,
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  input: {
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: colors.text,
    backgroundColor: colors.panelSunken,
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
    marginTop: spacing.lg,
    minHeight: 44,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  primaryButtonText: {
    color: colors.textStrong,
    fontWeight: '600',
  },
  secondaryButton: {
    marginTop: spacing.sm,
    minHeight: 44,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    color: colors.textMuted,
    fontWeight: '500',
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
