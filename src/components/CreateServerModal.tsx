import { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  findServerTemplate,
  getUserErrorMessage,
  hasTemplateStructure,
  serversApi,
  suggestedServerName,
  useAuth,
  useServerTemplates,
} from '@discordia/core';
import type {
  ServerAudience,
  ServerTemplate,
  ServerTemplateChannel,
  ServerTemplateId,
} from '@discordia/core';

import { useNav } from '../navigation';
import { useServers } from '../servers';
import { colors, radius, spacing } from '../theme';
import { ArrowLeftIcon } from './icons';
import { JoinServerModal } from './JoinServerModal';

/**
 * Crear servidor en pasos, igual que en web:
 * 1. template: "Crear mi plantilla" o una predeterminada (+ "Únete a un servidor");
 * 2. audience: ¿para una comunidad o para tus amigos? (se puede omitir);
 * 3. customize: el nombre, sugerido según el paso anterior, y la vista previa
 *    de los canales que va a crear la plantilla.
 * "join" muestra el modal de unirse con su flecha para volver a las plantillas.
 * Las plantillas vienen de GET /servers/templates (useServerTemplates, con
 * respaldo local si el pedido falla). El ícono se configura después.
 */
type Step = 'template' | 'audience' | 'customize' | 'join';

const SERVER_NAME_MAX_LENGTH = 100;

function OptionCard({
  emoji,
  title,
  onPress,
}: {
  emoji: string;
  title: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={title}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
    >
      <View style={styles.optionEmoji}>
        <Text style={styles.optionEmojiText}>{emoji}</Text>
      </View>
      <Text style={styles.optionTitle}>{title}</Text>
      <Text style={styles.optionChevron}>›</Text>
    </Pressable>
  );
}

const channelLabel = (channel: ServerTemplateChannel) =>
  channel.type === 'VOICE' ? `🔊 ${channel.name}` : `# ${channel.name}`;

/** Lo que crea la plantilla, por categoría. Solo si vino del backend. */
function TemplateStructure({ template }: { template: ServerTemplate }) {
  const groups = [
    ...(template.uncategorized.length
      ? [{ name: 'Sin categoría', channels: template.uncategorized }]
      : []),
    ...template.categories,
  ];
  return (
    <View accessibilityLabel="Canales que se van a crear" style={styles.structure}>
      {groups.map((group) => (
        <View key={group.name} style={styles.structureGroup}>
          <Text style={styles.structureCategory}>{group.name.toUpperCase()}</Text>
          <Text style={styles.structureChannels}>
            {group.channels.map(channelLabel).join('  ·  ')}
          </Text>
        </View>
      ))}
    </View>
  );
}

function BackButton({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityLabel="Atrás"
      accessibilityRole="button"
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
    >
      <ArrowLeftIcon color={colors.textMuted} size={16} />
      <Text style={styles.backButtonText}>Atrás</Text>
    </Pressable>
  );
}

export function CreateServerModal({ onClose }: { onClose: () => void }) {
  const { go } = useNav();
  const { reload } = useServers();
  const { user } = useAuth();
  const { templates } = useServerTemplates();
  const [step, setStep] = useState<Step>('template');
  const [template, setTemplate] = useState<ServerTemplateId>('custom');
  const [name, setName] = useState('');
  const [suggestedName, setSuggestedName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const customTemplate = findServerTemplate(templates, 'custom');
  const presetTemplates = templates.filter((option) => option.id !== 'custom');
  const chosen = findServerTemplate(templates, template);

  const chooseTemplate = (id: ServerTemplateId) => {
    setTemplate(id);
    setStep('audience');
  };

  const chooseAudience = (audience: ServerAudience | null) => {
    const suggestion = suggestedServerName(user?.name, audience);
    setSuggestedName(suggestion);
    setName(suggestion);
    setError(null);
    setStep('customize');
  };

  const back = () => {
    setError(null);
    setStep(step === 'customize' ? 'audience' : 'template');
  };

  // Cerrar (X, "Cancelar") solo pregunta si el usuario escribió un nombre propio.
  const requestClose = () => {
    if (isSubmitting) return;
    const edited = step === 'customize' && name.trim() !== '' && name !== suggestedName;
    if (!edited) {
      onClose();
      return;
    }
    Alert.alert('¿Descartar el servidor?', 'Todavía no lo creaste.', [
      { text: 'Seguir editando', style: 'cancel' },
      { text: 'Descartar', style: 'destructive', onPress: onClose },
    ]);
  };

  // El botón "atrás" de Android retrocede un paso; en el primero, cierra.
  const handleHardwareBack = () => {
    if (isSubmitting) return;
    if (step === 'template') onClose();
    else back();
  };

  async function handleCreate() {
    const trimmedName = name.trim();
    if (!trimmedName || isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const server = await serversApi.create({ name: trimmedName, template });
      await reload();
      onClose();
      go({ name: 'server', server, key: Date.now(), openDefaultChannel: true });
    } catch (caught) {
      setError(getUserErrorMessage(caught, 'No pudimos crear el servidor.'));
      setIsSubmitting(false);
    }
  }

  if (step === 'join') {
    return <JoinServerModal onBack={() => setStep('template')} onClose={onClose} />;
  }

  return (
    <Modal animationType="fade" onRequestClose={handleHardwareBack} transparent visible>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {step === 'template' ? (
              <>
                <Text style={styles.title}>Crea tu servidor</Text>
                <Text style={styles.hint}>
                  Tu servidor es donde te reúnes con tus amigos. Crea el tuyo y empieza a hablar.
                </Text>
                <OptionCard
                  emoji={customTemplate.emoji}
                  onPress={() => chooseTemplate('custom')}
                  title={customTemplate.title}
                />
                <Text style={styles.sectionLabel}>COMIENZA CON UNA PLANTILLA</Text>
                {presetTemplates.map((option) => (
                  <OptionCard
                    emoji={option.emoji}
                    key={option.id}
                    onPress={() => chooseTemplate(option.id)}
                    title={option.title}
                  />
                ))}
                <View style={styles.joinFooter}>
                  <Text style={styles.joinTitle}>¿Ya tienes una invitación?</Text>
                  <Pressable
                    accessibilityLabel="Únete a un servidor"
                    accessibilityRole="button"
                    onPress={() => setStep('join')}
                    style={({ pressed }) => [styles.joinButton, pressed && styles.pressed]}
                  >
                    <Text style={styles.joinButtonText}>Únete a un servidor</Text>
                  </Pressable>
                </View>
              </>
            ) : null}

            {step === 'audience' ? (
              <>
                <BackButton onPress={back} />
                <Text style={styles.title}>Cuéntanos más acerca de tu servidor</Text>
                <Text style={styles.hint}>
                  Para ayudarte con la configuración, ¿tu nuevo servidor es solo para unos cuantos
                  amigos o para una comunidad más grande?
                </Text>
                <OptionCard
                  emoji="🌐"
                  onPress={() => chooseAudience('community')}
                  title="Para un club o comunidad"
                />
                <OptionCard
                  emoji="🫂"
                  onPress={() => chooseAudience('friends')}
                  title="Para mí y mis amigos"
                />
                <Pressable
                  accessibilityLabel="Omitir esta pregunta"
                  accessibilityRole="button"
                  onPress={() => chooseAudience(null)}
                  style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
                >
                  <Text style={styles.skipText}>
                    ¿No estás seguro? Puedes <Text style={styles.link}>omitir esta pregunta</Text>{' '}
                    por ahora.
                  </Text>
                </Pressable>
              </>
            ) : null}

            {step === 'customize' ? (
              <>
                <BackButton disabled={isSubmitting} onPress={back} />
                <Text style={styles.title}>Personaliza tu servidor</Text>
                <Text style={styles.hint}>
                  Dale una personalidad propia a tu nuevo servidor con un nombre. Siempre puedes
                  cambiarlo más tarde, y agregarle un ícono desde los ajustes del servidor.
                </Text>
                <View style={styles.chosen}>
                  <View style={styles.optionEmoji}>
                    <Text style={styles.optionEmojiText}>{chosen.emoji}</Text>
                  </View>
                  <View style={styles.chosenInfo}>
                    <Text style={styles.chosenTitle}>{chosen.title}</Text>
                    <Text style={styles.chosenDescription}>{chosen.description}</Text>
                  </View>
                </View>
                {hasTemplateStructure(chosen) ? <TemplateStructure template={chosen} /> : null}
                <Text style={styles.label}>Nombre del servidor</Text>
                <TextInput
                  accessibilityLabel="Nombre del servidor"
                  editable={!isSubmitting}
                  maxLength={SERVER_NAME_MAX_LENGTH}
                  onChangeText={setName}
                  onSubmitEditing={handleCreate}
                  placeholder="Mi servidor increíble"
                  placeholderTextColor={colors.textTertiary}
                  style={styles.input}
                  value={name}
                />
                {error ? (
                  <Text accessibilityRole="alert" style={styles.error}>
                    {error}
                  </Text>
                ) : null}
                <Pressable
                  accessibilityLabel="Crear"
                  accessibilityRole="button"
                  disabled={isSubmitting || !name.trim()}
                  onPress={handleCreate}
                  style={({ pressed }) => [
                    styles.primaryButton,
                    (isSubmitting || !name.trim()) && styles.disabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.primaryButtonText}>
                    {isSubmitting ? 'Creando...' : 'Crear'}
                  </Text>
                </Pressable>
              </>
            ) : null}
          </ScrollView>

          <Pressable
            accessibilityLabel="Cerrar"
            accessibilityRole="button"
            hitSlop={8}
            onPress={requestClose}
            style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
          >
            <Text style={styles.closeButtonText}>✕</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.panel,
  },
  content: {
    padding: spacing.xl,
    gap: spacing.sm,
  },
  closeButton: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.md,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonText: {
    color: colors.textMuted,
    fontSize: 18,
  },
  title: {
    color: colors.textStrong,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  hint: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  sectionLabel: {
    color: colors.textTertiary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: spacing.md,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.panelElevated,
  },
  optionPressed: {
    backgroundColor: colors.panelSunken,
  },
  optionEmoji: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelSunken,
  },
  optionEmojiText: {
    fontSize: 20,
  },
  optionTitle: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  optionChevron: {
    color: colors.textTertiary,
    fontSize: 22,
  },
  joinFooter: {
    alignItems: 'stretch',
    gap: spacing.sm,
    marginTop: spacing.lg,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  joinTitle: {
    color: colors.textStrong,
    fontSize: 16,
    fontWeight: '800',
    textAlign: 'center',
  },
  joinButton: {
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelElevated,
  },
  joinButtonText: {
    color: colors.text,
    fontWeight: '700',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  backButtonText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  skip: {
    marginTop: spacing.sm,
  },
  skipText: {
    color: colors.textMuted,
    fontSize: 12,
    textAlign: 'center',
  },
  link: {
    color: colors.accentHover,
    fontWeight: '700',
  },
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.panelSunken,
  },
  chosenInfo: {
    flex: 1,
    gap: 2,
  },
  chosenTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  chosenDescription: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  structure: {
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.panelSunken,
  },
  structureGroup: {
    gap: 2,
  },
  structureCategory: {
    color: colors.textTertiary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  structureChannels: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  label: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    marginTop: spacing.md,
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
  error: {
    color: '#f08d91',
    fontSize: 12,
  },
  primaryButton: {
    minHeight: 44,
    marginTop: spacing.md,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  primaryButtonText: {
    color: colors.textStrong,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.8,
  },
});
