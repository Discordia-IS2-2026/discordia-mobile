import { useReactionEmojis } from '../useReactionEmojis';
import { ReactionNotice, useReactionNotice } from '../components/ReactionNotice';
import { reactionEmojiAccessMessage, reactionErrorMessage } from '@discordia/core';
import type { ReactionEmojiAccess } from '@discordia/core';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Alert,
  BackHandler,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { ViewToken } from "react-native";
import {
  canForwardMessage,
  customEmojisAsText,
  getUserErrorMessage,
  pinErrorMessage,
  replyExcerpt,
  useAuth,
  useDirectConversation,
  useDirectBlock,
  useUnread,
  useUserPresence,
  useUserProfiles,
  useDirectTyping,
} from "@discordia/core";
import type { Gif, Message, PendingMessage } from "@discordia/core";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ACK_DEBOUNCE_MS } from "../appState";
import { useDirectMessages } from "../directMessages";
import { useNav } from "../navigation";
import { Avatar } from "../components/Avatar";
import { CustomEmojiText, ReactionEmoji } from "../components/CustomEmoji";
import { MarkdownPreview } from "../components/MarkdownPreview";
import { MessageMarkdown } from "../components/MessageMarkdown";
import { MessageEmbeds } from "../components/MessageEmbeds";
import {
  ComposerPickerSheet,
  rememberedComposerPickerTab,
} from "../components/ComposerPickerSheet";
import type { ComposerPickerTab } from "../components/ComposerPickerSheet";
import {
  rememberEmojisInText,
  rememberReaction,
  useRecentReactions,
} from "../recentReactions";
import {
  AttachmentTray,
  MessageAttachments,
  pendingAttachments,
  sentAttachments,
} from "../components/MessageAttachments";
import { ServerRail } from "../components/ServerRail";
import { ForwardMessageSheet } from "../components/ForwardMessageSheet";
import { ForwardedFrame } from "../components/ForwardedFrame";
import { ArrowLeftIcon, EllipsisVerticalIcon, PhoneIcon, PinIcon, PlusIcon, SendIcon, SmileIcon, VideoIcon } from "../components/icons";
import { PinnedMessagesSheet } from "../components/PinnedMessagesSheet";
import { PinNotice } from "../components/PinNotice";
import { useDirectRecipient } from "../useDirectRecipient";
import { presenceLabel, toAvatarStatus } from "../presence/avatarStatus";
import { useVoice } from "../voice/useVoice";
import {
  COMPOSER_CONTROL_SIZE,
  COMPOSER_EDGE_GAP,
  COMPOSER_FONT_SIZE,
  COMPOSER_HIT_SLOP,
  composerInputStyle,
  fitPlaceholder,
  useComposerLayout,
} from "../composerLayout";
import { colors, radius, spacing } from "../theme";
import { useKeyboardOpen } from "../useKeyboardOpen";
import { dayKey, startsDay } from "../messageDays";
import { DayDivider } from "../components/DayDivider";
import { ActionSheet as Sheet } from "../components/ActionSheet";
import { EditMessageSheet } from "../components/EditMessageSheet";
import { isMessageTooLong, MessageLengthCounter } from "../components/MessageLengthCounter";
import { MessageTooLongNotice, useTooLongNotice } from "../components/MessageTooLongNotice";
import { DirectBlockActions } from "../components/DirectBlockControl";
import { TypingIndicator } from "../components/TypingIndicator";
import { CONNECTION_NOTICE_DELAY_MS, useDelayedFlag } from "../useDelayedFlag";
import { useAttachmentDraft } from "../useAttachmentDraft";

const EMOJIS = ["👍", "❤️", "😂", "🎉", "😮", "😢"];
const NO_CONVERSATION_HINT = "Enviá un mensaje para poder llamar.";
type ChatRow =
  | { kind: "message"; message: Message }
  | { kind: "pending"; pending: PendingMessage };

/** Día local de una fila: el del mensaje; uno pendiente (sin fecha todavía) va en hoy. */
const chatRowDay = (row: ChatRow | undefined): string =>
  !row ? "" : dayKey(row.kind === "message" ? row.message.createdAt : null);

export function DirectMessageScreen({
  conversationId,
  recipientId,
}: {
  conversationId?: string;
  recipientId?: string;
}) {
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const { peer, error, retry } = useDirectRecipient(
    conversationId,
    recipientId,
  );
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        go({ name: "direct-messages" });
        return true;
      },
    );
    return () => subscription.remove();
  }, [go]);

  if (error || !peer)
    return (
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Volver a mensajes directos"
            onPress={() => go({ name: "direct-messages" })}
            style={styles.back}
          >
            <Text style={styles.backText}>‹</Text>
          </Pressable>
          <Text style={styles.title}>Conversación privada</Text>
        </View>
        <View style={styles.center}>
          {error ? (
            <>
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
              <Pressable accessibilityRole="button" onPress={retry}>
                <Text style={styles.link}>Reintentar</Text>
              </Pressable>
            </>
          ) : (
            <>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.muted}>Abriendo conversación…</Text>
            </>
          )}
        </View>
      </View>
    );

  return (
    <DirectChat
      key={`${conversationId ?? "draft"}:${peer}`}
      conversationId={conversationId}
      recipientId={peer}
    />
  );
}

function DirectChat({
  conversationId,
  recipientId,
}: {
  conversationId?: string;
  recipientId: string;
}) {
  const { user } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const { realtime, load, isAppActive } = useDirectMessages();
  const block = useDirectBlock(recipientId, user?.id);
  const recipientIds = useMemo(() => [recipientId], [recipientId]);
  const recipientPresence = useUserPresence(recipientIds).presence[recipientId];
  const keyboardOpen = useKeyboardOpen();
  const [draft, setDraft] = useState("");
  // Una línea de alto y botones centrados hasta que el texto crece (ver composerLayout).
  const composerLayout = useComposerLayout(draft.length === 0);
  // Hoja de emojis del composer (Emojis · GIFs); null = cerrada.
  const [pickerTab, setPickerTab] = useState<ComposerPickerTab | null>(null);
  const recentReactions = useRecentReactions();
  const [peerActions, setPeerActions] = useState(false);
  const { reload: reloadBlock, markSendUnavailable } = block;
  useEffect(() => {
    if (realtime.syncVersion) reloadBlock();
  }, [realtime.syncVersion, reloadBlock]);
  const sendBlocked = useCallback(
    (content: string) => {
      markSendUnavailable();
      setDraft((current) => content + (current ? `\n${current}` : ""));
    },
    [markSendUnavailable],
  );
  const created = useCallback(
    (id: string) => {
      void load();
      go({ name: "direct-message", conversationId: id });
    },
    [go, load],
  );
  const chat = useDirectConversation(
    recipientId,
    conversationId,
    created,
    realtime,
    sendBlocked,
  );
  const typing = useDirectTyping(realtime, conversationId);
  const { markDirectRead, setActiveConversation } = useUnread();
  const [lastVisibleMessageId, setLastVisibleMessageId] = useState<string>();
  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 50,
    minimumViewTime: 100,
  }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken<ChatRow>[] }) => {
      const jump = viewableItems.find((entry) =>
        entry.isViewable && entry.item.kind === "message" &&
        entry.item.message.messageId === pendingJumpRef.current,
      );
      if (jump?.index != null) {
        pendingJumpRef.current = null;
        listRef.current?.scrollToIndex({ index: jump.index, animated: false, viewPosition: 0.5 });
      }
      // The list is inverted: the smallest visible index is the newest visible MD.
      const latest = viewableItems
        .filter(
          (item) =>
            item.isViewable &&
            item.index !== null &&
            item.item.kind === "message",
        )
        .sort((a, b) => a.index! - b.index!)[0]?.item;
      setLastVisibleMessageId(
        latest?.kind === "message" ? latest.message.messageId : undefined,
      );
    },
  ).current;
  const latestLoadedId = chat.messages[chat.messages.length - 1]?.messageId;
  useEffect(() => {
    // While reading older messages, newer unseen activity must remain unread.
    if (
      !conversationId ||
      !isAppActive ||
      !lastVisibleMessageId ||
      lastVisibleMessageId !== latestLoadedId
    )
      return;
    setActiveConversation(conversationId);
    return () => setActiveConversation(null);
  }, [
    conversationId,
    isAppActive,
    lastVisibleMessageId,
    latestLoadedId,
    setActiveConversation,
  ]);
  useEffect(() => {
    if (
      !conversationId ||
      !lastVisibleMessageId ||
      !isAppActive ||
      chat.isLoading ||
      chat.error
    )
      return;
    const timer = setTimeout(() => {
      if (AppState.currentState === "active")
        markDirectRead(conversationId, lastVisibleMessageId);
    }, ACK_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [
    conversationId,
    lastVisibleMessageId,
    isAppActive,
    chat.isLoading,
    chat.error,
    markDirectRead,
  ]);
  const profiles = useUserProfiles([
    recipientId,
    ...chat.messages.map((item) => item.authorId),
  ]);
  const reactionEmojis = useReactionEmojis(null);
  const reactionNotice = useReactionNotice(`${user?.id}:${conversationId}:${recipientId}`);
  const reactingRef = useRef(false);
  const peer = profiles[recipientId];
  const name = peer?.name ?? "Usuario";
  // En un MD solo puede escribir el otro.
  const typingNames = typing.typingUserIds.includes(recipientId) ? [name] : [];
  // Llamada de voz privada (1 a 1): el boton va en el encabezado de la conversacion.
  const voice = useVoice();
  // Sin conversacion todavia (chat nuevo, se crea al mandar el primer mensaje) el boton se ve
  // apagado pero responde: avisa que hay que escribir primero, en vez de no hacer nada.
  const noConversation = !conversationId;
  const callDisabled =
    block.blocked === true ||
    block.canSend === false ||
    voice.activeCall !== null ||
    voice.status === "connecting";
  const startCall = (video = false) => {
    if (!conversationId) {
      Alert.alert(video ? "Videollamada" : "Llamar", NO_CONVERSATION_HINT);
      return;
    }
    if (callDisabled) return;
    const callPeer = { id: recipientId, name, avatarUrl: peer?.avatar_url ?? null };
    void (video
      ? voice.startCall(conversationId, callPeer, { video: true })
      : voice.startCall(conversationId, callPeer));
  };
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [forwarding, setForwarding] = useState<Message | null>(null);
  const [reactionId, setReactionId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = chat.messages.find(
    (item) => item.messageId === selectedId && !item.deleted,
  );
  const editing = chat.messages.find(
    (item) => item.messageId === editId && !item.deleted,
  );
  const reacting = chat.messages.find(
    (item) => item.messageId === reactionId && !item.deleted,
  );
  const rows: ChatRow[] = [
    ...[...chat.pending]
      .reverse()
      .map((pending): ChatRow => ({ kind: "pending", pending })),
    ...[...chat.messages]
      .reverse()
      .map((message): ChatRow => ({ kind: "message", message })),
  ];
  // Se puede escribir y enviar mientras cargan el historial y el estado de bloqueo:
  // el servidor rechaza un MD bloqueado y el texto vuelve al campo (sendBlocked).
  const inputEnabled =
    !chat.error &&
    block.canSend !== false &&
    block.blocked !== true &&
    !(block.error !== null && block.canSend !== true);
  const showReconnecting = useDelayedFlag(!realtime.isConnected, CONNECTION_NOTICE_DELAY_MS);
  const sendingUnavailable = block.blocked === true || block.canSend === false;
  const attachmentDraft = useAttachmentDraft();
  // Con adjuntos el texto puede ir vacío.
  // CA4: más de 2000 no se envía (y el contador lo indica); no se corta el texto.
  const draftLength = draft.trim().length;
  // Hay algo para mandar (texto o un adjunto): como en la web, recién ahí aparece Enviar.
  const hasContent = draftLength > 0 || attachmentDraft.attachments.length > 0;
  const tooLong = isMessageTooLong(draftLength);
  const canSend =
    inputEnabled &&
    !sending &&
    (Boolean(draft.trim()) || attachmentDraft.attachments.length > 0) &&
    !tooLong;
  // Pasado del máximo, Enviar se ve deshabilitado pero avisa por qué (CA4).
  const tooLongBlocked = tooLong && inputEnabled && !sendingUnavailable;
  const tooLongNotice = useTooLongNotice(tooLongBlocked);

  async function send() {
    const content = draft.trim();
    if (tooLongBlocked) {
      tooLongNotice.show();
      return;
    }
    if (!canSend || sendingRef.current || isMessageTooLong(content.length)) return;
    sendingRef.current = true;
    pendingJumpRef.current = null;
    stickToBottom.current = true;
    setSending(true);
    setDraft("");
    const attachments = attachmentDraft.take();
    typing.resetTyping();
    try {
      await chat.send(content, { attachments });
      rememberEmojisInText(content);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  /** Elegir un GIF lo manda en el acto; el texto escrito queda en el campo. */
  async function sendGif(gif: Gif) {
    setPickerTab(null);
    if (!inputEnabled) return;
    typing.resetTyping();
    pendingJumpRef.current = null;
    stickToBottom.current = true;
    await chat.send("", { gif });
  }

  async function react(messageId: string, emoji: string) {
    if (busy || reactingRef.current) return;
    const mine = Boolean(user && chat.reactionDetails[messageId]?.[emoji]?.includes(user.id));
    const permission = reactionEmojis.access(emoji);
    if (!mine && permission !== 'allowed') {
      reactionNotice.show(reactionEmojiAccessMessage(permission));
      return;
    }
    reactingRef.current = true;
    setReactionId(null);
    setBusy(true);
    try {
      await chat.toggleReaction(messageId, emoji);
      if (!mine) rememberReaction(emoji);
    } catch (caught) {
      reactionEmojis.reject(emoji, caught);
      reactionNotice.show(reactionErrorMessage(caught));
    } finally {
      reactingRef.current = false;
      setBusy(false);
    }
  }

  function askDelete(message: Message) {
    setSelectedId(null);
    if (message.authorId !== user?.id || message.deleted || busy) return;
    Alert.alert(
      "Eliminar mensaje",
      "¿Querés eliminar este mensaje para ambos participantes?",
      [
        { text: "Cancelar", style: "cancel" },
        {
          text: "Eliminar",
          style: "destructive",
          onPress: async () => {
            setBusy(true);
            try {
              await chat.remove(message.messageId);
            } catch (caught) {
              Alert.alert(
                "No se pudo eliminar",
                getUserErrorMessage(caught, "Volvé a intentarlo."),
              );
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  }

  // Fijados (como en Discord): cualquiera de los dos fija y desfija. Fijar deja un
  // aviso en el chat, así que con un bloqueo no se ofrece; desfijar, sí.
  const canPin = Boolean(conversationId) && !sendingUnavailable;
  const [pinsOpen, setPinsOpen] = useState(false);
  const [pinsLoading, setPinsLoading] = useState(false);
  const [pinsError, setPinsError] = useState<string | null>(null);
  const listRef = useRef<FlatList<ChatRow>>(null);
  const pendingJumpRef = useRef<string | null>(null);
  // Si la lista sigue lo más nuevo: se apaga al scrollear arriba (leyendo viejos) y se
  // prende al enviar, porque el mensaje propio siempre se muestra (como en el canal).
  const stickToBottom = useRef(true);
  // Lista invertida: el offset 0 es exacto, lo más nuevo abajo de todo (no hay estimación).
  const scrollToLatest = () => listRef.current?.scrollToOffset({ offset: 0, animated: false });
  async function openPins() {
    if (!chat.loadPins) return;
    setPinsOpen(true);
    setPinsLoading(true);
    setPinsError(null);
    try {
      await chat.loadPins();
    } catch (caught) {
      setPinsError(pinErrorMessage(caught, "No se pudieron cargar los mensajes fijados."));
    } finally {
      setPinsLoading(false);
    }
  }
  async function togglePin(message: Message) {
    setSelectedId(null);
    try {
      if (message.pinned) await chat.unpin?.(message.messageId);
      else await chat.pin?.(message.messageId);
    } catch (caught) {
      Alert.alert(
        message.pinned ? "No se pudo desfijar el mensaje" : "No se pudo fijar el mensaje",
        pinErrorMessage(caught, "Volvé a intentarlo."),
      );
    }
  }
  async function unpinFromSheet(messageId: string) {
    setPinsError(null);
    try {
      await chat.unpin?.(messageId);
    } catch (caught) {
      setPinsError(pinErrorMessage(caught, "No se pudo desfijar el mensaje."));
    }
  }
  function jumpToMessage(messageId: string) {
    setPinsOpen(false);
    const index = rows.findIndex(
      (row) => row.kind === "message" && row.message.messageId === messageId,
    );
    // Solo el historial cargado: un mensaje más viejo se ve en la lista de fijados.
    if (index >= 0) {
      stickToBottom.current = false;
      pendingJumpRef.current = messageId;
      listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
    }
  }
  async function removeNotice(messageId: string) {
    try {
      await chat.remove(messageId);
    } catch (caught) {
      Alert.alert("No se pudo eliminar el aviso", getUserErrorMessage(caught, "Volvé a intentarlo."));
    }
  }

  async function saveEdit() {
    const content = editDraft.trim();
    if (
      !editing ||
      editing.authorId !== user?.id ||
      !content ||
      content.length > 2000 ||
      busy
    )
      return;
    setBusy(true);
    setEditError(null);
    try {
      await chat.edit(editing.messageId, content);
      setEditId(null);
    } catch (caught) {
      setEditError(
        getUserErrorMessage(caught, "No se pudo editar el mensaje."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.shell}>
      <ServerRail />
      <KeyboardAvoidingView
        style={styles.container}
        // En Android con edge-to-edge adjustResize ya no redimensiona la ventana,
        // así que el padding es lo que sube el composer por encima del teclado.
        behavior="padding"
      >
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver a mensajes directos"
          onPress={() => go({ name: "direct-messages" })}
        >
          <ArrowLeftIcon size={20} strokeWidth={1.5} />
        </Pressable>
        <Avatar
          id={recipientId}
          name={name}
          uri={peer?.avatar_url}
          size={36}
          status={toAvatarStatus(recipientPresence)}
          statusBorderColor={colors.panelSunken}
        />
        <View style={styles.headerIdentity}>
          <Text numberOfLines={1} style={styles.title}>
            {name}
          </Text>
          <Text
            style={[styles.muted, showReconnecting && styles.offline]}
          >
            {/* Sin conexión no se sabe el estado del otro: se avisa eso. */}
            {showReconnecting ? "Reconectando…" : presenceLabel(recipientPresence)}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            conversationId && voice.activeCall?.conversationId === conversationId
              ? "Llamada en curso"
              : "Llamar"
          }
          accessibilityHint={noConversation ? NO_CONVERSATION_HINT : undefined}
          accessibilityState={{ disabled: callDisabled }}
          disabled={callDisabled}
          hitSlop={8}
          onPress={() => startCall()}
          style={callDisabled || noConversation ? styles.callDisabled : undefined}
        >
          <PhoneIcon size={18} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Videollamada"
          accessibilityHint={noConversation ? NO_CONVERSATION_HINT : undefined}
          accessibilityState={{ disabled: callDisabled }}
          disabled={callDisabled}
          hitSlop={8}
          onPress={() => startCall(true)}
          style={callDisabled || noConversation ? styles.callDisabled : undefined}
        >
          <VideoIcon size={18} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mensajes fijados"
          accessibilityState={{ disabled: noConversation }}
          disabled={noConversation}
          hitSlop={8}
          onPress={() => void openPins()}
          style={noConversation ? styles.callDisabled : undefined}
        >
          <PinIcon size={18} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Acciones de conversación"
          onPress={() => setPeerActions(true)}
        >
          <EllipsisVerticalIcon size={18} />
        </Pressable>
      </View>
      {realtime.connectionError && (
        <Text style={styles.connectionError}>{realtime.connectionError}</Text>
      )}
      {block.error && (
        <View style={styles.errorBar}>
          <Text accessibilityRole="alert" style={styles.error}>
            {block.error}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={block.busy}
            onPress={reloadBlock}
          >
            <Text style={styles.link}>Reintentar consulta</Text>
          </Pressable>
        </View>
      )}
      {(chat.error || chat.syncError) && (
        <View style={styles.errorBar}>
          <Text accessibilityRole="alert" style={styles.error}>
            {chat.error ?? chat.syncError}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void chat.reload().catch(() => {})}
          >
            <Text style={styles.link}>Reintentar historial</Text>
          </Pressable>
        </View>
      )}
      <FlatList
        ref={listRef}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          listRef.current?.scrollToOffset({ offset: Math.max(0, index * averageItemLength), animated: false });
        }}
        data={rows}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        inverted
        // Leyendo arriba, un mensaje nuevo (que entra abajo) no corre lo que se está leyendo.
        // No anclar la bienvenida vacía antes de que llegue la primera página.
        maintainVisibleContentPosition={rows.length > 0 ? { minIndexForVisible: 0 } : undefined}
        onContentSizeChange={() => {
          const index = rows.findIndex((row) => row.kind === "message" && row.message.messageId === pendingJumpRef.current);
          if (index >= 0) {
            listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0.5 });
          } else if (stickToBottom.current) scrollToLatest();
        }}
        onScrollBeginDrag={() => { pendingJumpRef.current = null; }}
        onScroll={(event) => {
          if (!pendingJumpRef.current) {
            stickToBottom.current = event.nativeEvent.contentOffset.y <= 140;
          }
        }}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        keyExtractor={(row) =>
          row.kind === "message"
            ? row.message.messageId
            : `pending:${row.pending.clientMsgId}`
        }
        onEndReached={() => {
          if (
            chat.hasMore &&
            !chat.isLoading &&
            !chat.isLoadingOlder &&
            !chat.olderError
          )
            void chat.loadOlder();
        }}
        onEndReachedThreshold={0.3}
        ListEmptyComponent={
          chat.isLoading ? (
            <ActivityIndicator color={colors.accent} />
          ) : !chat.error ? (
            <Text style={styles.empty}>
              Enviá el primer mensaje para comenzar esta conversación privada.
            </Text>
          ) : null
        }
        ListFooterComponent={
          <>
            <View style={styles.intro}>
              <Avatar id={recipientId} name={name} uri={peer?.avatar_url} size={104} />
              <Text style={styles.introName}>{name}</Text>
              <Text style={styles.introText}>
                Este es el comienzo de tu conversación privada con {name}.
              </Text>
            </View>
            {chat.olderError && (
              <Text accessibilityRole="alert" style={styles.error}>
                {chat.olderError}
              </Text>
            )}
            {chat.hasMore && (
              <Pressable
                accessibilityRole="button"
                disabled={chat.isLoadingOlder}
                onPress={() => void chat.loadOlder()}
                style={styles.more}
              >
                <Text style={styles.link}>
                  {chat.isLoadingOlder
                    ? "Cargando…"
                    : "Cargar mensajes anteriores"}
                </Text>
              </Pressable>
            )}
          </>
        }
        renderItem={({ item, index }) => {
          // Separador del día (como la web), dentro de la celda: la lista está invertida, así
          // que va en el mensaje más viejo de cada día (el de abajo en los datos) y se dibuja
          // arriba de él. No cambia ni los índices ni las keys de las filas.
          const day = chatRowDay(item);
          const divider = startsDay(day, chatRowDay(rows[index + 1]) || null) ? (
            <DayDivider day={day} />
          ) : null;
          const row = (() => {
            if (item.kind === "pending")
              return (
                <View style={[styles.messageRow, styles.messageRowOwn]}>
                  <View style={[styles.body, styles.bodyOwn]}>
                    <View style={[styles.bubble, styles.bubbleOwn]}>
                      {item.pending.content.length > 0 && (
                        <Text style={[styles.content, styles.contentOwn]}>
                          {item.pending.content}
                        </Text>
                      )}
                      <MessageAttachments
                        attachments={pendingAttachments(
                          item.pending.attachments,
                          item.pending.gif,
                        )}
                        pending
                      />
                      <Text style={[styles.time, styles.timeOwn]}>
                        {item.pending.status === "failed"
                          ? "No enviado"
                          : "Enviando…"}
                      </Text>
                    </View>
                    {item.pending.status === "failed" && (
                      <>
                        <Text style={styles.error}>{item.pending.error}</Text>
                        {item.pending.blocked && chat.discard ? (
                          // Un adjunto rechazado (formato o tamaño) no se reintenta igual.
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => chat.discard?.(item.pending.clientMsgId)}
                          >
                            <Text style={styles.link}>Descartar</Text>
                          </Pressable>
                        ) : (
                          <Pressable
                            accessibilityRole="button"
                            disabled={!inputEnabled || sending}
                            onPress={() => void chat.retry(item.pending.clientMsgId)}
                          >
                            <Text style={styles.link}>Reintentar envío</Text>
                          </Pressable>
                        )}
                      </>
                    )}
                  </View>
                </View>
              );
            const message = item.message;
            const profile = profiles[message.authorId];
            // Aviso del sistema ("X fijó un mensaje"); uno borrado no se muestra.
            if (message.system) {
              if (message.deleted) return null;
              return (
                <PinNotice
                  actorName={profile?.name ?? name}
                  isOwn={message.authorId === user?.id}
                  message={message}
                  onJump={jumpToMessage}
                  onOpenPins={() => void openPins()}
                  onRemove={(id) => void removeNotice(id)}
                  scope="este chat"
                />
              );
            }
            return (
              <DirectMessageRow
                message={message}
                name={
                  profile?.name ??
                  (message.authorId === user?.id ? user.name : name)
                }
                avatarUrl={profile?.avatar_url}
                currentUserId={user?.id}
                details={chat.reactionDetails[message.messageId]}
                reactionAccess={reactionEmojis.access}
                notifyReaction={reactionNotice.show}
                loadReactions={chat.loadReactions}
                busy={busy}
                onActions={() => setSelectedId(message.messageId)}
                onReact={(emoji) => void react(message.messageId, emoji)}
              />
            );
          })();
          // Inverted FlatList cells use column-reverse. Keep their contents in
          // one native column so the date stays above the message.
          return (
            <View style={{ flexDirection: 'column' }}>
              {divider}
              {row}
            </View>
          );
        }}
      />
      {sendingUnavailable && (
        <View style={styles.blockNotice} accessibilityLiveRegion="polite">
          <Text style={styles.blockTitle}>
            {block.blocked
              ? "Bloqueaste a este usuario"
              : "No se puede enviar el mensaje"}
          </Text>
          <Text style={styles.blockDescription}>
            {block.blocked
              ? "No pueden intercambiar mensajes directos."
              : "Este usuario no está disponible para recibir tus mensajes directos."}
          </Text>
          {block.blocked && (
            <DirectBlockActions
              userId={recipientId}
              actorId={user?.id}
              userName={name}
              block={block}
              showError={false}
            />
          )}
        </View>
      )}
      <View
        style={[
          styles.composer,
          // Con el teclado abierto el área de gestos queda tapada: no se suma.
          { paddingBottom: (keyboardOpen ? 0 : insets.bottom) + COMPOSER_EDGE_GAP },
        ]}
      >
        <TypingIndicator names={typingNames} />
        <AttachmentTray
          attachments={attachmentDraft.attachments}
          onRemove={attachmentDraft.remove}
        />
        <MarkdownPreview text={draft} />
        <MessageTooLongNotice visible={tooLongNotice.visible} />
        <MessageLengthCounter length={draftLength} />
        <View style={[styles.inputPill, composerLayout.grown && styles.inputPillGrown]}>
          <Pressable
            accessibilityLabel="Adjuntar"
            accessibilityRole="button"
            accessibilityState={{ disabled: !inputEnabled }}
            disabled={!inputEnabled}
            hitSlop={COMPOSER_HIT_SLOP}
            onPress={attachmentDraft.pick}
            style={styles.attach}
          >
            <PlusIcon size={16} strokeWidth={1.2} />
          </Pressable>
          <TextInput
            accessibilityLabel={`Mensaje para ${name}`}
            editable={inputEnabled}
            multiline
            onChangeText={(text) => {
              setDraft(text);
              if (inputEnabled && text.trim().length > 0) typing.notifyTyping();
            }}
            onContentSizeChange={composerLayout.onContentSizeChange}
            onLayout={composerLayout.onLayout}
            // Recortado al ancho: en Android no se corta solo y la caja vacía crecería.
            placeholder={fitPlaceholder(
              sendingUnavailable ? "No podés enviar mensajes" : `Mensaje para ${name}`,
              composerLayout.inputWidth,
              COMPOSER_FONT_SIZE,
            )}
            placeholderTextColor={colors.textTertiary}
            style={styles.input}
            value={draft}
          />
          {/* Entre el campo y Enviar, como en la web y en los canales. */}
          <Pressable
            accessibilityLabel="Emojis y GIFs"
            accessibilityRole="button"
            accessibilityState={{ disabled: !inputEnabled }}
            disabled={!inputEnabled}
            hitSlop={COMPOSER_HIT_SLOP}
            onPress={() => setPickerTab(rememberedComposerPickerTab(["emoji", "gif"]))}
            style={[styles.attach, !inputEnabled && styles.gifDisabled]}
          >
            <SmileIcon size={18} />
          </Pressable>
          {!sendingUnavailable && hasContent ? (
            // Solo con algo para mandar (como en la web). Pasado del límite se ve
            // deshabilitado pero es tocable: avisa por qué.
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Enviar mensaje"
              accessibilityState={{ disabled: !canSend }}
              disabled={!canSend && !tooLongBlocked}
              hitSlop={COMPOSER_HIT_SLOP}
              onPress={() => void send()}
              style={[styles.send, !canSend && styles.disabled]}
            >
              <SendIcon color={colors.textStrong} size={16} strokeWidth={1.6} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {pickerTab !== null && (
        // Sin `custom`: en un MD el campo es texto plano y un emoji personalizado
        // se vería como `<:nombre:id>` (los canales usan el borrador con menciones).
        <ComposerPickerSheet
          onClose={() => setPickerTab(null)}
          onInsertEmoji={(emoji) => {
            setPickerTab(null);
            setDraft((current) => `${current}${emoji}`);
          }}
          onSendGif={(gif) => void sendGif(gif)}
          onTabChange={setPickerTab}
          recentEmojis={recentReactions}
          tab={pickerTab}
        />
      )}

      <Sheet
        title={`Acciones para ${name}`}
        visible={peerActions}
        onClose={() => setPeerActions(false)}
      >
        <DirectBlockActions
          userId={recipientId}
          actorId={user?.id}
          userName={name}
          block={block}
          hideUnknown
          showError={false}
        />
        <Pressable
          accessibilityRole="button"
          onPress={() => setPeerActions(false)}
          style={styles.action}
        >
          <Text style={styles.actionText}>Cancelar</Text>
        </Pressable>
      </Sheet>

      <Sheet
        title="Acciones del mensaje"
        visible={Boolean(selected)}
        onClose={() => setSelectedId(null)}
      >
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={styles.action}
          onPress={() => {
            if (selected) setReactionId(selected.messageId);
            setSelectedId(null);
          }}
        >
          <Text style={styles.actionText}>Reaccionar</Text>
        </Pressable>
        {selected && (selected.pinned ? Boolean(conversationId) : canPin) && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={styles.action}
            onPress={() => void togglePin(selected)}
          >
            <Text style={styles.actionText}>
              {selected.pinned ? "Desfijar mensaje" : "Fijar mensaje"}
            </Text>
          </Pressable>
        )}
        {selected && conversationId && canForwardMessage(selected) && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={styles.action}
            onPress={() => {
              setForwarding(selected);
              setSelectedId(null);
            }}
          >
            <Text style={styles.actionText}>Reenviar</Text>
          </Pressable>
        )}
        {selected?.authorId === user?.id && (
          <>
            {/* Un reenviado no se edita (como en Discord). */}
            {!selected?.forwarded && (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={styles.action}
                onPress={() => {
                  if (!selected) return;
                  setEditId(selected.messageId);
                  setEditDraft(selected.content);
                  setEditError(null);
                  setSelectedId(null);
                }}
              >
                <Text style={styles.actionText}>Editar</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              style={styles.action}
              onPress={() => selected && askDelete(selected)}
            >
              <Text style={styles.error}>Eliminar</Text>
            </Pressable>
          </>
        )}
      </Sheet>
      {forwarding && conversationId && (
        <ForwardMessageSheet
          message={forwarding}
          onClose={() => setForwarding(null)}
          onForwarded={(target) =>
            Alert.alert(
              "Mensaje reenviado",
              target.kind === "channel" ? `A #${target.channelName}.` : `A ${target.name}.`,
            )
          }
          origin={{ kind: "dm", conversationId }}
        />
      )}
      <Sheet
        title="Elegí una reacción"
        visible={Boolean(reacting)}
        onClose={() => setReactionId(null)}
      >
        <View style={styles.emojis}>
          {EMOJIS.map((emoji) => (
            <Pressable
              key={emoji}
              accessibilityRole="button"
              accessibilityLabel={`Reaccionar con ${customEmojisAsText(emoji)}`}
              disabled={busy}
              style={styles.emoji}
              onPress={() => reacting && void react(reacting.messageId, emoji)}
            >
              <ReactionEmoji emoji={emoji} size={26} textStyle={styles.emojiText} />
            </Pressable>
          ))}
        </View>
      </Sheet>
      <EditMessageSheet
        canSave={Boolean(editDraft.trim())}
        error={editError}
        onChange={setEditDraft}
        onClose={() => setEditId(null)}
        onSave={() => void saveEdit()}
        saving={busy}
        value={editDraft}
        visible={Boolean(editing)}
      />
      <PinnedMessagesSheet
        currentUserId={user?.id ?? null}
        error={pinsError}
        loading={pinsLoading}
        onClose={() => setPinsOpen(false)}
        onJump={jumpToMessage}
        onRetry={() => void openPins()}
        onUnpin={conversationId ? (messageId) => void unpinFromSheet(messageId) : undefined}
        pins={chat.pins ?? null}
        profiles={profiles}
        renderContent={(message) => replyExcerpt(message.content, profiles)}
        visible={pinsOpen}
      />
      <ReactionNotice message={reactionNotice.message} />
      </KeyboardAvoidingView>
    </View>
  );
}

function DirectMessageRow({
  message,
  name,
  avatarUrl,
  currentUserId,
  details,
  loadReactions,
  reactionAccess,
  notifyReaction,
  busy,
  onActions,
  onReact,
}: {
  message: Message;
  name: string;
  avatarUrl?: string | null;
  currentUserId?: string;
  details?: Record<string, string[]>;
  loadReactions: (id: string) => Promise<void>;
  reactionAccess: (emoji: string) => ReactionEmojiAccess;
  notifyReaction: (message: string) => void;
  busy: boolean;
  onActions: () => void;
  onReact: (emoji: string) => void;
}) {
  useEffect(() => {
    if (!message.deleted && message.reactionsCount > 0 && !details)
      void loadReactions(message.messageId).catch((caught) => notifyReaction(reactionErrorMessage(caught)));
  }, [
    message.messageId,
    message.reactionsCount,
    message.deleted,
    details,
    loadReactions,
    notifyReaction,
  ]);
  const own = message.authorId === currentUserId;
  const time = new Date(message.createdAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  // Como en la web: la burbuja de siempre, del lado de quien lo mandó, con la hora y
  // el texto en cursiva. Sin acciones (no se responde, reacciona ni abre el menú).
  if (message.deleted)
    return (
      <View style={[styles.messageRow, own && styles.messageRowOwn]}>
        {!own ? <Avatar id={message.authorId} name={name} uri={avatarUrl} size={32} /> : null}
        <View style={[styles.body, own && styles.bodyOwn]}>
          {!own ? <Text numberOfLines={1} style={styles.author}>{name}</Text> : null}
          <View style={[styles.bubble, own && styles.bubbleOwn]}>
            <Text style={[styles.deleted, own && styles.deletedOwn]}>
              Este mensaje fue eliminado.
            </Text>
            <Text style={[styles.time, own && styles.timeOwn]}>{time}</Text>
          </View>
        </View>
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Acciones del mensaje: ${customEmojisAsText(message.content)}`}
      accessibilityHint="Mantené presionado para ver las acciones"
      disabled={busy}
      onPress={onActions}
      onLongPress={onActions}
      style={[styles.messageRow, own && styles.messageRowOwn]}
    >
      {!own ? <Avatar id={message.authorId} name={name} uri={avatarUrl} size={32} /> : null}
      <View style={[styles.body, own && styles.bodyOwn]}>
        {!own ? <Text numberOfLines={1} style={styles.author}>{name}</Text> : null}
        <View style={[styles.bubble, own && styles.bubbleOwn]}>
          <ForwardedFrame forwarded={message.forwarded} light={own}>
            {(message.content.length > 0 || !message.attachments?.length) && (
              <MessageMarkdown
                content={message.content}
                renderText={(value, key) => (
                  <CustomEmojiText
                    key={key}
                    linkStyle={own ? styles.linkOwn : undefined}
                    value={value}
                  />
                )}
                selectable
                textStyle={[styles.content, own && styles.contentOwn]}
              />
            )}
            <MessageAttachments attachments={sentAttachments(message.attachments)} />
            <MessageEmbeds embeds={message.embeds} light={own} />
          </ForwardedFrame>
          <Text style={[styles.time, own && styles.timeOwn]}>
            {time}
            {message.edited ? " · editado" : ""}
            {message.pinned ? " · fijado" : ""}
          </Text>
          <View style={styles.reactions}>
          {Object.entries(details ?? {})
            .filter(([, ids]) => ids.length > 0)
            .map(([emoji, ids]) => {
              const mine = Boolean(
                currentUserId && ids.includes(currentUserId),
              );
              return (
                <Pressable
                  key={emoji}
                  accessibilityRole="button"
                  accessibilityLabel={`${mine ? "Quitar mi reacción" : "Reaccionar"} ${customEmojisAsText(emoji)}`}
                  accessibilityHint={!mine && reactionAccess(emoji) !== 'allowed' ? reactionEmojiAccessMessage(reactionAccess(emoji)) : undefined}
                  disabled={busy || (!mine && reactionAccess(emoji) !== 'allowed')}
                  onPress={() => onReact(emoji)}
                  style={[styles.reaction, mine && styles.myReaction]}
                >
                  <View style={{ width: 22, height: 22 }}>
                    <ReactionEmoji emoji={emoji} />
                    {!mine && reactionAccess(emoji) === 'premium' && (
                      <Text style={{ position: 'absolute', right: -3, bottom: -3 }}>🔒</Text>
                    )}
                  </View>
                  <Text style={styles.reactionText}>{ids.length}</Text>
                </Pressable>
              );
              })}
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, flexDirection: "row", backgroundColor: colors.panel },
  container: { flex: 1, backgroundColor: colors.background },
  intro: {
    alignItems: "center",
    gap: 8,
    paddingTop: 28,
    paddingBottom: 18,
    paddingHorizontal: 12,
  },
  introName: {
    color: colors.text,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: "600",
    marginTop: 6,
  },
  introText: {
    color: colors.textTertiary,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "500",
    textAlign: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.panelSunken,
  },
  back: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
  },
  backText: { color: colors.text, fontSize: 24, lineHeight: 26, marginTop: -2 },
  headerIdentity: { flex: 1 },
  callDisabled: { opacity: 0.4 },
  title: { color: colors.textStrong, fontSize: 15, lineHeight: 20, fontWeight: "600" },
  muted: { color: colors.textMuted, fontSize: 11, lineHeight: 14 },
  connection: { color: colors.green, fontSize: 11 },
  offline: { color: "#f2b14b" },
  connectionError: { color: "#f08d91", fontSize: 12, padding: spacing.md },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
    gap: spacing.md,
  },
  errorBar: {
    backgroundColor: "#24191d",
    padding: spacing.md,
    gap: spacing.sm,
  },
  error: { color: "#f08d91", fontSize: 13 },
  link: { color: colors.accent, fontWeight: "700", fontSize: 14 },
  list: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 16 },
  empty: {
    color: colors.textMuted,
    fontSize: 14,
    textAlign: "center",
    marginVertical: spacing.xl,
  },
  more: { alignItems: "center", padding: spacing.lg },
  messageRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  messageRowOwn: { justifyContent: "flex-end" },
  body: { maxWidth: "80%" },
  bodyOwn: { alignItems: "flex-end" },
  author: {
    color: colors.textSecondary,
    fontWeight: "600",
    fontSize: 12,
    lineHeight: 16,
    marginBottom: spacing.xs,
    marginLeft: spacing.xs,
  },
  bubble: {
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    gap: 4,
    backgroundColor: colors.panelElevated,
  },
  bubbleOwn: {
    backgroundColor: colors.accent,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 4,
  },
  time: { color: colors.textTertiary, fontSize: 9, lineHeight: 12, alignSelf: "flex-end" },
  timeOwn: { color: "rgba(255, 255, 255, 0.7)" },
  content: { color: colors.text, fontSize: 13, lineHeight: 19 },
  contentOwn: { color: colors.textStrong },
  linkOwn: { color: colors.textStrong },
  deleted: { color: colors.textMuted, fontStyle: "italic", fontSize: 13, lineHeight: 19 },
  // Sobre el violeta de la burbuja propia, el gris no se lee: el blanco suave de la hora.
  deletedOwn: { color: "rgba(255, 255, 255, 0.75)" },
  reactions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  reaction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.panelSunken,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  myReaction: { borderColor: colors.accent },
  reactionText: { color: colors.text, fontSize: 13 },
  // Sin fondo propio: sobre el fondo del chat solo se ve la píldora, con poco aire arriba.
  composer: {
    paddingHorizontal: 14,
    paddingTop: COMPOSER_EDGE_GAP,
  },
  gifDisabled: {
    opacity: 0.5,
  },
  // +, Emoji y Enviar: la misma caja que una línea del campo (ver composerLayout).
  attach: {
    width: COMPOSER_CONTROL_SIZE,
    height: COMPOSER_CONTROL_SIZE,
    borderRadius: COMPOSER_CONTROL_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.input,
  },
  // Una línea: botones centrados; cuando el texto crece, abajo junto a la última línea.
  inputPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: radius.full,
    paddingHorizontal: 6,
    paddingVertical: 6,
    backgroundColor: colors.panelElevated,
  },
  inputPillGrown: { alignItems: "flex-end" },
  input: { ...composerInputStyle, color: colors.text },
  send: {
    width: COMPOSER_CONTROL_SIZE,
    height: COMPOSER_CONTROL_SIZE,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: COMPOSER_CONTROL_SIZE / 2,
    backgroundColor: colors.accent,
  },
  disabled: { backgroundColor: colors.borderStrong },
  sendText: { color: "#fff", fontSize: 18 },
  blockNotice: {
    margin: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.panelElevated,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.lg,
    gap: spacing.md,
  },
  blockTitle: { color: colors.textStrong, fontSize: 16, fontWeight: "700" },
  blockDescription: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  lock: {
    color: colors.textMuted,
    padding: spacing.md,
    marginBottom: 16,
    fontSize: 20,
  },
  action: {
    padding: spacing.md,
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
  },
  actionText: { color: colors.text, fontSize: 15, fontWeight: "700" },
  emojis: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-around",
  },
  emoji: { padding: spacing.md },
  emojiText: { fontSize: 28 },
});
