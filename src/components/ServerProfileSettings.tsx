import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SERVER_NAME_MAX_LENGTH, serversApi } from '@discordia/core';
import type { Server, ServerSummary, UpdateServerInput } from '@discordia/core';

import { pickServerImage, uploadServerImage } from '../serverImages';
import type { PreparedServerImage, ServerImageField } from '../serverImages';
import {
  SERVER_IMAGE_PERMISSION_MESSAGE,
  SERVER_IMAGE_PROCESS_FAILED_MESSAGE,
  SERVER_IMAGE_RULE_MESSAGES,
  describeServerSettingsError,
} from '../serverSettingsErrors';
import type { ServerSettingsError } from '../serverSettingsErrors';
import { colors, radius, spacing } from '../theme';

/** keep: lo guardado; remove: quitarla (null); new: una recortada (uploadedUrl tras subirla). */
type ImageDraft =
  | { kind: 'keep' }
  | { kind: 'remove' }
  | { kind: 'new'; image: PreparedServerImage; uploadedUrl?: string };

const KEEP: ImageDraft = { kind: 'keep' };

function nameProblem(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'El nombre no puede estar vacío.';
  if (trimmed.length > SERVER_NAME_MAX_LENGTH) {
    return `El nombre puede tener hasta ${SERVER_NAME_MAX_LENGTH} caracteres.`;
  }
  return null;
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

interface ServerProfileSettingsProps {
  server: ServerSummary;
  /** Respuesta del PATCH: el estado vigente para la lista de servidores. */
  onSaved: (server: Server) => void;
  onSavingChange?: (saving: boolean) => void;
}

/**
 * Nombre, ícono y banner del servidor (SCRUM-53), como en la web. Solo se monta con
 * canManage (owner o ADMINISTRATOR); discordia-servers lo vuelve a validar. Guardar
 * sube las imágenes nuevas y manda en el PATCH solo lo que cambió. Si algo falla, el
 * borrador queda como estaba y una imagen ya subida no se vuelve a subir.
 */
export function ServerProfileSettings({
  server,
  onSaved,
  onSavingChange,
}: ServerProfileSettingsProps) {
  // null = sin tocar: muestra el nombre vigente, aunque cambie en vivo.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [images, setImages] = useState<Record<ServerImageField, ImageDraft>>({
    iconUrl: KEEP,
    bannerUrl: KEEP,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isPicking, setIsPicking] = useState(false);
  const [error, setError] = useState<ServerSettingsError | null>(null);
  const [saved, setSaved] = useState(false);

  const name = nameDraft ?? server.name;
  const nameError = nameDraft === null ? null : nameProblem(nameDraft);
  const nameChanged = nameDraft !== null && nameDraft.trim() !== server.name;
  const imageChanged = (field: ServerImageField) => {
    const draft = images[field];
    return draft.kind === 'new' || (draft.kind === 'remove' && Boolean(server[field]));
  };
  const isDirty = nameChanged || imageChanged('iconUrl') || imageChanged('bannerUrl');
  const isBusy = isSaving || isPicking;

  const setImage = (field: ServerImageField, draft: ImageDraft) => {
    setImages((current) => ({ ...current, [field]: draft }));
    setSaved(false);
  };

  async function pick(field: ServerImageField) {
    if (isBusy) return;
    setIsPicking(true);
    try {
      const result = await pickServerImage(field);
      if (result.status === 'cancelled') return;
      if (result.status === 'denied') {
        setError({ message: SERVER_IMAGE_PERMISSION_MESSAGE, retryable: false });
      } else if (result.status === 'invalid' || result.status === 'tooBig') {
        setError({ message: SERVER_IMAGE_RULE_MESSAGES[field], retryable: false });
      } else {
        setError(null);
        setImage(field, { kind: 'new', image: result.image });
      }
    } catch {
      setError({ message: SERVER_IMAGE_PROCESS_FAILED_MESSAGE, retryable: false });
    } finally {
      setIsPicking(false);
    }
  }

  function discard() {
    setImages({ iconUrl: KEEP, bannerUrl: KEEP });
    setNameDraft(null);
    setError(null);
    setSaved(false);
  }

  async function save() {
    if (isBusy || !isDirty || nameError) return;
    setIsSaving(true);
    onSavingChange?.(true);
    setError(null);
    setSaved(false);
    let uploading: ServerImageField | null = null;
    try {
      const input: UpdateServerInput = {};
      if (nameChanged && nameDraft !== null) input.name = nameDraft.trim();
      for (const field of ['iconUrl', 'bannerUrl'] as const) {
        const draft = images[field];
        if (draft.kind === 'remove' && server[field]) input[field] = null;
        if (draft.kind !== 'new') continue;
        uploading = field;
        const url = draft.uploadedUrl ?? (await uploadServerImage(field, draft.image));
        // Si después falla el PATCH, "Reintentar" no la vuelve a subir.
        if (!draft.uploadedUrl) {
          setImages((current) =>
            current[field] === draft
              ? { ...current, [field]: { ...draft, uploadedUrl: url } }
              : current,
          );
        }
        input[field] = url;
      }
      uploading = null;
      const updated = await serversApi.update(server.id, input);
      onSaved(updated);
      setImages({ iconUrl: KEEP, bannerUrl: KEEP });
      setNameDraft(null);
      setSaved(true);
    } catch (caught) {
      setError(describeServerSettingsError(caught, uploading));
    } finally {
      setIsSaving(false);
      onSavingChange?.(false);
    }
  }

  const shown = (field: ServerImageField): string | null => {
    const draft = images[field];
    if (draft.kind === 'remove') return null;
    if (draft.kind === 'new') return draft.image.uri;
    return server[field] ?? null;
  };
  const icon = shown('iconUrl');
  const banner = shown('bannerUrl');
  // Para los labels y las iniciales: el borrador si sirve, si no el nombre guardado.
  const displayName = name.trim() || server.name;

  return (
    <View>
      <Text accessibilityRole="header" style={[styles.sectionTitle, styles.firstSectionTitle]}>
        Información del servidor
      </Text>
      <Text style={styles.sectionHint}>
        El nombre, el ícono y el banner los ven todos los miembros.
      </Text>

      <Text style={styles.label}>Nombre del servidor</Text>
      <TextInput
        accessibilityLabel="Nombre del servidor"
        editable={!isBusy}
        onChangeText={(value) => {
          setNameDraft(value);
          setSaved(false);
        }}
        placeholderTextColor={colors.textTertiary}
        style={[styles.input, nameError ? styles.inputInvalid : null]}
        value={name}
      />
      {nameError ? (
        <Text accessibilityRole="alert" style={styles.settingsError}>
          {nameError}
        </Text>
      ) : (
        <Text style={styles.counter}>
          {name.trim().length}/{SERVER_NAME_MAX_LENGTH} caracteres
        </Text>
      )}

      <Text style={styles.label}>Ícono</Text>
      <View style={styles.iconRow}>
        {icon ? (
          <Image
            accessibilityLabel={`Ícono de ${displayName}`}
            source={{ uri: icon }}
            style={styles.icon}
          />
        ) : (
          <View style={[styles.icon, styles.iconEmpty]}>
            <Text style={styles.iconInitials}>{initialsOf(displayName)}</Text>
          </View>
        )}
        <View style={styles.imageActions}>
          <Pressable
            accessibilityRole="button"
            disabled={isBusy}
            onPress={() => void pick('iconUrl')}
            style={styles.smallButton}
          >
            <Text style={styles.smallButtonText}>Cambiar ícono</Text>
          </Pressable>
          {icon ? (
            <Pressable
              accessibilityRole="button"
              disabled={isBusy}
              onPress={() => setImage('iconUrl', server.iconUrl ? { kind: 'remove' } : KEEP)}
              style={styles.smallButton}
            >
              <Text style={styles.smallButtonText}>Quitar ícono</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <Text style={styles.label}>Banner</Text>
      {banner ? (
        <Image
          accessibilityLabel={`Banner de ${displayName}`}
          resizeMode="cover"
          source={{ uri: banner }}
          style={styles.banner}
        />
      ) : (
        <View style={[styles.banner, styles.bannerEmpty]}>
          <Text style={styles.bannerEmptyText}>Sin banner</Text>
        </View>
      )}
      <View style={[styles.imageActions, styles.bannerActions]}>
        <Pressable
          accessibilityRole="button"
          disabled={isBusy}
          onPress={() => void pick('bannerUrl')}
          style={styles.smallButton}
        >
          <Text style={styles.smallButtonText}>Cambiar banner</Text>
        </Pressable>
        {banner ? (
          <Pressable
            accessibilityRole="button"
            disabled={isBusy}
            onPress={() => setImage('bannerUrl', server.bannerUrl ? { kind: 'remove' } : KEEP)}
            style={styles.smallButton}
          >
            <Text style={styles.smallButtonText}>Quitar banner</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.sectionHint}>JPEG, PNG o WebP, hasta 5 MB.</Text>

      {error ? (
        <View style={styles.errorBox}>
          <Text accessibilityRole="alert" style={styles.settingsError}>
            {error.message}
          </Text>
          {error.retryable ? (
            <Pressable accessibilityRole="button" disabled={isBusy} onPress={() => void save()}>
              <Text style={styles.retry}>{isSaving ? 'Reintentando...' : 'Reintentar'}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {isSaving ? <Text style={styles.sectionHint}>Guardando...</Text> : null}
      {isPicking ? <Text style={styles.sectionHint}>Preparando la imagen...</Text> : null}
      {saved && !isDirty ? (
        <Text accessibilityLiveRegion="polite" style={styles.sectionHint}>
          Cambios guardados.
        </Text>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={isBusy || (!isDirty && !error)}
          onPress={discard}
          style={[styles.secondaryButton, isBusy || (!isDirty && !error) ? styles.disabled : null]}
        >
          <Text style={styles.secondaryButtonText}>Descartar cambios</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isBusy || !isDirty || Boolean(nameError) }}
          disabled={isBusy || !isDirty || Boolean(nameError)}
          onPress={() => void save()}
          style={[
            styles.primaryButton,
            isBusy || !isDirty || nameError ? styles.disabled : null,
          ]}
        >
          <Text style={styles.primaryButtonText}>
            {isSaving ? 'Guardando...' : 'Guardar cambios'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

// Mismos valores que las secciones del modal de Ajustes (ServerScreen) y los errores
// de SecurityScreen.
const styles = StyleSheet.create({
  sectionTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    marginTop: spacing.lg,
  },
  firstSectionTitle: {
    marginTop: 0,
  },
  sectionHint: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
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
  inputInvalid: {
    borderColor: '#f08d91',
  },
  counter: {
    color: colors.textTertiary,
    fontSize: 11,
    marginTop: spacing.xs,
  },
  settingsError: {
    color: '#f08d91',
    fontSize: 12,
    marginTop: spacing.xs,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  // Como el avatar del rail: 1:1 con las esquinas redondeadas.
  icon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    overflow: 'hidden',
  },
  iconEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelElevated,
  },
  iconInitials: {
    color: colors.textStrong,
    fontSize: 16,
    fontWeight: '800',
  },
  banner: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.panelSunken,
  },
  bannerEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
  },
  bannerEmptyText: {
    color: colors.textMuted,
    fontSize: 12,
  },
  imageActions: {
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  bannerActions: {
    marginTop: spacing.sm,
  },
  smallButton: {
    minHeight: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
  },
  smallButtonText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  errorBox: {
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  retry: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '800',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  primaryButton: {
    minWidth: 96,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
  },
  primaryButtonText: {
    color: '#fff',
    fontWeight: '800',
  },
  secondaryButton: {
    minWidth: 96,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
  },
  secondaryButtonText: {
    color: colors.textMuted,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.5,
  },
});
