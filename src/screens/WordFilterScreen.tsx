import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  MAX_BLOCKED_WORDS,
  blockedWordProblem,
  normalizeBlockedWord,
  serversApi,
} from "@discordia/core";
import type { ServerSummary } from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useNav } from "../navigation";
import { colors, radius, spacing } from "../theme";
import { LoadingStatus } from "../components/LoadingStatus";
import {
  getWordFilterErrorMessage,
  loadWordFilterErrorsByStatus,
  saveWordFilterErrorsByStatus,
} from "../wordFilter";

interface WordFilterScreenProps {
  server: ServerSummary;
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((word, index) => word === b[index]);

/**
 * Palabras prohibidas del servidor (equivale a la pestaña de web). Agregar y
 * quitar edita un borrador; "Guardar cambios" confirma y reemplaza la lista, que
 * se aplica a los mensajes enviados desde ese momento. Solo moderadores.
 */
export function WordFilterScreen({ server }: WordFilterScreenProps) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();

  const [saved, setSaved] = useState<string[]>([]);
  const [draft, setDraft] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setIsLoading(true);
    setLoadError(null);
    try {
      const filter = await serversApi.getWordFilter(
        server.id,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setSaved(filter.words);
      setDraft(filter.words);
    } catch (caught) {
      if (controller.signal.aborted) return;
      setLoadError(
        getWordFilterErrorMessage(
          caught,
          "No se pudieron cargar las palabras prohibidas.",
          loadWordFilterErrorsByStatus,
        ),
      );
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
    }
  }, [server.id]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const dirty = !sameList(saved, draft);
  const ready = !isLoading && !loadError;

  const add = () => {
    const problem = blockedWordProblem(input, draft);
    if (problem) {
      setInputError(problem);
      return;
    }
    setDraft([...draft, normalizeBlockedWord(input)]);
    setInput("");
    setInputError(null);
    setSaveError(null);
    setNotice(null);
  };

  const remove = (word: string) => {
    setDraft(draft.filter((item) => item !== word));
    setSaveError(null);
    setNotice(null);
  };

  const save = async () => {
    if (isSaving || !dirty) return;
    setIsSaving(true);
    setSaveError(null);
    setNotice(null);
    try {
      const filter = await serversApi.updateWordFilter(server.id, draft);
      setSaved(filter.words);
      setDraft(filter.words);
      setNotice(
        "Lista actualizada. Se aplica a los mensajes que se envíen desde ahora.",
      );
    } catch (caught) {
      setSaveError(
        getWordFilterErrorMessage(
          caught,
          "No se pudo guardar la lista. Probá de nuevo.",
          saveWordFilterErrorsByStatus,
        ),
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver a miembros"
          onPress={() => go({ name: "members", server })}
          style={styles.backButton}
        >
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text numberOfLines={1} style={styles.headerTitle}>
          Palabras prohibidas de {server.name}
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.hint}>
          Los mensajes que contengan alguna de estas palabras no se envían, y se
          le avisa el motivo a quien los escribió.
        </Text>

        {isLoading && (
          <LoadingStatus label="Cargando palabras prohibidas..." />
        )}

        {loadError && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{loadError}</Text>
            <Pressable accessibilityRole="button" onPress={() => void load()}>
              <Text style={styles.link}>Reintentar</Text>
            </Pressable>
          </View>
        )}

        {ready && (
          <>
            <View style={styles.addRow}>
              <TextInput
                accessibilityLabel="Palabra a prohibir"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!isSaving}
                onChangeText={(value) => {
                  setInput(value);
                  setInputError(null);
                }}
                onSubmitEditing={add}
                placeholder="Escribí una palabra"
                placeholderTextColor={colors.textTertiary}
                returnKeyType="done"
                style={styles.input}
                value={input}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  disabled: isSaving || input.trim().length === 0,
                }}
                disabled={isSaving || input.trim().length === 0}
                onPress={add}
                style={[
                  styles.addButton,
                  (isSaving || input.trim().length === 0) && styles.disabled,
                ]}
              >
                <Text style={styles.addButtonText}>Agregar</Text>
              </Pressable>
            </View>
            <Text
              accessibilityRole={inputError ? "alert" : undefined}
              style={inputError ? styles.inputError : styles.inputHelp}
            >
              {inputError ??
                "Una sola palabra. No distingue mayúsculas ni tildes y solo bloquea la palabra completa."}
            </Text>

            {draft.length === 0 ? (
              <Text style={styles.empty}>No hay palabras prohibidas.</Text>
            ) : (
              <View accessibilityLabel="Palabras prohibidas" style={styles.chips}>
                {draft.map((word) => (
                  <View key={word} style={styles.chip}>
                    <Text style={styles.chipText}>{word}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Quitar «${word}»`}
                      disabled={isSaving}
                      hitSlop={8}
                      onPress={() => remove(word)}
                      style={styles.chipRemove}
                    >
                      <Text style={styles.chipRemoveText}>✕</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}

            <Text style={styles.count}>
              {draft.length} de {MAX_BLOCKED_WORDS} palabras
              {dirty ? " · Tenés cambios sin guardar" : ""}
            </Text>

            {notice && (
              <Text accessibilityRole="alert" style={styles.notice}>
                {notice}
              </Text>
            )}
            {saveError && (
              <Text accessibilityRole="alert" style={styles.inputError}>
                {saveError}
              </Text>
            )}

            <View style={styles.actions}>
              {dirty && (
                <Pressable
                  accessibilityRole="button"
                  disabled={isSaving}
                  onPress={() => {
                    setDraft(saved);
                    setSaveError(null);
                  }}
                  style={styles.secondaryButton}
                >
                  <Text style={styles.secondaryButtonText}>Descartar</Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: !dirty || isSaving }}
                disabled={!dirty || isSaving}
                onPress={() => void save()}
                style={[
                  styles.primaryButton,
                  (!dirty || isSaving) && styles.disabled,
                ]}
              >
                {isSaving ? (
                  <ActivityIndicator color={colors.textStrong} size="small" />
                ) : (
                  <Text style={styles.primaryButtonText}>Guardar cambios</Text>
                )}
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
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
    alignItems: "center",
    justifyContent: "center",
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
    fontWeight: "800",
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  hint: {
    color: colors.textMuted,
    fontSize: 13,
  },
  addRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    color: colors.text,
    backgroundColor: colors.input,
  },
  addButton: {
    minHeight: 44,
    justifyContent: "center",
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.panelElevated,
  },
  addButtonText: {
    color: colors.text,
    fontWeight: "700",
  },
  inputHelp: {
    color: colors.textMuted,
    fontSize: 12,
  },
  inputError: {
    color: "#f08d91",
    fontSize: 12,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 999,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs,
    backgroundColor: colors.panel,
  },
  chipText: {
    color: colors.text,
    fontSize: 14,
  },
  chipRemove: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  chipRemoveText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: "700",
  },
  count: {
    color: colors.textMuted,
    fontSize: 12,
  },
  notice: {
    color: colors.text,
    fontSize: 13,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
  primaryButton: {
    minHeight: 44,
    minWidth: 150,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.accent,
  },
  primaryButtonText: {
    color: colors.textStrong,
    fontWeight: "700",
  },
  secondaryButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.panelElevated,
  },
  secondaryButtonText: {
    color: colors.text,
    fontWeight: "700",
  },
  disabled: {
    opacity: 0.5,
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
    color: colors.textMuted,
    fontSize: 13,
  },
  link: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: "700",
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: "center",
    marginVertical: spacing.lg,
  },
});
