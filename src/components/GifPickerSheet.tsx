import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import { gifErrorFromApi, gifsApi } from '@discordia/core';
import type { Gif } from '@discordia/core';

import { colors, radius, spacing } from '../theme';

interface GifPickerSheetProps {
  visible: boolean;
  /** Dentro del popup del composer (pestaña GIFs): sin hoja ni encabezado propios. */
  embedded?: boolean;
  onSelect: (gif: Gif) => void;
  onClose: () => void;
}

/** Espera entre teclas antes de buscar: la cuota de GIPHY es de toda la app. */
export const GIF_SEARCH_DEBOUNCE_MS = 350;
const COLUMNS = 2;
const TILE_HEIGHT = 110;
const MAX_CARD_WIDTH = 520;

interface GifListState {
  query: string;
  results: Gif[];
  next: number | null;
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  loadingMore: boolean;
}

const initialState = (query: string): GifListState => ({
  query,
  results: [],
  next: null,
  status: 'loading',
  error: null,
  loadingMore: false,
});

const fetchPage = (query: string, offset: number, signal?: AbortSignal) =>
  query ? gifsApi.search(query, offset, signal) : gifsApi.trending(offset, signal);

/** Selector de GIFs de GIPHY: tendencias, búsqueda y scroll infinito. */
export function GifPickerSheet({
  visible,
  onSelect,
  onClose,
  embedded = false,
}: GifPickerSheetProps) {
  const { width, height } = useWindowDimensions();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [state, setState] = useState<GifListState>(() => initialState(''));
  const moreRef = useRef<AbortController | null>(null);

  // Busca recién cuando se deja de escribir.
  useEffect(() => {
    const trimmed = input.trim();
    if (trimmed === query) return;
    const timer = setTimeout(() => setQuery(trimmed), GIF_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input, query]);

  // Primera página de cada búsqueda (o tendencias, sin texto). Solo con el sheet abierto.
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    moreRef.current?.abort();
    setState(initialState(query));
    fetchPage(query, 0, controller.signal)
      .then((page) => {
        setState((current) =>
          current.query === query
            ? { ...current, results: page.results, next: page.next, status: 'ready' }
            : current,
        );
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState((current) =>
          current.query === query
            ? {
                ...current,
                status: 'error',
                error: gifErrorFromApi(error)?.message ?? 'No se pudieron cargar los GIFs.',
              }
            : current,
        );
      });
    return () => controller.abort();
  }, [query, visible]);

  useEffect(() => () => moreRef.current?.abort(), []);

  const loadMore = useCallback(() => {
    if (state.status !== 'ready' || state.loadingMore || state.next === null) return;
    const { query: forQuery, next } = state;
    const controller = new AbortController();
    moreRef.current = controller;
    setState((current) => ({ ...current, loadingMore: true }));
    fetchPage(forQuery, next, controller.signal)
      .then((page) => {
        setState((current) => {
          if (current.query !== forQuery) return current;
          // GIPHY a veces repite un GIF entre páginas.
          const seen = new Set(current.results.map((gif) => gif.id));
          return {
            ...current,
            results: [...current.results, ...page.results.filter((gif) => !seen.has(gif.id))],
            next: page.next,
            loadingMore: false,
          };
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setState((current) =>
          current.query === forQuery ? { ...current, next: null, loadingMore: false } : current,
        );
      });
  }, [state]);

  const cardWidth = Math.min(width - spacing.xl * 2, MAX_CARD_WIDTH);
  const heading = query ? `Resultados para “${query}”` : 'Tendencias';

  const content = (
    <>
      <TextInput
        accessibilityLabel="Buscar GIFs"
        autoCorrect={false}
        maxLength={50}
        onChangeText={setInput}
        placeholder="Buscar en GIPHY"
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
        style={styles.search}
        value={input}
      />

      <Text style={styles.heading}>{heading}</Text>

      {state.status === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.textMuted} />
        </View>
      ) : state.status === 'error' ? (
        <Text accessibilityRole="alert" style={styles.empty}>
          {state.error}
        </Text>
      ) : state.results.length === 0 ? (
        <Text style={styles.empty}>No encontramos GIFs para “{query}”.</Text>
      ) : (
        <FlatList
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.grid}
          data={state.results}
          keyExtractor={(gif) => gif.id}
          keyboardShouldPersistTaps="handled"
          ListFooterComponent={
            state.loadingMore ? (
              <ActivityIndicator color={colors.textMuted} style={styles.more} />
            ) : null
          }
          numColumns={COLUMNS}
          onEndReached={loadMore}
          onEndReachedThreshold={0.6}
          renderItem={({ item }) => (
            <Pressable
              accessibilityLabel={item.title}
              accessibilityRole="button"
              onPress={() => onSelect(item)}
              style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
            >
              <Image
                accessibilityIgnoresInvertColors
                resizeMode="cover"
                source={{ uri: item.previewGifUrl }}
                style={styles.tileImage}
              />
            </Pressable>
          )}
          testID="gif-grid"
        />
      )}

      {/* Atribución que exigen los términos de GIPHY. */}
      <Text style={styles.attribution}>Powered by GIPHY</Text>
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
          accessibilityLabel="Cerrar selector de GIFs"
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
              <Text style={styles.title}>Elegí un GIF</Text>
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
  heading: {
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    flex: 1,
    marginTop: spacing.lg,
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
  },
  grid: {
    gap: spacing.xs,
    paddingBottom: spacing.sm,
  },
  row: {
    gap: spacing.xs,
  },
  tile: {
    flex: 1,
    height: TILE_HEIGHT,
    overflow: 'hidden',
    borderRadius: radius.sm,
    backgroundColor: colors.input,
  },
  tileImage: {
    width: '100%',
    height: '100%',
  },
  pressed: {
    opacity: 0.7,
  },
  more: {
    marginVertical: spacing.md,
  },
  attribution: {
    marginTop: spacing.sm,
    color: colors.textTertiary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
    textAlign: 'right',
  },
});
