import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  formatCustomStatus,
  getUserErrorMessage,
  profileApi,
  updateCachedUserProfile,
  useAuth,
  useUnread,
  useUserPresence,
} from '@discordia/core';
import type { UserProfile } from '@discordia/core';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { avatarProblem, uploadAvatar } from '../avatarUpload';
import type { PickedAvatar } from '../avatarUpload';
import { ActionSheet } from '../components/ActionSheet';
import { Avatar } from '../components/Avatar';
import { EmojiPicker } from '../components/EmojiPicker';
import { PresenceStatusCard } from '../components/PresenceStatusCard';
import { PushPreferencesCard } from '../components/PushPreferencesCard';
import {
  CalendarIcon,
  CameraIcon,
  CrownIcon,
  LogOutIcon,
  GiftIcon,
  LockIcon,
  ShieldIcon,
  VolumeIcon,
  XIcon,
} from '../components/icons';
import { useDirectMessages } from '../directMessages';
import { toAvatarStatus } from '../presence/avatarStatus';
import { useNav } from '../navigation';
import { useServers } from '../servers';
import { useLogout } from '../useLogout';
import { colors, radius, spacing } from '../theme';
import { usePremium } from '../premium/PremiumProvider';
import { PremiumBadge } from '../premium/PremiumBadge';
import { useOpenPlatformStatus } from '../platformStatus';

function formatJoinDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const month = date.toLocaleDateString('es-AR', { month: 'long' });
  return `${month} de ${date.getFullYear()}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statCard}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export function ProfileScreen() {
  const premium = usePremium();
  const { user, updateUser } = useAuth();
  const { presence } = useUserPresence(user ? [user.id] : []);
  const { go } = useNav();
  const confirmLogout = useLogout();
  const openPlatformStatus = useOpenPlatformStatus();
  const insets = useSafeAreaInsets();
  const { servers } = useServers();
  const { conversations } = useDirectMessages();
  const { totalMentionCount } = useUnread();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [customStatus, setCustomStatus] = useState('');
  const [customStatusEmoji, setCustomStatusEmoji] = useState<string | null>(
    null,
  );
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  // Foto nueva elegida (se sube al guardar, como en la web) o quitar la actual.
  const [avatarPicked, setAvatarPicked] = useState<PickedAvatar | null>(null);
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isAvatarSheetOpen, setIsAvatarSheetOpen] = useState(false);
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
        setCustomStatus(data.custom_status ?? '');
        setCustomStatusEmoji(data.custom_status_emoji ?? null);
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
      let avatar_url = profile?.avatar_url ?? null;
      if (avatarPicked) avatar_url = await uploadAvatar(avatarPicked);
      else if (avatarRemoved) avatar_url = null;
      const custom_status = customStatus.trim() || null;
      const updated = await profileApi.updateMe({
        name: name.trim(),
        bio: bio.trim() || null,
        avatar_url,
        custom_status,
        custom_status_emoji: customStatusEmoji,
      });
      setProfile(updated);
      setAvatarPicked(null);
      setAvatarRemoved(false);
      updateUser({ name: updated.name });
      // Mantiene al dia la cache de perfiles que usan las listas de miembros.
      updateCachedUserProfile(updated.id, {
        name: updated.name,
        avatar_url: updated.avatar_url,
        custom_status: updated.custom_status ?? null,
        custom_status_emoji: updated.custom_status_emoji ?? null,
      });
      setIsEditing(false);
    } catch (caught) {
      setError(getUserErrorMessage(caught, 'No pudimos guardar el perfil.'));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handlePickAvatar() {
    setError(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError('Necesitamos acceso a tus fotos para elegir una imagen.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    const asset = result.assets?.[0];
    if (result.canceled || !asset) return;
    const picked = {
      uri: asset.uri,
      mimeType: asset.mimeType,
      fileSize: asset.fileSize,
    };
    const problem = avatarProblem(picked);
    if (problem) {
      setError(problem);
      return;
    }
    setAvatarPicked(picked);
    setAvatarRemoved(false);
  }

  function resetAvatarEdits() {
    setAvatarPicked(null);
    setAvatarRemoved(false);
  }

  const displayName = profile?.name ?? user?.name ?? '';
  // Lo que se ve: la foto elegida, o la actual salvo que la hayan quitado.
  const shownAvatar =
    avatarPicked?.uri ?? (avatarRemoved ? null : profile?.avatar_url);
  const email = profile?.email ?? user?.email ?? '';
  const handle = email.includes('@')
    ? email.slice(0, email.indexOf('@'))
    : email;
  const joined = profile?.created_at ? formatJoinDate(profile.created_at) : '';
  const currentBio = profile?.bio ?? '';
  const currentCustomStatus = formatCustomStatus(profile);

  return (
    <KeyboardAvoidingView
      // En Android con edge-to-edge adjustResize no redimensiona la ventana;
      // el padding permite subir los campos por encima del teclado.
      behavior="padding"
      style={styles.container}
    >
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.hero}>
          <LinearGradient
            colors={['#7c3aed', '#a855f7', '#c026d3']}
            end={{ x: 1, y: 1 }}
            start={{ x: 0, y: 0 }}
            style={styles.heroGradient}
          />

          <Pressable
            accessibilityLabel="Cerrar"
            onPress={() => go({ name: 'home' })}
            style={[styles.closeButton, { top: insets.top + 12 }]}
          >
            <XIcon color={colors.textStrong} size={18} strokeWidth={1.35} />
          </Pressable>

          {isEditing ? (
            <Pressable
              accessibilityLabel="Cambiar foto de perfil"
              accessibilityRole="button"
              disabled={isSubmitting}
              onPress={() => setIsAvatarSheetOpen(true)}
              style={({ pressed }) => [
                styles.avatar,
                pressed && styles.pressed,
              ]}
            >
              <Avatar
                id={user?.id}
                name={displayName || '?'}
                status={toAvatarStatus(user ? presence[user.id] : undefined)}
                statusBorderColor={colors.background}
                tone="self"
                uri={shownAvatar}
                size={104}
              />
              <View pointerEvents="none" style={styles.avatarOverlay}>
                <CameraIcon size={26} />
              </View>
            </Pressable>
          ) : (
            <Avatar
              id={user?.id}
              name={displayName || '?'}
              status={toAvatarStatus(user ? presence[user.id] : undefined)}
              statusBorderColor={colors.background}
              style={styles.avatar}
              tone="self"
              uri={shownAvatar}
              size={104}
            />
          )}

          {!isEditing ? (
            <Pressable
              onPress={() => setIsEditing(true)}
              style={({ pressed }) => [
                styles.editButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.editButtonText}>Editar perfil</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.content}>
          {isLoading ? (
            <Text style={styles.empty}>Cargando perfil...</Text>
          ) : isEditing ? (
            <View style={styles.form}>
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
              <Text style={styles.label}>Estado personalizado</Text>
              <View style={styles.statusRow}>
                <Pressable
                  accessibilityLabel={
                    customStatusEmoji
                      ? 'Cambiar emoji del estado'
                      : 'Elegir emoji para el estado'
                  }
                  accessibilityRole="button"
                  onPress={() => setIsEmojiPickerOpen(true)}
                  style={({ pressed }) => [
                    styles.statusEmojiButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.statusEmoji}>
                    {customStatusEmoji ?? '😀'}
                  </Text>
                </Pressable>
                <TextInput
                  maxLength={64}
                  onChangeText={setCustomStatus}
                  placeholder="¿Qué estás haciendo?"
                  placeholderTextColor={colors.textTertiary}
                  style={[styles.input, styles.statusInput]}
                  value={customStatus}
                />
                {customStatusEmoji ? (
                  <Pressable
                    accessibilityLabel="Quitar emoji del estado"
                    accessibilityRole="button"
                    onPress={() => setCustomStatusEmoji(null)}
                    style={({ pressed }) => [
                      styles.statusEmojiClear,
                      pressed && styles.pressed,
                    ]}
                  >
                    <XIcon color={colors.textSecondary} size={14} />
                  </Pressable>
                ) : null}
              </View>
              <Text style={styles.hint}>
                Hasta 64 caracteres. Elegí un emoji y contá qué estás haciendo.
              </Text>
              {error ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              ) : null}
              <Pressable
                disabled={isSubmitting}
                onPress={handleSave}
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.pressed,
                ]}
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
                  setCustomStatus(profile?.custom_status ?? '');
                  setCustomStatusEmoji(profile?.custom_status_emoji ?? null);
                  resetAvatarEdits();
                  setError(null);
                  setIsEditing(false);
                }}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryButtonText}>Cancelar</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <View style={styles.identity}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.sm,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.name, { flexShrink: 1 }]}
                  >
                    {displayName}
                  </Text>
                  <PremiumBadge />
                </View>
                {currentCustomStatus ? (
                  <Text style={styles.customStatus}>{currentCustomStatus}</Text>
                ) : null}
                {handle ? <Text style={styles.handle}>@{handle}</Text> : null}
                {currentBio ? (
                  <Text style={styles.bio}>{currentBio}</Text>
                ) : null}
              </View>

              <View style={styles.chips}>
                <View style={[styles.chip, styles.chipGreen]}>
                  <Text style={[styles.chipText, styles.chipTextGreen]}>
                    En línea
                  </Text>
                </View>
                {joined ? (
                  <View style={[styles.chip, styles.chipViolet]}>
                    <Text style={[styles.chipText, styles.chipTextViolet]}>
                      Desde {joined}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.stats}>
                <Stat label="Chats" value={String(conversations.length)} />
                <Stat label="Servidores" value={String(servers.length)} />
                <Stat label="Menciones" value={String(totalMentionCount)} />
              </View>

              <View style={styles.aboutCard}>
                <Text style={styles.sectionLabel}>ACERCA DE MÍ</Text>
                {joined ? (
                  <View style={styles.aboutRow}>
                    <CalendarIcon size={16} />
                    <Text style={styles.aboutText}>Miembro desde {joined}</Text>
                  </View>
                ) : null}
                {email ? (
                  <View style={styles.aboutRow}>
                    <Text style={styles.aboutText}>{email}</Text>
                  </View>
                ) : null}
              </View>
            </>
          )}

          <PresenceStatusCard />
          <PushPreferencesCard />
          <Pressable
            accessibilityHint="Consultar Premium y administrar su renovación"
            onPress={() => go({ name: 'premium' })}
            style={styles.securityRow}
            accessibilityRole="button"
            accessibilityLabel="Discordia Premium"
          >
            <CrownIcon {...ROW_ICON} />
            <View style={styles.securityText}>
              <Text style={styles.securityTitle}>Discordia Premium</Text>
              <Text style={styles.securitySubtitle}>
                {premium?.status === 'error'
                  ? 'Estado sin verificar. Consultá o reintentá.'
                  : 'Suscripción, insignia y renovación'}
              </Text>
            </View>
            <Text style={styles.securityChevron}>›</Text>
          </Pressable>
          <Pressable
            accessibilityHint="Verificación en dos pasos y códigos de recuperación"
            accessibilityRole="button"
            onPress={() => go({ name: 'security' })}
            style={({ pressed }) => [
              styles.securityRow,
              pressed && styles.pressed,
            ]}
          >
            <LockIcon {...ROW_ICON} />
            <View style={styles.securityText}>
              <Text style={styles.securityTitle}>Seguridad</Text>
              <Text style={styles.securitySubtitle}>
                Verificación en dos pasos
              </Text>
            </View>
            <Text style={styles.securityChevron}>›</Text>
          </Pressable>
          <Pressable
            accessibilityHint="Tono de llamada y sonido de mensaje"
            accessibilityRole="button"
            onPress={() => go({ name: 'sounds' })}
            style={({ pressed }) => [
              styles.securityRow,
              pressed && styles.pressed,
            ]}
          >
            <VolumeIcon {...ROW_ICON} />
            <View style={styles.securityText}>
              <Text style={styles.securityTitle}>Sonidos</Text>
              <Text style={styles.securitySubtitle}>
                Tono de llamada y sonido de mensaje
              </Text>
            </View>
            <Text style={styles.securityChevron}>›</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Puntos"
            accessibilityHint="Consultar saldo, comprar puntos e historial de movimientos"
            onPress={() => go({ name: 'points', back: { name: 'profile' } })}
            style={styles.securityRow}
          >
            <GiftIcon {...ROW_ICON} />
            <View style={styles.securityText}>
              <Text style={styles.securityTitle}>Puntos</Text>
              <Text style={styles.securitySubtitle}>Saldo, paquetes e historial</Text>
            </View>
            <Text style={styles.securityChevron}>›</Text>
          </Pressable>

          {/* Ayuda, separada al final como en Ajustes de la cuenta de la web. */}
          <Text accessibilityRole="header" style={[styles.sectionLabel, styles.helpLabel]}>
            AYUDA
          </Text>
          <Pressable
            accessibilityHint="Estado actual e incidentes activos"
            accessibilityRole="button"
            onPress={openPlatformStatus}
            style={({ pressed }) => [
              styles.securityRow,
              pressed && styles.pressed,
            ]}
          >
            <ShieldIcon {...ROW_ICON} />
            <View style={styles.securityText}>
              <Text style={styles.securityTitle}>Estado de la plataforma</Text>
              <Text style={styles.securitySubtitle}>
                Estado actual e incidentes activos
              </Text>
            </View>
            <Text style={styles.securityChevron}>›</Text>
          </Pressable>

          {/* Al final y separado del resto: es la acción peligrosa de la pantalla. */}
          <Pressable
            accessibilityLabel="Cerrar sesión"
            accessibilityRole="button"
            onPress={confirmLogout}
            style={({ pressed }) => [
              styles.securityRow,
              styles.logoutRow,
              pressed && styles.pressed,
            ]}
          >
            {/* Ícono rojo de siempre, en una caja del ancho de los otros: el texto queda alineado. */}
            <View style={styles.rowIconBox}>
              <LogOutIcon color={colors.danger} />
            </View>
            <Text style={[styles.securityTitle, styles.sheetDangerText]}>
              Cerrar sesión
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      <ActionSheet
        title="Foto de perfil"
        visible={isAvatarSheetOpen}
        onClose={() => setIsAvatarSheetOpen(false)}
      >
        <Text style={styles.hint}>JPG, PNG o WebP de hasta 5 MB.</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setIsAvatarSheetOpen(false);
            void handlePickAvatar();
          }}
          style={({ pressed }) => [
            styles.sheetOption,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.sheetOptionText}>Elegir foto</Text>
        </Pressable>
        {shownAvatar ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setAvatarPicked(null);
              setAvatarRemoved(true);
              setIsAvatarSheetOpen(false);
            }}
            style={({ pressed }) => [
              styles.sheetOption,
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.sheetOptionText, styles.sheetDangerText]}>
              Quitar foto
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => setIsAvatarSheetOpen(false)}
          style={({ pressed }) => [
            styles.sheetOption,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.sheetOptionText}>Cancelar</Text>
        </Pressable>
      </ActionSheet>

      <EmojiPicker
        visible={isEmojiPickerOpen}
        recentEmojis={[]}
        onClose={() => setIsEmojiPickerOpen(false)}
        onSelect={(emoji) => {
          setCustomStatusEmoji(emoji);
          setIsEmojiPickerOpen(false);
        }}
      />
    </KeyboardAvoidingView>
  );
}

/** Ícono de las filas de ajustes (Premium, Seguridad, Sonidos, Puntos, Estado): todos iguales. */
const ROW_ICON = { size: 22, color: colors.accentSoft, strokeWidth: 1.35 } as const;

const styles = StyleSheet.create({
  securityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.lg,
    padding: spacing.lg,
    backgroundColor: colors.panelElevated,
  },
  securityText: {
    flex: 1,
    gap: 2,
  },
  securityTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  securitySubtitle: {
    color: colors.textMuted,
    fontSize: 13,
  },
  securityChevron: {
    color: colors.textMuted,
    fontSize: 22,
  },
  // Espacio extra sobre el gap de la pantalla: separa "Cerrar sesión" del resto.
  rowIconBox: {
    width: ROW_ICON.size,
    alignItems: 'center',
  },
  logoutRow: {
    marginTop: spacing.lg,
  },
  helpLabel: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  hero: {
    height: 254,
  },
  heroGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 200,
  },
  closeButton: {
    position: 'absolute',
    right: 20,
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
  },
  avatar: {
    position: 'absolute',
    left: 24,
    top: 150,
  },
  // Mismo radio que el Avatar de 104 px, para que el velo lo cubra entero.
  avatarOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  sheetOption: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  sheetOptionText: {
    color: colors.textStrong,
    fontSize: 14,
    fontWeight: '600',
  },
  sheetDangerText: {
    color: colors.danger,
  },
  editButton: {
    position: 'absolute',
    right: 24,
    // Centrado sobre el borde del banner (el gradiente termina en y=200).
    top: 183,
    height: 34,
    paddingHorizontal: 16,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  editButtonText: {
    color: colors.textStrong,
    fontSize: 12,
    fontWeight: '600',
  },
  content: {
    paddingHorizontal: 24,
    paddingTop: 8,
    gap: 14,
  },
  identity: {
    gap: 4,
  },
  name: {
    color: colors.text,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '600',
  },
  customStatus: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
  hint: {
    color: colors.textTertiary,
    fontSize: 11,
    lineHeight: 15,
  },
  handle: {
    color: colors.textTertiary,
    fontSize: 14,
    lineHeight: 20,
  },
  bio: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusEmojiButton: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelSunken,
  },
  statusEmoji: {
    fontSize: 19,
    lineHeight: 24,
  },
  statusInput: {
    flex: 1,
  },
  statusEmojiClear: {
    width: 28,
    height: 28,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelSunken,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    height: 21,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipGreen: {
    backgroundColor: '#12291c',
  },
  chipViolet: {
    backgroundColor: '#221a3a',
  },
  chipText: {
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '500',
  },
  chipTextGreen: {
    color: '#4ade80',
  },
  chipTextViolet: {
    color: '#a78bfa',
  },
  stats: {
    flexDirection: 'row',
    gap: 10,
  },
  statCard: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 2,
    backgroundColor: colors.panelElevated,
  },
  statValue: {
    color: colors.text,
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '600',
  },
  statLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    lineHeight: 14,
  },
  aboutCard: {
    borderRadius: 16,
    padding: 16,
    gap: 12,
    backgroundColor: colors.panelElevated,
  },
  sectionLabel: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.6,
  },
  aboutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  aboutText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  form: {
    borderRadius: 16,
    padding: 16,
    gap: 6,
    backgroundColor: colors.panelElevated,
  },
  label: {
    color: colors.textTertiary,
    fontSize: 12,
    fontWeight: '600',
    marginTop: spacing.sm,
  },
  input: {
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 13,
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
    marginTop: spacing.md,
    minHeight: 44,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  primaryButtonText: {
    color: colors.textStrong,
    fontWeight: '600',
    fontSize: 13,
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
    fontSize: 13,
  },
  pressed: {
    opacity: 0.85,
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});
