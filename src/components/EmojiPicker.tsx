import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import { formatCustomEmojiToken, parseCustomEmojiToken } from '@discordia/core';
import type { ServerEmoji } from '@discordia/core';

import { EMOJIS, EMOJI_CATEGORIES } from '../emojiData';
import type { EmojiEntry, EmojiGroupKey } from '../emojiData';
import { colors, radius, spacing } from '../theme';

interface EmojiPickerProps {
  visible: boolean;
  /** Emojis usados recientemente, para la pestaña "Reciente". */
  recentEmojis: string[];
  /** Unicode, o el token `<:nombre:id>` de un emoji personalizado. */
  onSelect: (emoji: string) => void;
  onClose: () => void;
  isCustomEmojiLocked?: (token: string) => boolean;
  /** Emojis personalizados del servidor actual; sin esto no hay pestaña. */
  customEmojis?: readonly Pick<ServerEmoji, 'id' | 'name' | 'url' | 'animated'>[];
  /** Dentro del popup del composer (pestaña Emojis): sin hoja ni encabezado propios. */
  embedded?: boolean;
}

type EmojiTabKey = 'recent' | 'custom' | EmojiGroupKey;

/** Celda de la grilla: un emoji Unicode o uno personalizado con su imagen. */
type GridEntry = EmojiEntry | { custom: Pick<ServerEmoji, 'id' | 'name' | 'url' | 'animated'> };

const MAX_RESULTS = 300;
const COLUMNS = 8;
// Mismo ancho que los demas modales (ActionSheet, dialogos de roles): margen xl, maximo 420.
const MAX_CARD_WIDTH = 420;

const CATEGORY_LABELS: Record<EmojiTabKey, string> = {
  recent: 'Usados recientemente',
  custom: 'Emojis del servidor',
  smileys: 'Emoticonos y emoción',
  people: 'Personas y cuerpo',
  nature: 'Animales y naturaleza',
  food: 'Comida y bebida',
  activities: 'Actividades',
  travel: 'Viajes y lugares',
  objects: 'Objetos',
  symbols: 'Símbolos',
  flags: 'Banderas',
};

/** Normaliza para buscar sin distinguir mayúsculas ni acentos. */
const normalize = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * Selector de emojis completo, equivalente al de la web: buscador, pestañas por
 * categoría y una rejilla con todos los emojis (o los resultados de la búsqueda).
 */
export function EmojiPicker({
  visible,
  recentEmojis: allRecent,
  onSelect,
  onClose,
  customEmojis = [],
  isCustomEmojiLocked = () => false,
  embedded = false,
}: EmojiPickerProps) {
  // Los personalizados no van en "Reciente": están en su pestaña, con su imagen.
  const recentEmojis = useMemo(
    () => allRecent.filter((emoji) => !parseCustomEmojiToken(emoji)),
    [allRecent],
  );
  const hasCustom = customEmojis.length > 0;
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<EmojiTabKey>(
    recentEmojis.length > 0 ? 'recent' : 'smileys',
  );
  const { width, height } = useWindowDimensions();

  // Al abrir, arrancamos limpios y en "Reciente" si hay historial.
  useEffect(() => {
    if (!visible) return;
    setQuery('');
    setActiveTab(recentEmojis.length > 0 ? 'recent' : 'smileys');
    // Sólo nos interesa reaccionar a la apertura, no a cada cambio de recientes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const normalizedQuery = normalize(query);
  const isSearching = normalizedQuery.length > 0;

  const tabs = useMemo<EmojiTabKey[]>(
    () => [
      ...(recentEmojis.length > 0 ? (['recent'] as const) : []),
      ...(hasCustom ? (['custom'] as const) : []),
      ...EMOJI_CATEGORIES.map((category) => category.key),
    ],
    [recentEmojis.length, hasCustom],
  );

  const recentEntries = useMemo(() => {
    const byEmoji = new Map(EMOJIS.map((entry) => [entry.emoji, entry]));
    return recentEmojis.map(
      (emoji) => byEmoji.get(emoji) ?? {
        emoji,
        label: emoji,
        keywords: '',
        group: 'symbols' as const,
      },
    );
  }, [recentEmojis]);

  const searchResults = useMemo<EmojiEntry[]>(() => {
    if (!isSearching) return [];
    const matches: EmojiEntry[] = [];
    for (const entry of EMOJIS) {
      if (
        normalize(entry.label).includes(normalizedQuery) ||
        normalize(entry.keywords).includes(normalizedQuery) ||
        entry.emoji.includes(normalizedQuery)
      ) {
        matches.push(entry);
        if (matches.length >= MAX_RESULTS) break;
      }
    }
    return matches;
  }, [isSearching, normalizedQuery]);

  const customEntries: GridEntry[] = (
    isSearching
      ? customEmojis.filter((emoji) => normalize(emoji.name).includes(normalizedQuery))
      : activeTab === 'custom'
        ? customEmojis
        : []
  ).map((custom) => ({ custom }));

  const visibleEntries: GridEntry[] = [
    ...customEntries,
    ...(isSearching
      ? searchResults
      : activeTab === 'recent'
        ? recentEntries
        : activeTab === 'custom'
          ? []
          : EMOJIS.filter((entry) => entry.group === activeTab)),
  ];

  // La tarjeta puede ser más angosta que la pantalla y tiene padding propio.
  const cardWidth = Math.min(width - spacing.xl * 2, MAX_CARD_WIDTH);
  const gridWidth = cardWidth - spacing.lg * 2;
  const itemSize = Math.floor((gridWidth - spacing.xs * (COLUMNS - 1)) / COLUMNS);

  const content = (
    <>
      <TextInput
        accessibilityLabel="Buscar emoji"
        autoCorrect={false}
        onChangeText={setQuery}
        placeholder="Buscar emoji"
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
        style={styles.search}
        value={query}
      />

      <ScrollView
        contentContainerStyle={styles.tabs}
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
      >
        {tabs.map((tab) => {
          const selected = !isSearching && activeTab === tab;
          const category = EMOJI_CATEGORIES.find((item) => item.key === tab);
          return (
            <Pressable
              accessibilityLabel={CATEGORY_LABELS[tab]}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              key={tab}
              onPress={() => {
                setActiveTab(tab);
                setQuery('');
              }}
              style={[styles.tab, selected && styles.tabSelected]}
            >
              <Text style={styles.tabIcon}>
                {tab === 'recent' ? '🕘' : tab === 'custom' ? '⭐' : category?.icon}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <Text numberOfLines={1} style={styles.heading}>
        {isSearching ? `Resultados para “${query.trim()}”` : CATEGORY_LABELS[activeTab]}
      </Text>

      <FlatList
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={styles.gridContent}
        data={visibleEntries}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(entry, index) =>
          'custom' in entry ? entry.custom.id : `${entry.emoji}-${index}`
        }
        ListEmptyComponent={
          <Text style={styles.empty}>
            {isSearching ? 'No se encontraron emojis.' : 'Todavía no usaste reacciones.'}
          </Text>
        }
        numColumns={COLUMNS}
        renderItem={({ item }) => (
          <Pressable
            accessibilityLabel={'custom' in item ? `:${item.custom.name}:${isCustomEmojiLocked(formatCustomEmojiToken(item.custom)) ? ', requiere Premium' : ''}` : item.label}
            disabled={'custom' in item && isCustomEmojiLocked(formatCustomEmojiToken(item.custom))}
            accessibilityRole="button"
            onPress={() =>
              onSelect('custom' in item ? formatCustomEmojiToken(item.custom) : item.emoji)
            }
            style={({ pressed }) => [
              styles.emojiButton,
              { height: itemSize, width: itemSize },
              pressed && styles.emojiButtonPressed,
            ]}
          >
            {'custom' in item ? (
              <View>
                <Image source={{ uri: item.custom.url }} style={styles.customEmoji} />
                {isCustomEmojiLocked(formatCustomEmojiToken(item.custom)) && (
                  <Text style={{ position: 'absolute', right: 0, bottom: 0 }}>🔒</Text>
                )}
              </View>
            ) : (
              <Text style={styles.emoji}>{item.emoji}</Text>
            )}
          </Pressable>
        )}
        style={styles.grid}
      />
    </>
  );

  // Pestaña del popup del composer: solo el contenido, sin hoja propia.
  if (embedded) return <View style={styles.embedded}>{content}</View>;

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityLabel="Cerrar selector de emojis"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          pointerEvents="box-none"
          style={styles.avoider}
        >
          <View style={[styles.card, { maxHeight: height * 0.78, width: cardWidth }]}>
            <View style={styles.header}>
              <Text style={styles.title}>Elegí un emoji</Text>
              <Pressable accessibilityRole="button" onPress={onClose} style={styles.closeButton}>
                <Text style={styles.closeText}>Cerrar</Text>
              </Pressable>
            </View>

            {content}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  embedded: {
    flex: 1,
    minHeight: 0,
  },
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
    backgroundColor: colors.panel,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  title: {
    color: colors.textStrong,
    fontSize: 16,
    fontWeight: '800',
  },
  closeButton: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  closeText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  search: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.text,
    backgroundColor: colors.input,
    fontSize: 14,
  },
  tabs: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
  },
  tab: {
    height: 34,
    width: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabSelected: {
    backgroundColor: colors.accent,
  },
  tabIcon: {
    fontSize: 17,
  },
  heading: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    marginBottom: spacing.xs,
  },
  grid: {
    flexGrow: 0,
    flexShrink: 1,
  },
  gridContent: {
    paddingBottom: spacing.sm,
    gap: spacing.xs,
  },
  gridRow: {
    gap: spacing.xs,
  },
  emojiButton: {
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiButtonPressed: {
    backgroundColor: colors.panelElevated,
  },
  emoji: {
    fontSize: 22,
  },
  customEmoji: {
    width: 28,
    height: 28,
    resizeMode: 'contain',
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    paddingVertical: spacing.lg,
    textAlign: 'center',
  },
});
