import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import type { Gif, ServerSummary } from '@discordia/core';

import { colors, radius, spacing } from '../theme';
import { EmojiPicker } from './EmojiPicker';
import { GifPickerSheet } from './GifPickerSheet';
import { ServerEmojiSheet } from './ServerEmojiSheet';

export type ComposerPickerTab = 'emoji' | 'custom' | 'gif';

/** Lo que necesita la pestaña Personalizados (solo en canales de un servidor). */
export interface ComposerCustomEmojis {
  server: ServerSummary;
  servers: readonly ServerSummary[];
  isPremium: boolean;
  /** Tocar un emoji con candado lleva a Premium. */
  onLocked: () => void;
}

interface ComposerPickerSheetProps {
  tab: ComposerPickerTab;
  onTabChange: (tab: ComposerPickerTab) => void;
  recentEmojis: string[];
  /** Inserta un emoji (unicode o `<:nombre:id>`) en el mensaje. */
  onInsertEmoji: (emoji: string) => void;
  /** Sin esto no hay pestaña Personalizados (p. ej. en mensajes directos). */
  custom?: ComposerCustomEmojis;
  /** Envía el GIF en el acto. Sin esto no hay pestaña GIFs. */
  onSendGif?: (gif: Gif) => void;
  onClose: () => void;
}

const TAB_LABELS: Record<ComposerPickerTab, string> = {
  emoji: 'Emojis',
  custom: 'Personalizados',
  gif: 'GIFs',
};

// Mismo ancho que las demás hojas (ActionSheet, selector de emojis): margen xl, máximo 420.
const MAX_CARD_WIDTH = 420;

/** La última pestaña usada se recuerda durante la sesión, como en web. */
let lastTab: ComposerPickerTab = 'emoji';
export const rememberedComposerPickerTab = (available: readonly ComposerPickerTab[]) =>
  available.includes(lastTab) ? lastTab : 'emoji';

/**
 * Hoja del botón de emoji del composer, con tres pestañas como en web:
 * Emojis (estándar), Personalizados (de tus servidores; cargar y eliminar con
 * permiso) y GIFs. Cada pestaña es la hoja que ya existía en modo `embedded`.
 */
export function ComposerPickerSheet({
  tab,
  onTabChange,
  recentEmojis,
  onInsertEmoji,
  custom,
  onSendGif,
  onClose,
}: ComposerPickerSheetProps) {
  const { width, height } = useWindowDimensions();
  const cardWidth = Math.min(width - spacing.xl * 2, MAX_CARD_WIDTH);
  const tabs: ComposerPickerTab[] = [
    'emoji',
    ...(custom ? (['custom'] as const) : []),
    ...(onSendGif ? (['gif'] as const) : []),
  ];
  const active = tabs.includes(tab) ? tab : 'emoji';

  const select = (next: ComposerPickerTab) => {
    lastTab = next;
    onTabChange(next);
  };

  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityLabel="Cerrar emojis y GIFs"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          pointerEvents="box-none"
          style={styles.avoider}
        >
          <View style={[styles.card, { height: height * 0.72, width: cardWidth }]}>
            <View style={styles.header}>
              <View accessibilityLabel="Tipo de contenido" style={styles.tabs}>
                {tabs.map((key) => {
                  const selected = key === active;
                  return (
                    <Pressable
                      accessibilityLabel={TAB_LABELS[key]}
                      accessibilityRole="tab"
                      accessibilityState={{ selected }}
                      key={key}
                      onPress={() => select(key)}
                      style={[styles.tab, selected && styles.tabSelected]}
                    >
                      {key === 'gif' ? (
                        <Text style={[styles.gifGlyph, selected && styles.tabTextSelected]}>
                          GIF
                        </Text>
                      ) : (
                        <Text style={styles.tabIcon}>{key === 'emoji' ? '😊' : '✨'}</Text>
                      )}
                      <Text style={[styles.tabText, selected && styles.tabTextSelected]}>
                        {TAB_LABELS[key]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                accessibilityLabel="Cerrar"
                accessibilityRole="button"
                hitSlop={8}
                onPress={onClose}
                style={styles.closeButton}
              >
                <Text style={styles.closeText}>✕</Text>
              </Pressable>
            </View>

            <View style={styles.panel}>
              {active === 'emoji' && (
                <EmojiPicker
                  embedded
                  onClose={onClose}
                  onSelect={onInsertEmoji}
                  recentEmojis={recentEmojis}
                  visible
                />
              )}
              {active === 'custom' && custom && (
                <ServerEmojiSheet
                  embedded
                  isPremium={custom.isPremium}
                  onClose={onClose}
                  onLocked={custom.onLocked}
                  onSelect={onInsertEmoji}
                  server={custom.server}
                  servers={custom.servers}
                  visible
                />
              )}
              {active === 'gif' && onSendGif && (
                <GifPickerSheet embedded onClose={onClose} onSelect={onSendGif} visible />
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  avoider: {
    width: '100%',
    alignItems: 'center',
  },
  card: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.borderStrong,
    padding: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.panel,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabs: {
    flex: 1,
    flexDirection: 'row',
    gap: spacing.xs,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    marginBottom: -1,
  },
  tabSelected: {
    borderBottomColor: colors.accent,
  },
  tabIcon: {
    fontSize: 15,
  },
  tabText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  tabTextSelected: {
    color: colors.textStrong,
  },
  gifGlyph: {
    borderWidth: 1.5,
    borderColor: colors.textMuted,
    borderRadius: 4,
    paddingHorizontal: 2,
    color: colors.textMuted,
    fontSize: 9,
    fontWeight: '800',
  },
  closeButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: colors.textMuted,
    fontSize: 18,
  },
  panel: {
    flex: 1,
    minHeight: 0,
  },
});
