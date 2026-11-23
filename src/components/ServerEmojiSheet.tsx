import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import {
  ApiError,
  MediaUploadRejectedError,
  emojiCapacityProblem,
  emojiErrorMessage,
  emojiNameProblem,
  forgetDeletedEmoji,
  formatCustomEmojiToken,
  rememberCreatedEmoji,
  serversApi,
  useServerEmojiLists,
} from '@discordia/core';
import type { ServerEmoji, ServerSummary } from '@discordia/core';

import { pickedEmojiName, pickedEmojiProblem, uploadPickedEmoji } from '../emojiUpload';
import type { PickedEmoji } from '../emojiUpload';
import { colors, radius, spacing } from '../theme';

interface ServerEmojiSheetProps {
  visible: boolean;
  server: ServerSummary;
  /** Servidores del usuario: sus emojis se ven con candado sin Premium. */
  servers: readonly ServerSummary[];
  isPremium: boolean;
  /** Inserta el token `<:nombre:id>` en el composer. */
  onSelect: (token: string) => void;
  /** Un emoji bloqueado lleva a Premium. */
  onLocked: () => void;
  onClose: () => void;
}

const errorText = (caught: unknown): string =>
  caught instanceof ApiError || caught instanceof MediaUploadRejectedError
    ? emojiErrorMessage(caught)
    : caught instanceof Error
      ? caught.message
      : emojiErrorMessage(caught);

/** Sin Premium: todos los del servidor actual; los de otros servidores, no (igual que la web). */
const isLocked = (emoji: ServerEmoji, serverId: string, isPremium: boolean) =>
  !isPremium && emoji.serverId !== serverId;

/**
 * Hoja de emojis del servidor, desde el "+" del composer (al lado de GIF).
 * Todos insertan los del servidor; con `canManage` aparecen Cargar y Eliminar
 * (CA1–CA4). Los de otros servidores se ven con candado sin Premium.
 */
export function ServerEmojiSheet({
  visible,
  server,
  servers,
  isPremium,
  onSelect,
  onLocked,
  onClose,
}: ServerEmojiSheetProps) {
  const serverIds = useMemo(
    () => [server.id, ...servers.map((item) => item.id).filter((id) => id !== server.id)],
    [server.id, servers],
  );
  const lists = useServerEmojiLists(serverIds);
  const current = lists.find((list) => list.serverId === server.id);
  const others = lists.filter((list) => list.serverId !== server.id && list.emojis.length > 0);
  const names = new Map(servers.map((item) => [item.id, item.name]));
  const own = current?.emojis ?? [];
  const canManage = current?.canManage === true;
  const full = current ? own.length >= current.capacity : false;

  const [mode, setMode] = useState<'use' | 'upload' | 'manage'>('use');
  const [picked, setPicked] = useState<PickedEmoji | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<ServerEmoji | null>(null);

  const reset = () => {
    setPicked(null);
    setName('');
    setError(null);
  };

  const pick = (emoji: ServerEmoji) => {
    if (mode === 'manage') {
      setRemoving(emoji);
      return;
    }
    if (isLocked(emoji, server.id, isPremium)) {
      onClose();
      onLocked();
      return;
    }
    onSelect(formatCustomEmojiToken(emoji));
  };

  const chooseImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError('Necesitamos acceso a tus fotos para elegir una imagen.');
      return;
    }
    // Sin recorte: recortar convierte el GIF en una imagen fija.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 1,
    });
    const asset = result.assets?.[0];
    if (result.canceled || !asset) return;
    const next: PickedEmoji = {
      uri: asset.uri,
      mimeType: asset.mimeType,
      fileSize: asset.fileSize,
      fileName: asset.fileName,
    };
    const problem = pickedEmojiProblem(next);
    if (problem) {
      reset();
      setError(problem);
      return;
    }
    setPicked(next);
    setName(pickedEmojiName(next));
    setError(null);
  };

  const upload = async () => {
    if (!picked || !current) return;
    const problem =
      emojiNameProblem(name, own) ?? emojiCapacityProblem(own.length, current.capacity);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const emoji = await uploadPickedEmoji(server.id, name, picked, current);
      rememberCreatedEmoji(emoji);
      reset();
      setMode('use');
      setNotice(`:${emoji.name}: ya está disponible para los miembros.`);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    setError(null);
    try {
      await serversApi.deleteEmoji(server.id, removing.id);
      forgetDeletedEmoji(server.id, removing.id);
      setNotice(`:${removing.name}: eliminado. Los mensajes viejos lo siguen mostrando.`);
      setRemoving(null);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  };

  const grid = (emojis: readonly ServerEmoji[], label: string) => (
    <View accessibilityLabel={label} style={styles.grid}>
      {emojis.map((emoji) => {
        const managing = mode === 'manage' && emoji.serverId === server.id;
        const locked = !managing && isLocked(emoji, server.id, isPremium);
        return (
          <Pressable
            accessibilityLabel={
              managing
                ? `Eliminar :${emoji.name}:`
                : `:${emoji.name}:${emoji.animated ? ' (animado)' : ''}${locked ? ', requiere Premium' : ''}`
            }
            accessibilityRole="button"
            key={emoji.id}
            onPress={() => pick(emoji)}
            style={({ pressed }) => [styles.cell, pressed && styles.cellPressed]}
          >
            <Image source={{ uri: emoji.url }} style={[styles.emoji, locked && styles.locked]} />
            <Text numberOfLines={1} style={styles.cellName}>
              {emoji.name}
            </Text>
            {locked && <Text style={styles.badge}>🔒</Text>}
            {managing && <Text style={styles.badge}>✕</Text>}
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
      <View style={styles.backdrop}>
        <Pressable accessibilityLabel="Cerrar emojis del servidor" onPress={onClose} style={StyleSheet.absoluteFill} />
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>Emojis del servidor</Text>
            {current && (
              <Text style={styles.count}>
                {own.length} de {current.capacity}
              </Text>
            )}
            {canManage && (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: full && mode !== 'upload', selected: mode === 'upload' }}
                  disabled={full && mode !== 'upload'}
                  onPress={() => {
                    setMode(mode === 'upload' ? 'use' : 'upload');
                    setRemoving(null);
                    setNotice(null);
                    setError(null);
                  }}
                  style={[styles.headerButton, mode === 'upload' && styles.headerButtonActive, full && mode !== 'upload' && styles.disabled]}
                >
                  <Text style={styles.headerButtonText}>Cargar</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: own.length === 0, selected: mode === 'manage' }}
                  disabled={own.length === 0}
                  onPress={() => {
                    setMode(mode === 'manage' ? 'use' : 'manage');
                    reset();
                    setRemoving(null);
                    setNotice(null);
                  }}
                  style={[styles.headerButton, mode === 'manage' && styles.headerButtonDanger, own.length === 0 && styles.disabled]}
                >
                  <Text style={styles.headerButtonText}>Eliminar</Text>
                </Pressable>
              </>
            )}
          </View>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {notice && <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text>}
            {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}

            {mode === 'upload' && (
              <View accessibilityLabel="Cargar emoji" style={styles.form}>
                <View style={styles.formRow}>
                  <Pressable
                    accessibilityLabel="Elegir imagen del emoji"
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => void chooseImage()}
                    style={styles.pickButton}
                  >
                    {picked ? (
                      <Image source={{ uri: picked.uri }} style={styles.preview} />
                    ) : (
                      <Text style={styles.pickPlus}>＋</Text>
                    )}
                  </Pressable>
                  <TextInput
                    accessibilityLabel="Nombre del emoji"
                    autoCapitalize="none"
                    autoCorrect={false}
                    editable={!busy && picked !== null}
                    onChangeText={(value) => {
                      setName(value);
                      setError(null);
                    }}
                    placeholder={picked ? 'nombre_del_emoji' : 'Elegí una imagen'}
                    placeholderTextColor={colors.textTertiary}
                    style={styles.input}
                    value={name}
                  />
                </View>
                <Text style={styles.help}>PNG, WebP o GIF de hasta 5 MB. Nombre de 2 a 32 letras, números o _.</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !picked || busy }}
                  disabled={!picked || busy}
                  onPress={() => void upload()}
                  style={[styles.primary, (!picked || busy) && styles.disabled]}
                >
                  {busy ? <ActivityIndicator color={colors.textStrong} size="small" /> : <Text style={styles.primaryText}>Cargar emoji</Text>}
                </Pressable>
              </View>
            )}

            {removing && (
              <View accessibilityLabel="Eliminar emoji" style={styles.confirm}>
                <Text style={styles.confirmText}>
                  ¿Eliminar :{removing.name}:? No se va a poder usar en mensajes ni reacciones nuevos;
                  los que ya lo tienen lo siguen mostrando.
                </Text>
                <View style={styles.confirmActions}>
                  <Pressable accessibilityRole="button" disabled={busy} onPress={() => setRemoving(null)} style={styles.secondary}>
                    <Text style={styles.secondaryText}>Cancelar</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" disabled={busy} onPress={() => void remove()} style={[styles.danger, busy && styles.disabled]}>
                    <Text style={styles.primaryText}>{busy ? 'Eliminando...' : 'Eliminar emoji'}</Text>
                  </Pressable>
                </View>
              </View>
            )}

            <Text style={styles.heading}>{mode === 'manage' ? 'Elegí el emoji a eliminar' : server.name}</Text>
            {!current ? (
              <ActivityIndicator color={colors.textMuted} />
            ) : own.length === 0 ? (
              <Text style={styles.empty}>
                {canManage ? 'Todavía no hay emojis. Tocá "Cargar" para crear el primero.' : 'Este servidor todavía no tiene emojis.'}
              </Text>
            ) : (
              grid(own, 'Emojis de este servidor')
            )}

            {mode !== 'manage' &&
              others.map((list) => (
                <View key={list.serverId}>
                  <Text style={styles.heading}>
                    {names.get(list.serverId) ?? 'Otro servidor'}
                    {isPremium ? '' : '  · 💎 Premium'}
                  </Text>
                  {grid(list.emojis, `Emojis de ${names.get(list.serverId) ?? 'otro servidor'}`)}
                </View>
              ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  card: {
    maxHeight: '85%',
    minHeight: '55%',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.borderStrong,
    padding: spacing.lg,
    backgroundColor: colors.panel,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  title: { flex: 1, color: colors.textStrong, fontSize: 16, fontWeight: '800' },
  count: { color: colors.textMuted, fontSize: 12 },
  headerButton: { borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, backgroundColor: colors.panelElevated },
  headerButtonActive: { backgroundColor: colors.accent },
  headerButtonDanger: { backgroundColor: '#c2414b' },
  headerButtonText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  body: { gap: spacing.sm, paddingBottom: spacing.lg },
  notice: { color: colors.text, fontSize: 13, padding: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.panelElevated },
  error: { color: '#f08d91', fontSize: 12 },
  form: { gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md },
  formRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  pickButton: { width: 52, height: 52, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  pickPlus: { color: colors.textMuted, fontSize: 22 },
  preview: { width: 40, height: 40, resizeMode: 'contain' },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, color: colors.text, backgroundColor: colors.input },
  help: { color: colors.textMuted, fontSize: 11 },
  primary: { minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: colors.accent },
  primaryText: { color: colors.textStrong, fontWeight: '700' },
  secondary: { minHeight: 36, justifyContent: 'center', borderRadius: radius.md, paddingHorizontal: spacing.md, backgroundColor: colors.panelElevated },
  secondaryText: { color: colors.text, fontWeight: '700' },
  danger: { minHeight: 36, justifyContent: 'center', borderRadius: radius.md, paddingHorizontal: spacing.md, backgroundColor: '#c2414b' },
  disabled: { opacity: 0.5 },
  confirm: { gap: spacing.sm, borderWidth: 1, borderColor: '#58383d', borderRadius: radius.md, padding: spacing.md, backgroundColor: '#24191d' },
  confirmText: { color: colors.text, fontSize: 13 },
  confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  heading: { color: colors.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase', marginTop: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cell: { width: 76, minHeight: 80, gap: 4, borderRadius: radius.md, paddingVertical: spacing.sm, alignItems: 'center', justifyContent: 'center' },
  cellName: { maxWidth: 70, color: colors.textMuted, fontSize: 11 },
  cellPressed: { backgroundColor: colors.panelElevated },
  emoji: { width: 48, height: 48, resizeMode: 'contain' },
  locked: { opacity: 0.45 },
  badge: { position: 'absolute', top: 4, right: 6, fontSize: 13 },
  empty: { color: colors.textMuted, fontSize: 13, textAlign: 'center', marginVertical: spacing.md },
});
