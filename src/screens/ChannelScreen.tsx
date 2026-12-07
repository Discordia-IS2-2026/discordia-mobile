import { useReactionEmojis } from '../useReactionEmojis';
import { ReactionNotice, useReactionNotice } from '../components/ReactionNotice';
import type { ReactionEmojiAccess } from '@discordia/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { AccessibilityActionEvent, LayoutChangeEvent, ViewToken } from 'react-native';

import {
  activeMentionQuery,
  blockedWordsFromError,
  blockedWordsMessage,
  BOT_COMMAND_PREFIX,
  canForwardMessage,
  extractMentionedRoleIds,
  extractMentionedUserIds,
  filterBotCommands,
  filterMentionCandidates,
  filterRoleCandidates,
  findBotMember,
  getUserErrorMessage,
  isEveryoneMentionQuery,
  canManageMessages,
  customEmojisAsText,
  deletedMessageText,
  reactionErrorMessage,
  reactionEmojiAccessMessage,
  memberTimedOutMessage,
  myTimeoutBlockedAttemptNotice,
  memberTimeoutLabel,
  mentionLabel,
  mentionsUser,
  MUSIC_BOT_COMMANDS,
  parseCustomEmojiToken,
  pinErrorMessage,
  myTimeoutNotice,
  readCommandQuery,
  replyExcerpt,
  attachmentsLabel,
  reportMemberTimedOut,
  roleMentionLabel,
  serversApi,
  splitMessageContent,
  useAuth,
  useChannelRealtime,
  useMentionNotifications,
  formatChannelPlace,
  useChannelPlaces,
  useMyMemberTimeout,
  useServerMembers,
  useServerOrderRealtime,
  useServerPermissions,
  useServerRoles,
  useUserProfiles,
  useUnread,
} from '@discordia/core';
import type {
  BotCommand,
  Channel,
  Gif,
  MentionCandidate,
  Message,
  MessageAttachment,
  MessageReply,
  PendingMessage,
  PublicUser,
  RoleMentionCandidate,
  ServerSummary,
  ThreadChannel,
  UpdateThreadInput,
  VisibleChannel,
} from '@discordia/core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';

import { ACK_DEBOUNCE_MS, useAppActive } from '../appState';
import { Avatar, avatarColor } from '../components/Avatar';
import { ActionSheet } from '../components/ActionSheet';
import { CreatePollSheet } from '../components/CreatePollSheet';
import { EditMessageSheet, MESSAGE_MAX_LENGTH } from '../components/EditMessageSheet';
import { isMessageTooLong, MessageLengthCounter } from '../components/MessageLengthCounter';
import { MessageTooLongNotice, useTooLongNotice } from '../components/MessageTooLongNotice';
import { EmojiPicker } from '../components/EmojiPicker';
import {
  ComposerPickerSheet,
  rememberedComposerPickerTab,
} from '../components/ComposerPickerSheet';
import type { ComposerPickerTab } from '../components/ComposerPickerSheet';
import { PollCard } from '../components/PollCard';
import { PollVotersSheet } from '../components/PollVotersSheet';
import {
  AttachmentTray,
  MessageAttachments,
  pendingAttachments,
  sentAttachments,
} from '../components/MessageAttachments';
import { ReportSheet } from '../components/ReportSheet';
import { ForwardMessageSheet } from '../components/ForwardMessageSheet';
import { ForwardedFrame } from '../components/ForwardedFrame';
import { RenameThreadSheet } from '../components/RenameThreadSheet';
import { MessageThreadCard, ThreadNotice, placeThreadNotices } from '../components/ThreadNotices';
import type { ThreadNoticeEvent } from '../components/ThreadNotices';
import { ThreadsSheet } from '../components/ThreadsSheet';
import { PinnedMessagesSheet } from '../components/PinnedMessagesSheet';
import { PinNotice } from '../components/PinNotice';
import { NotificationBell } from '../components/NotificationBell';
import { ScreenBackButton } from '../components/ScreenBackButton';
import { ServerRailSlot } from '../components/ServerFrame';
import { ChannelOptionsSheet } from '../components/ChannelOptionsSheet';
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  EllipsisVerticalIcon,
  HashIcon,
  MessageSquareIcon,
  PinIcon,
  PlusIcon,
  PollIcon,
  SearchIcon,
  SendIcon,
  SmileIcon,
  UsersIcon,
} from '../components/icons';
import { CustomEmojiText, ReactionEmoji } from '../components/CustomEmoji';
import { MarkdownPreview } from '../components/MarkdownPreview';
import { MessageMarkdown } from '../components/MessageMarkdown';
import { MessageComponents } from '../components/MessageComponents';
import { MessageEmbeds } from '../components/MessageEmbeds';
import { usePremium } from '../premium/PremiumProvider';
import { useServers } from '../servers';
import {
  emptyMentionDraft,
  insertMentionIntoDraft,
  appendEmojiToDraft,
  mentionDraftFromContent,
  serializeMentionDraft,
  updateMentionDraft,
} from '../mentionDraft';
import type { MentionDraft } from '../mentionDraft';
import {
  COMPOSER_CONTROL_SIZE,
  COMPOSER_EDGE_GAP,
  COMPOSER_FONT_SIZE,
  COMPOSER_HIT_SLOP,
  COMPOSER_LINE_HEIGHT,
  composerInputStyle,
  fitPlaceholder,
  useComposerLayout,
} from '../composerLayout';
import { useNav } from '../navigation';
import {
  quickSuggestions,
  rememberEmojisInText,
  rememberReaction,
  useRecentReactions,
} from '../recentReactions';
import { colors, radius, spacing } from '../theme';
import { useKeyboardOpen } from '../useKeyboardOpen';
import { dayKey, startsDay } from '../messageDays';
import { DayDivider } from '../components/DayDivider';
import { TypingIndicator } from '../components/TypingIndicator';
import { CONNECTION_NOTICE_DELAY_MS, useDelayedFlag } from '../useDelayedFlag';
import { useVisibleChannels } from '../useVisibleChannels';
import { useAttachmentDraft } from '../useAttachmentDraft';

/** Mensaje sobre el que se abrió la hoja de reacciones (mantener presionado). */
interface MessageSheetTarget {
  messageId: string;
  authorName: string;
  authorId?: string;
  content: string;
  /** Está fijado: la hoja ofrece "Desfijar mensaje". */
  pinned?: boolean;
  /** Adjuntos (para la vista previa al reenviar). */
  attachments?: MessageAttachment[];
  /** Se puede reenviar (no es una encuesta ni un aviso del sistema). */
  forwardable?: boolean;
}

interface ChannelScreenProps {
  channel: Channel;
  server: ServerSummary;
  initialMessageId?: string;
  /** Canal padre cuando `channel` es un hilo. */
  parentChannel?: Channel;
}

/** Opción del autocompletado: un miembro, un rol (CA2) o `@everyone` (CA3). */
type MentionSuggestion =
  | { kind: 'user'; candidate: MentionCandidate }
  | { kind: 'role'; candidate: RoleMentionCandidate }
  | { kind: 'everyone' };

/** La cita de una fila: el mensaje confirmado o el envío pendiente que responde. */
const replyOf = (row: Message | PendingMessage): MessageReply | null =>
  'replyTo' in row && row.replyTo
    ? 'reply' in row.replyTo
      ? row.replyTo.reply
      : row.replyTo
    : null;

/** Lo que muestra la cita de una respuesta. */
interface ReplyPreviewData {
  authorName: string;
  text: string;
  deleted: boolean;
  /** El original no tiene texto: `text` es "GIF" / "Archivo adjunto" y va en cursiva. */
  attachmentOnly?: boolean;
}

/** Entre avisos de "estás aislado" seguidos (toques repetidos sobre la barra). */
export const BLOCKED_ALERT_THROTTLE_MS = 1500;

function MessageRow({
  message,
  currentUserId,
  authorName,
  avatarLetter,
  avatarUrl,
  isPending,
  mentionedUsers,
  roleNames,
  reactionDetail,
  onLoadReactions,
  reactionAccess,
  notifyReaction,
  onToggleReaction,
  onOpenReactions,
  onRetry,
  onDiscard,
  canRetry,
  focused,
  onLayout,
  reactionsLocked = null,
  replyPreview = null,
  onPressReply,
  onVotePoll,
  onEndPoll,
  onShowPollVoters,
  acceptedAnswer = false,
}: {
  message: Message | PendingMessage;
  currentUserId: string | null;
  authorName: string;
  avatarLetter: string;
  avatarUrl: string | null;
  isPending: boolean;
  mentionedUsers: Record<string, PublicUser>;
  roleNames: Record<string, string>;
  /** Desglose por emoji de las reacciones observadas para este mensaje. */
  reactionDetail: Record<string, string[]> | undefined;
  onLoadReactions: (messageId: string) => Promise<void>;
  reactionAccess: (emoji: string) => ReactionEmojiAccess;
  notifyReaction: (message: string) => void;
  onToggleReaction: (messageId: string, emoji: string) => Promise<boolean>;
  onOpenReactions: (target: MessageSheetTarget) => void;
  onRetry: () => void;
  onDiscard: () => void;
  canRetry: boolean;
  focused?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
  /** Aislado temporalmente: el cartel; no puede sumar reacciones (sí quitar las suyas). */
  reactionsLocked?: string | null;
  /** Cita del mensaje al que responde (arriba del nombre). */
  replyPreview?: ReplyPreviewData | null;
  /** Ir al mensaje citado. */
  onPressReply?: () => void;
  /** Encuestas: votar (answerIds [] quita el voto), terminar y ver votantes. */
  onVotePoll?: (messageId: string, answerIds: number[]) => Promise<void>;
  onEndPoll?: (messageId: string) => Promise<void>;
  onShowPollVoters?: (messageId: string) => void;
  /** Respuesta destacada del hilo resuelto (estilo Stack Overflow): queda en verde. */
  acceptedAnswer?: boolean;
}) {
  const messageId = 'messageId' in message ? message.messageId : null;
  const isDeleted = 'deleted' in message && message.deleted;
  const canReact = Boolean(messageId) && !isPending && !isDeleted;
  const detailEntries = Object.entries(reactionDetail ?? {}).filter(
    ([, users]) => users.length > 0,
  );
  // Si el backend dice que hay reacciones pero todavía no tenemos el desglose,
  // las pedimos una sola vez (mismo criterio que la web).
  const hasUnloadedReactions = Boolean(
    messageId &&
    'reactionsCount' in message &&
    message.reactionsCount > 0 &&
    detailEntries.length === 0,
  );
  const requestedRef = useRef(false);

  useEffect(() => {
    if (
      !canReact ||
      !hasUnloadedReactions ||
      !messageId ||
      requestedRef.current
    )
      return;
    requestedRef.current = true;
    onLoadReactions(messageId).catch((caught: unknown) => {
      notifyReaction(reactionErrorMessage(caught));
    });
  }, [canReact, hasUnloadedReactions, messageId, onLoadReactions, notifyReaction]);

  const isOwn = 'authorId' in message && message.authorId === currentUserId;
  // Como la web: en los mensajes propios (también los que se están enviando) el autor es "Tú".
  const isMine = isPending || isOwn;
  const content = message.content ?? '';
  // Enviado: los del servidor; pendiente: lo elegido, con su vista previa local.
  const rowAttachments =
    'messageId' in message
      ? sentAttachments(message.attachments)
      : pendingAttachments(
          (message as PendingMessage).attachments,
          (message as PendingMessage).gif,
        );
  const authorId = 'authorId' in message ? message.authorId : undefined;
  // Los mensajes pendientes todavía no traen la metadata validada por el backend:
  // extraemos los tokens del contenido para renderizar los nombres ya en el envío
  // optimista (en vez de mostrar el UUID crudo hasta que confirme el servidor).
  const mentionIds =
    'mentions' in message ? message.mentions : extractMentionedUserIds(content);
  const mentionedRoleIds =
    'mentionedRoles' in message
      ? message.mentionedRoles
      : extractMentionedRoleIds(content);
  const mentionsEveryone =
    'mentionsEveryone' in message ? message.mentionsEveryone : false;
  const mentionsMe = mentionsUser(content, mentionIds, authorId, currentUserId);
  const failed = 'status' in message && message.status === 'failed';
  // Rechazado por el filtro de palabras prohibidas del servidor: reintentar el
  // mismo texto volvería a fallar, así que se informa el motivo y se descarta.
  const blockedReason =
    failed && 'blocked' in message && message.blocked
      ? (message.error ?? 'El mensaje tiene palabras prohibidas en este servidor.')
      : null;

  const openReactions = () => {
    if (!messageId) return;
    onOpenReactions({
      messageId,
      authorName,
      authorId,
      content,
      pinned: 'pinned' in message && message.pinned === true,
      ...('messageId' in message
        ? { attachments: message.attachments, forwardable: canForwardMessage(message) }
        : {}),
    });
  };


  return (
    <Pressable
      accessibilityHint={
        canReact ? 'Mantené presionado para reaccionar' : undefined
      }
      delayLongPress={350}
      onLongPress={canReact ? openReactions : undefined}
      onLayout={onLayout}
      style={[
        styles.row,
        mentionsMe && styles.rowMentioned,
        acceptedAnswer && !isDeleted && styles.rowAccepted,
        focused && styles.rowFocused,
      ]}
    >
      <Avatar
        id={authorId}
        name={authorName || avatarLetter || '?'}
        size={32}
        uri={avatarUrl}
      />
      <View style={styles.messageBody}>
        {replyPreview && (
          <Pressable
            accessibilityLabel={
              replyPreview.deleted
                ? 'Responde a un mensaje eliminado'
                : `Responde a ${replyPreview.authorName}: ${replyPreview.text}`
            }
            accessibilityRole="button"
            disabled={!onPressReply || replyPreview.deleted}
            onPress={onPressReply}
            style={styles.replyPreview}
          >
            <Text style={styles.replyGlyph}>↱</Text>
            <Text numberOfLines={1} style={styles.replyText}>
              {replyPreview.deleted ? (
                <Text style={styles.replyDeleted}>Mensaje original eliminado</Text>
              ) : (
                <>
                  <Text style={styles.replyAuthor}>@{replyPreview.authorName} </Text>
                  {replyPreview.attachmentOnly ? (
                    <Text style={styles.replyDeleted}>{replyPreview.text}</Text>
                  ) : (
                    replyPreview.text
                  )}
                </>
              )}
            </Text>
          </Pressable>
        )}
        <View style={styles.messageHeader}>
          {(isMine || 'authorId' in message) && (
            <Text
              numberOfLines={1}
              style={[
                styles.author,
                isMine ? styles.authorOwn : { color: avatarColor(authorName || '?') },
              ]}
            >
              {isMine ? 'Tú' : authorName}
            </Text>
          )}
          {'createdAt' in message && message.createdAt && (
            <Text style={styles.timestamp}>
              {new Date(message.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>
          )}
          {/* Un eliminado no lleva marcas (editado, fijado), como en la web. */}
          {!isDeleted && 'edited' in message && message.edited && (
            <Text style={styles.timestamp}>(editado)</Text>
          )}
          {!isDeleted && 'pinned' in message && message.pinned && (
            <View accessibilityLabel="Mensaje fijado" style={styles.pinnedMark}>
              <PinIcon color={colors.textTertiary} size={11} strokeWidth={1.6} />
              <Text style={styles.timestamp}>Fijado</Text>
            </View>
          )}
          {acceptedAnswer && !isDeleted && (
            <View accessibilityLabel="Respuesta aceptada" style={styles.acceptedMark}>
              <CheckIcon color={colors.green} size={11} strokeWidth={2} />
              <Text style={styles.acceptedMarkText}>Respuesta aceptada</Text>
            </View>
          )}
        </View>
        {isDeleted ? (
          // Avatar, nombre y hora como cualquier mensaje; el texto, en cursiva (como la web).
          <Text style={styles.deletedText}>
            {deletedMessageText({ byModerator: 'byModerator' in message && message.byModerator })}
          </Text>
        ) : 'poll' in message && message.poll && messageId ? (
          <PollCard
            currentUserId={currentUserId}
            disabledReason={reactionsLocked}
            isAuthor={isOwn}
            onEnd={onEndPoll ? () => onEndPoll(messageId) : undefined}
            onShowVoters={onShowPollVoters ? () => onShowPollVoters(messageId) : undefined}
            onVote={onVotePoll ? (answerIds) => onVotePoll(messageId, answerIds) : undefined}
            poll={message.poll}
          />
        ) : (
        <ForwardedFrame forwarded={'forwarded' in message ? message.forwarded : undefined}>
        {(content.length > 0 || rowAttachments.length === 0) && (
        <MessageMarkdown
          content={content}
          renderText={(value, key) =>
            splitMessageContent(
              value,
              mentionIds,
              authorId,
              mentionedRoleIds,
              mentionsEveryone,
            ).map((segment, index) => {
              if (segment.type === 'mention') {
                return (
                  <Text
                    key={`${key}-mention-${index}`}
                    style={[
                      styles.mention,
                      segment.userId === currentUserId && styles.mentionOwn,
                    ]}
                  >
                    @{mentionLabel(segment.userId, mentionedUsers)}
                  </Text>
                );
              }
              if (segment.type === 'role') {
                return (
                  <Text key={`${key}-role-${index}`} style={styles.mentionRole}>
                    @{roleMentionLabel(segment.roleId, roleNames)}
                  </Text>
                );
              }
              if (segment.type === 'everyone') {
                return (
                  <Text key={`${key}-everyone-${index}`} style={styles.mentionEveryone}>
                    @everyone
                  </Text>
                );
              }
              return <CustomEmojiText key={`${key}-text-${index}`} value={segment.value} />;
            })
          }
          textStyle={[
            styles.content,
            mentionsMe && styles.contentMentioned,
            failed && styles.contentFailed,
          ]}
        />
        )}
        <MessageAttachments attachments={rowAttachments} pending={isPending} />
        <MessageEmbeds embeds={'embeds' in message ? message.embeds : undefined} />
        {'channelId' in message && messageId && (
          <MessageComponents
            channelId={message.channelId}
            components={'components' in message ? message.components : undefined}
            disabledReason={reactionsLocked}
            messageId={messageId}
          />
        )}
        </ForwardedFrame>
        )}
        {!isDeleted && detailEntries.length > 0 && (
          <View style={styles.reactionsRow}>
            {detailEntries.map(([emoji, users]) => {
              const mine = Boolean(
                currentUserId && users.includes(currentUserId),
              );
              const permission = reactionAccess(emoji);
              const locked = !mine && (Boolean(reactionsLocked) || permission !== 'allowed');
              return (
                <Pressable
                  accessibilityHint={locked ? (reactionsLocked ?? reactionEmojiAccessMessage(permission)) : undefined}
                  accessibilityLabel={`${mine ? 'Quitar' : 'Agregar'} reacción ${customEmojisAsText(emoji)}, ${users.length}`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: locked }}
                  disabled={locked}
                  key={emoji}
                  onPress={() => {
                    if (messageId) void onToggleReaction(messageId, emoji);
                  }}
                  style={({ pressed }) => [
                    styles.reactionChip,
                    mine && styles.reactionChipMine,
                    pressed && styles.reactionChipPressed,
                    locked && styles.reactionChipLocked,
                  ]}
                >
                  <View style={{ width: 22, height: 22 }}>
                    <ReactionEmoji emoji={emoji} textStyle={styles.reactionEmoji} />
                    {!mine && permission === 'premium' && (
                      <Text style={{ position: 'absolute', right: -3, bottom: -3 }}>🔒</Text>
                    )}
                  </View>
                  <Text
                    style={[
                      styles.reactionCount,
                      mine && styles.reactionCountMine,
                    ]}
                  >
                    {users.length}
                  </Text>
                </Pressable>
              );
            })}
            {canReact && !reactionsLocked && (
              <Pressable
                accessibilityLabel="Agregar reacción"
                accessibilityRole="button"
                onPress={openReactions}
                style={({ pressed }) => [
                  styles.reactionChip,
                  styles.addReactionChip,
                  pressed && styles.reactionChipPressed,
                ]}
              >
                <Text style={styles.addReactionText}>＋</Text>
              </Pressable>
            )}
          </View>
        )}
        {blockedReason && (
          <View style={styles.reactionsErrorRow}>
            <Text style={styles.reactionsErrorText}>{blockedReason}</Text>
            <Pressable
              accessibilityLabel="Descartar mensaje no enviado"
              accessibilityRole="button"
              onPress={onDiscard}
            >
              <Text style={styles.retry}>Descartar</Text>
            </Pressable>
          </View>
        )}
        {failed && !blockedReason && (
          <Pressable
            disabled={!canRetry}
            accessibilityState={{ disabled: !canRetry }}
            onPress={onRetry}
          >
            <Text style={styles.retry}>Reintentar envío</Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

function fullAuthorName(
  authorId: string,
  currentUserId: string | null,
  profileName: string | undefined,
): string {
  if (profileName) return profileName;
  if (currentUserId && authorId === currentUserId) return 'Tú';
  return 'Usuario desconocido';
}

/** Día local de una fila: el de su fecha; un pendiente (sin fecha todavía) va en hoy. */
function rowDay(row: Message | PendingMessage | undefined): string {
  if (!row) return '';
  return dayKey('createdAt' in row ? row.createdAt : null);
}

function initialsFor(name: string | undefined, fallback: string): string {
  if (!name) return fallback.slice(0, 1).toUpperCase();
  const trimmed = name.trim();
  if (!trimmed) return fallback.slice(0, 1).toUpperCase();
  return trimmed.slice(0, 1).toUpperCase();
}

export function ChannelScreen({ channel, server, initialMessageId, parentChannel }: ChannelScreenProps) {
  const access = useVisibleChannels(server.id);
  const { user } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const isThread = channel.type === 'THREAD';
  const visibleChannel =
    access.channels.find((item) => item.id === channel.id) ??
    (isThread && access.verified && !access.error ? (channel as VisibleChannel) : undefined);
  const goBack = useCallback(() => {
    if (parentChannel) go({ name: 'channel', channel: parentChannel, server });
    else go({ name: 'server', server });
  }, [go, server, parentChannel]);

  useEffect(() => {
    if (access.verified && !visibleChannel) {
      goBack();
    }
  }, [access.verified, visibleChannel, goBack]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        goBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [goBack]);

  // Never mount history for a route object alone (including notification links).
  // During a transient refresh, keep the mounted editor and its draft intact.
  if (!access.verified || !visibleChannel) {
    return (
      <View style={styles.shell}>
        <ServerRailSlot serverId={server.id} />
        <View
          style={[
            styles.container,
            {
              paddingTop: insets.top,
              paddingBottom: insets.bottom,
              paddingLeft: insets.left,
              paddingRight: insets.right,
            },
          ]}
        >
          <ScreenBackButton onPress={goBack} />
          <View style={styles.accessState}>
            {access.error ? (
              <>
                <Text accessibilityRole="alert" style={styles.accessError}>
                  {access.error}
                </Text>
                {!access.verified && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void access.refresh(true)}
                    style={({ pressed }) => [
                      styles.accessRetryButton,
                      pressed && styles.accessRetryButtonPressed,
                    ]}
                  >
                    <Text style={styles.accessRetryText}>Reintentar comprobación</Text>
                  </Pressable>
                )}
              </>
            ) : (
              <>
                <ActivityIndicator
                  accessibilityLabel="Cargando canal"
                  color={colors.accent}
                  size="large"
                />
                <Text style={styles.accessLoadingText}>Cargando canal...</Text>
              </>
            )}
          </View>
        </View>
      </View>
    );
  }
  return (
    <AuthorizedChannelScreen
      key={`${user?.id}:${server.id}:${channel.id}`}
      channel={visibleChannel}
      server={server}
      access={access}
      initialMessageId={initialMessageId}
      parentChannel={parentChannel}
    />
  );
}

function AuthorizedChannelScreen({
  channel,
  server,
  access,
  initialMessageId,
  parentChannel,
}: {
  channel: VisibleChannel;
  server: ServerSummary;
  access: ReturnType<typeof useVisibleChannels>;
  initialMessageId?: string;
  parentChannel?: Channel;
}) {
  const { user } = useAuth();
  const { go } = useNav();
  const insets = useSafeAreaInsets();
  const keyboardOpen = useKeyboardOpen();
  const reactionEmojis = useReactionEmojis(server.id);
  const reactionNotice = useReactionNotice(`${user?.id}:${channel.id}`);
  const pendingReactions = useRef(new Set<string>());
  const [draft, setDraft] = useState<MentionDraft>(emptyMentionDraft);
  // Una línea de alto y botones centrados hasta que el texto crece (ver composerLayout).
  const composerLayout = useComposerLayout(draft.text.length === 0);
  const sentDrafts = useRef(new Map<string, MentionDraft>());
  const [deniedRevision, setDeniedRevision] = useState<number | null>(null);
  const deniedRevisionRef = useRef<number | null>(null);
  const [readDenied, setReadDenied] = useState(false);
  const sendDenied =
    deniedRevision !== null && access.revision <= deniedRevision;
  // Los canales de voz también tienen chat de texto (como en Discord).
  const hasSendPermission = channel.effectivePermissions?.includes('SEND_MESSAGES') === true;
  // Aislamiento temporal propio: lo decide servers; se recarga solo al vencer, con el
  // evento del socket y con el 403 member_timed_out de messaging.
  const myTimeout = useMyMemberTimeout(server.id);
  const timeoutUntil = myTimeout.isTimedOut ? myTimeout.timedOutUntil : null;
  const timeoutNotice = timeoutUntil ? myTimeoutNotice(timeoutUntil) : null;
  // Barra de mensajes del aislado: el texto con la hora va en el placeholder (amarillo).
  // Barra de mensajes del aislado: una sola línea corta ("Aislado hasta las 02:05"); el
  // texto completo va en el Alert al tocarla y en el accessibilityHint.
  const timeoutBlocked = timeoutUntil !== null;
  const composerTimeoutShortNotice = timeoutUntil ? memberTimeoutLabel(timeoutUntil) : null;
  const timeoutBlockedText = timeoutUntil ? myTimeoutBlockedAttemptNotice(timeoutUntil) : null;
  // Tocar la barra, Enviar, Regalo o Emoji explica por qué no puede escribir. Throttle
  // corto: varios toques seguidos no apilan avisos.
  const lastBlockedAlertRef = useRef(0);
  const alertTimeoutBlocked = () => {
    if (!timeoutUntil) return;
    const now = Date.now();
    if (now - lastBlockedAlertRef.current < BLOCKED_ALERT_THROTTLE_MS) return;
    lastBlockedAlertRef.current = now;
    Alert.alert('Estás aislado', myTimeoutBlockedAttemptNotice(timeoutUntil));
  };
  const isThread = Boolean(parentChannel);
  const [threads, setThreads] = useState<ThreadChannel[]>([]);
  const [threadsOpen, setThreadsOpen] = useState(false);
  // Mantener apretado el nombre o tocar la flechita (en un canal, no en un hilo): las
  // opciones del canal, la misma hoja que mantener apretado el canal en la lista.
  const [isChannelOptionsOpen, setIsChannelOptionsOpen] = useState(false);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [creatingThread, setCreatingThread] = useState(false);
  const activeThreadCount = threads.filter((thread) => !thread.archived).length;
  const [threadArchived, setThreadArchived] = useState(Boolean(channel.archived));
  // Datos vivos del hilo abierto: nombre, permisos y renombres (para los avisos).
  const [threadDetail, setThreadDetail] = useState<ThreadChannel | null>(null);
  const threadName = threadDetail?.name ?? channel.name;
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameSaving, setRenameSaving] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  // Igual que el backend: renombrar y archivar es solo de quien inició el hilo
  // (ni el owner del servidor ni un administrador pueden hacerlo por él).
  const canManageThread = isThread && Boolean(user && channel.ownerId === user.id);
  // Hilo resuelto (estilo Stack Overflow): lo marca quien lo inició y puede
  // destacar el mensaje que lo resolvió (destacarlo también lo deja resuelto).
  const threadResolved = Boolean(threadDetail?.resolved ?? channel.resolved);
  const acceptedMessageId =
    (threadDetail ? threadDetail.acceptedMessageId : channel.acceptedMessageId) ?? null;
  const updateThreadResolution = async (input: UpdateThreadInput, failure: string) => {
    if (!isThread || !canManageThread) return;
    try {
      setThreadDetail(await serversApi.updateThread(server.id, channel.id, input));
    } catch (caught) {
      Alert.alert(failure, getUserErrorMessage(caught, 'Intentá de nuevo en unos segundos.'));
    }
  };
  const toggleThreadArchived = async () => {
    if (!isThread || !canManageThread) return;
    try {
      const updated = await serversApi.updateThread(server.id, channel.id, {
        archived: !threadArchived,
      });
      setThreadDetail(updated);
      setThreadArchived(updated.archived);
      void access.refresh(true);
      if (updated.archived && parentChannel)
        go({ name: 'channel', channel: parentChannel, server });
    } catch (caught) {
      Alert.alert(
        'No se pudo archivar el hilo',
        getUserErrorMessage(caught, 'Intentá de nuevo en unos segundos.'),
      );
    }
  };
  const renameThread = async (name: string) => {
    if (!isThread || !canManageThread || renameSaving) return;
    setRenameSaving(true);
    setRenameError(null);
    try {
      setThreadDetail(await serversApi.updateThread(server.id, channel.id, { name }));
      setRenameOpen(false);
    } catch (caught) {
      setRenameError(getUserErrorMessage(caught, 'No se pudo renombrar el hilo.'));
    } finally {
      setRenameSaving(false);
    }
  };
  const openThreadMenu = () =>
    Alert.alert(threadName, undefined, [
      {
        text: 'Renombrar hilo',
        onPress: () => {
          setRenameError(null);
          setRenameOpen(true);
        },
      },
      {
        text: threadResolved ? 'Reabrir hilo' : 'Marcar como resuelto',
        onPress: () =>
          void updateThreadResolution(
            { resolved: !threadResolved },
            threadResolved ? 'No se pudo reabrir el hilo' : 'No se pudo resolver el hilo',
          ),
      },
      {
        text: threadArchived ? 'Desarchivar hilo' : 'Archivar hilo',
        onPress: () =>
          Alert.alert(
            threadArchived ? 'Desarchivar hilo' : 'Archivar hilo',
            threadArchived
              ? 'El hilo vuelve a aceptar mensajes de todos los miembros.'
              : 'El hilo quedará de solo lectura para los demás miembros.',
            [
              { text: 'Cancelar', style: 'cancel' },
              {
                text: threadArchived ? 'Desarchivar' : 'Archivar',
                onPress: () => void toggleThreadArchived(),
              },
            ],
          ),
      },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  // servers publica server.order.updated al crear, renombrar, archivar o borrar
  // un hilo: se recargan los hilos del canal (o el hilo abierto) en silencio.
  const [threadsRevision, setThreadsRevision] = useState(0);
  useServerOrderRealtime(
    server.id,
    () => setThreadsRevision((current) => current + 1),
    channel.type !== 'VOICE',
  );
  const loadThreads = useCallback(
    async (silent = false) => {
      if (channel.type !== 'TEXT') return;
      if (!silent) {
        setThreadsLoading(true);
        setThreadsError(null);
      }
      try {
        setThreads(await serversApi.listThreads(server.id, channel.id, true));
        setThreadsError(null);
      } catch (caught) {
        if (!silent)
          setThreadsError(
            getUserErrorMessage(caught, 'No pudimos cargar los hilos del canal.'),
          );
      } finally {
        if (!silent) setThreadsLoading(false);
      }
    },
    [channel.id, channel.type, server.id],
  );
  const threadsLoaded = useRef(false);
  useEffect(() => {
    if (channel.type !== 'TEXT') return;
    void loadThreads(threadsLoaded.current);
    threadsLoaded.current = true;
  }, [channel.type, loadThreads, threadsRevision]);
  useEffect(() => {
    if (!isThread) return;
    let cancelled = false;
    serversApi
      .getThread(server.id, channel.id)
      .then((loaded) => {
        if (cancelled) return;
        setThreadDetail(loaded);
        setThreadArchived(loaded.archived);
      })
      .catch(() => {
        /* Sin detalle se sigue mostrando el hilo de la ruta; el acceso lo decide useVisibleChannels. */
      });
    return () => {
      cancelled = true;
    };
  }, [channel.id, isThread, server.id, threadsRevision]);
  const sendingAllowed =
    hasSendPermission &&
    timeoutNotice === null &&
    !sendDenied &&
    !readDenied &&
    !access.refreshing &&
    !access.error;
  const {
    messages,
    pending,
    isLoading,
    error,
    isLoadingOlder,
    olderError,
    hasMore,
    isConnected,
    connectionError,
    send,
    retry,
    discard,
    reload,
    loadOlder,
    reactionDetails,
    toggleReaction,
    loadReactions,
    createPoll,
    votePoll,
    endPoll,
    lastMessageId,
    typingUserIds,
    notifyTyping,
    pins,
    loadPins,
    pin,
    unpin,
    edit,
    remove,
  } = useChannelRealtime(readDenied ? undefined : channel.id, {
    initialMessageId,
    canSend: sendingAllowed,
    permissionsRevision: access.revision,
    onMemberTimedOut: (until) => reportMemberTimedOut(server.id, until),
    onReadForbidden: () => {
      setReadDenied(true);
      void access.refresh(true);
      go({ name: 'server', server });
    },
    onSendForbidden: (content) => {
      deniedRevisionRef.current = access.revision;
      setDeniedRevision(access.revision);
      const rejected = sentDrafts.current.get(content) ?? {
        text: content,
        mentions: [],
      };
      setDraft((current) => {
        if (!current.text) return rejected;
        const offset = rejected.text.length + 1;
        return {
          text: `${rejected.text}\n${current.text}`,
          mentions: [
            ...rejected.mentions,
            ...current.mentions.map((item) => ({
              ...item,
              start: item.start + offset,
              end: item.end + offset,
            })),
          ],
        };
      });
      void access.refresh(true);
    },
  });
  const { markChannelRead, setActiveChannel } = useUnread();
  const isAppActive = useAppActive();
  const readMessageId = initialMessageId
    ? (messages.some((message) => message.messageId === initialMessageId) ? initialMessageId : null)
    : lastMessageId;

  // Mientras está abierto, el canal no se muestra como sin leer y su actividad
  // en vivo no lo marca (con la app en primer plano): lo marca leído el ack.
  useEffect(() => {
    setActiveChannel(channel.id);
    return () => setActiveChannel(null);
  }, [channel.id, setActiveChannel]);

  // Desde búsqueda se confirma solo el resultado, no los mensajes posteriores.
  useEffect(() => {
    if (!readMessageId || !isAppActive) return;
    const timer = setTimeout(
      () => markChannelRead(channel.id, readMessageId),
      ACK_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [channel.id, readMessageId, isAppActive, markChannelRead]);

  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<TextInput>(null);
  const [reactionTarget, setReactionTarget] = useState<MessageSheetTarget | null>(null);
  const [reportingMessage, setReportingMessage] = useState<MessageSheetTarget | null>(null);
  const [forwardingMessage, setForwardingMessage] = useState<MessageSheetTarget | null>(null);
  // Edición de un mensaje propio: si lo borran mientras tanto, la hoja se cierra.
  const [editId, setEditId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<MentionDraft>(emptyMentionDraft);
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  // Responder (como Discord): el mensaje elegido y si se menciona a su autor.
  const [replying, setReplying] = useState<{
    messageId: string;
    mentionReplied: boolean;
  } | null>(null);
  // Resaltado breve del original al que se saltó desde una cita.
  const [flashId, setFlashId] = useState<string | null>(null);
  useEffect(() => {
    if (!flashId) return;
    const timer = setTimeout(() => setFlashId(null), 1600);
    return () => clearTimeout(timer);
  }, [flashId]);
  const canReportTarget = Boolean(
    reactionTarget?.authorId && user && reactionTarget.authorId !== user.id,
  );
  const [isReactionPickerOpen, setIsReactionPickerOpen] = useState(false);
  const recentReactions = useRecentReactions();
  const wireContent = serializeMentionDraft(draft).trim();
  const attachmentDraft = useAttachmentDraft();
  const hasAttachments = attachmentDraft.attachments.length > 0;
  // Mientras carga el historial también se puede enviar: el core lo encola y lo
  // manda al terminar (useChannelConversation). Con adjuntos el texto puede ir vacío.
  // CA4: más de 2000 no se envía (y el contador lo indica); no se corta el texto.
  const tooLong = isMessageTooLong(wireContent.length);
  // Hay algo para mandar (texto o un adjunto): como en la web, recién ahí aparece Enviar.
  const hasContent = wireContent.length > 0 || hasAttachments;
  const canSend = hasContent && !tooLong && sendingAllowed && !error;
  // Pasado del máximo, Enviar se ve deshabilitado pero avisa por qué (CA4). Aislado,
  // el aviso que corresponde es el del aislamiento, que tiene prioridad.
  const tooLongBlocked = tooLong && sendingAllowed && !timeoutBlocked;
  const tooLongNotice = useTooLongNotice(tooLongBlocked);
  const canSendNow = () =>
    sendingAllowed &&
    access.isReady() &&
    (deniedRevisionRef.current === null ||
      access.revision > deniedRevisionRef.current) &&
    !error;
  const showReconnecting = useDelayedFlag(!isConnected, CONNECTION_NOTICE_DELAY_MS);

  // Al cambiar de canal no queremos arrastrar la hoja de reacciones abierta.
  useEffect(() => {
    setReactionTarget(null);
    setReportingMessage(null);
    setIsReactionPickerOpen(false);
    setEditId(null);
  }, [channel.id]);

  const handleToggleReaction = async (
    messageId: string,
    emoji: string,
  ): Promise<boolean> => {
    const key = `${messageId}:${emoji}`;
    if (pendingReactions.current.has(key)) return false;
    const mine = Boolean(user && reactionDetails[messageId]?.[emoji]?.includes(user.id));
    const permission = reactionEmojis.access(emoji);
    if (!mine && permission !== 'allowed') {
      reactionNotice.show(reactionEmojiAccessMessage(permission));
      return false;
    }
    pendingReactions.current.add(key);
    try {
      await toggleReaction(messageId, emoji);
      if (!mine) rememberReaction(emoji);
      return true;
    } catch (caught) {
      reactionEmojis.reject(emoji, caught);
      setReactionTarget(null);
      setIsReactionPickerOpen(false);
      reactionNotice.show(memberTimedOutMessage(caught) ?? reactionErrorMessage(caught));
      return false;
    } finally {
      pendingReactions.current.delete(key);
    }
  };

  const openReactions = (target: MessageSheetTarget) => {
    Keyboard.dismiss();
    setReactionTarget(target);
    setIsReactionPickerOpen(false);
  };

  const closeReactions = () => {
    setIsReactionPickerOpen(false);
    setReactionTarget(null);
  };

  const selectReaction = async (emoji: string) => {
    if (!reactionTarget) return;
    const ok = await handleToggleReaction(reactionTarget.messageId, emoji);
    if (ok) closeReactions();
  };

  // Fijados (como en Discord): los ve cualquiera que lee el canal; fijar y desfijar
  // requiere PIN_MESSAGES (servers lo calcula por canal; un aislado no lo tiene).
  const supportsPins = channel.type === 'TEXT' || channel.type === 'THREAD';
  const canPin =
    supportsPins &&
    !timeoutNotice &&
    (threadDetail?.effectivePermissions ?? channel.effectivePermissions)?.includes(
      'PIN_MESSAGES',
    ) === true;
  const [pinsOpen, setPinsOpen] = useState(false);
  const [pinsLoading, setPinsLoading] = useState(false);
  const [pinsError, setPinsError] = useState<string | null>(null);
  const openPins = async () => {
    setPinsOpen(true);
    setPinsLoading(true);
    setPinsError(null);
    try {
      await loadPins();
    } catch (caught) {
      setPinsError(pinErrorMessage(caught, 'No se pudieron cargar los mensajes fijados.'));
    } finally {
      setPinsLoading(false);
    }
  };
  const togglePin = async (target: MessageSheetTarget) => {
    closeReactions();
    try {
      if (target.pinned) await unpin(target.messageId);
      else await pin(target.messageId);
    } catch (caught) {
      Alert.alert(
        target.pinned ? 'No se pudo desfijar el mensaje' : 'No se pudo fijar el mensaje',
        pinErrorMessage(caught, 'Intentá de nuevo en unos segundos.'),
      );
    }
  };
  const removeNotice = async (messageId: string) => {
    try {
      await remove(messageId);
    } catch (caught) {
      Alert.alert(
        'No se pudo eliminar el aviso',
        getUserErrorMessage(caught, 'Intentá de nuevo en unos segundos.'),
      );
    }
  };
  const unpinFromSheet = async (messageId: string) => {
    setPinsError(null);
    try {
      await unpin(messageId);
    } catch (caught) {
      setPinsError(pinErrorMessage(caught, 'No se pudo desfijar el mensaje.'));
    }
  };

  /** Crea un hilo a partir del mensaje elegido y lo abre. */
  const createThreadFromMessage = async (target: MessageSheetTarget) => {
    if (channel.type !== 'TEXT' || creatingThread) return;
    setCreatingThread(true);
    try {
      // Arranca con un nombre genérico que después se puede renombrar.
      const created = await serversApi.createThread(server.id, channel.id, {
        name: 'Nuevo hilo',
        sourceMessageId: target.messageId,
      });
      closeReactions();
      setThreads((current) => [
        created,
        ...current.filter((thread) => thread.id !== created.id),
      ]);
      go({ name: 'thread', thread: created, parent: channel, server });
    } catch (caught) {
      Alert.alert(
        'No se pudo crear el hilo',
        getUserErrorMessage(caught, 'Intentá de nuevo en unos segundos.'),
      );
    } finally {
      setCreatingThread(false);
    }
  };

  const listRef = useRef<FlatList<Message>>(null);
  // Si la lista sigue el final: se apaga al scrollear lejos de abajo (leyendo viejos) y se
  // prende al enviar, porque el mensaje propio siempre se muestra.
  const stickToBottom = useRef(true);
  // Como en DMs, el offset 0 de la lista invertida ya es el final real:
  // no hace falta dibujar el inicio del historial y después buscar el fondo.
  const scrollToLatest = () =>
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  const pendingJumpRef = useRef<string | null>(null);
  const focusedMessageRef = useRef<string | null>(null);
  const alignedMessageRef = useRef<string | null>(null);
  const [visibleTarget, setVisibleTarget] = useState<string | null>(null);
  const initialTargetRef = useRef(initialMessageId);
  initialTargetRef.current = initialMessageId;
  // Hoja de emojis del composer (Emojis · Personalizados · GIFs); null = cerrada.
  const [pickerTab, setPickerTab] = useState<ComposerPickerTab | null>(null);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const premium = usePremium();
  const { servers: userServers } = useServers();
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [votersMessageId, setVotersMessageId] = useState<string | null>(null);
  // La encuesta se lee de los mensajes: la lista de votantes sigue los votos en vivo.
  const votersPoll = votersMessageId
    ? (messages.find((item) => item.messageId === votersMessageId)?.poll ?? null)
    : null;

  const centerFocusedMessage = (index: number) => {
    const target = initialTargetRef.current;
    if (!target || index < 0) return;
    stickToBottom.current = false;
    focusedMessageRef.current = target;
    listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0.5 });
  };
  const onViewableMessagesChanged = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const jump = viewableItems.find((entry) =>
      entry.isViewable && (entry.item as Message).messageId === pendingJumpRef.current,
    );
    if (jump?.index != null) {
      pendingJumpRef.current = null;
      listRef.current?.scrollToIndex({ index: jump.index, animated: false, viewPosition: 0.5 });
    }
    const targetId = initialTargetRef.current;
    if (!targetId || alignedMessageRef.current === targetId) return;
    const target = viewableItems.find((entry) =>
      entry.isViewable && (entry.item as Message).messageId === targetId,
    );
    if (target?.index == null) return;
    alignedMessageRef.current = targetId;
    centerFocusedMessage(target.index);
    setVisibleTarget(targetId);
  }).current;

  const rows: Message[] = [...pending.map((p) => ({ ...p } as unknown as Message)), ...messages];
  // Lista invertida, como en DMs: los pendientes y mensajes más nuevos van primero.
  const newestFirst: Message[] = [
    ...pending.map((p) => ({ ...p }) as unknown as Message).reverse(),
    ...messages.slice().reverse(),
  ];
  const focusIndex = initialMessageId
    ? newestFirst.findIndex((row) => row.messageId === initialMessageId)
    : -1;
  const awaitingInitialTarget = Boolean(initialMessageId && focusIndex >= 0 && visibleTarget !== initialMessageId);

  // Avisos del sistema: "X inició un hilo" en el canal; en el hilo, los renombres
  // y las resoluciones (resolver, destacar una respuesta, reabrir).
  const threadNotices = useMemo<ThreadNoticeEvent[]>(() => {
    if (isThread)
      return [
        ...(threadDetail?.renames ?? []).map(
          (rename): ThreadNoticeEvent => ({
            id: `thread-rename:${rename.id}`,
            kind: 'thread-renamed',
            createdAt: rename.createdAt,
            actorId: rename.actorId,
            threadName: rename.name,
          }),
        ),
        ...(threadDetail?.resolutionEvents ?? []).map((event): ThreadNoticeEvent => {
          const base = {
            id: `thread-resolution:${event.id}`,
            createdAt: event.createdAt,
            actorId: event.actorId,
          };
          if (event.kind === 'ANSWER_ACCEPTED' && event.messageId)
            return { ...base, kind: 'thread-answer-accepted', messageId: event.messageId };
          return {
            ...base,
            kind: event.kind === 'REOPENED' ? 'thread-reopened' : 'thread-resolved',
          };
        }),
      ];
    if (channel.type !== 'TEXT') return [];
    return threads.map((thread) => ({
      id: `thread-created:${thread.id}`,
      kind: 'thread-created',
      createdAt: thread.createdAt,
      actorId: thread.ownerId,
      threadName: thread.name,
      onOpenThread: () => go({ name: 'thread', thread, parent: channel, server }),
      onOpenThreads: () => {
        setThreadsOpen(true);
        void loadThreads();
      },
    }));
  }, [channel, go, isThread, loadThreads, server, threadDetail, threads]);
  const placedNotices = useMemo(
    () => placeThreadNotices(messages, threadNotices, hasMore),
    [hasMore, messages, threadNotices],
  );
  const threadsBySource = useMemo(
    () =>
      new Map(
        threads
          .filter((thread) => thread.sourceMessageId)
          .map((thread) => [thread.sourceMessageId as string, thread] as const),
      ),
    [threads],
  );

  const renderNotice = (notice: ThreadNoticeEvent) => (
    <ThreadNotice
      actorName={profiles[notice.actorId]?.name ?? 'Alguien'}
      event={notice}
      key={notice.id}
      onJump={jumpToAcceptedAnswer}
    />
  );

  const authorIds = [
    ...rows
      .map((row) => ('authorId' in row ? row.authorId : null))
      .filter((id): id is string => Boolean(id)),
    ...threadNotices.map((notice) => notice.actorId),
  ];

  const { mentions, dismiss: dismissMention, dismissAll } = useMentionNotifications();
  const { members } = useServerMembers(server.id);
  const { roles } = useServerRoles(server.id);
  const { permissions } = useServerPermissions(server.id);
  const canMentionEveryone =
    permissions?.actorPermissions?.includes('MENTION_EVERYONE') ??
    permissions?.canManage ??
    false;
  const profiles = useUserProfiles([
    ...authorIds,
    ...members.map((member) => member.userId),
    // Autor y menciones de los mensajes citados por respuestas.
    ...messages.flatMap((message) =>
      message.replyTo
        ? [message.replyTo.authorId ?? '', ...message.replyTo.mentions].filter(Boolean)
        : [],
    ),
    // Autor, menciones y quién fijó cada mensaje fijado.
    ...(pins ?? []).flatMap((item) => [
      item.message.authorId,
      item.pinnedBy,
      ...item.message.mentions,
    ]),
  ]);

  const mentionCandidates: MentionCandidate[] = members.map((member) => ({
    userId: member.userId,
    name: profiles[member.userId]?.name?.trim() || 'Usuario desconocido',
    avatarUrl: profiles[member.userId]?.avatar_url ?? null,
  }));
  // "Está escribiendo…": los miembros ya están en `profiles`.
  const typingNames = typingUserIds.map((id) => profiles[id]?.name ?? 'Alguien');
  const roleCandidates: RoleMentionCandidate[] = roles.map((role) => ({
    roleId: role.id,
    name: role.name,
  }));
  const roleNames: Record<string, string> = Object.fromEntries(
    roles.map((role) => [role.id, role.name]),
  );
  // Bot de música en el servidor: al escribir `!` al principio se sugieren sus
  // comandos (mismo catálogo que la web, en el core compartido).
  const commandBot = findBotMember(
    members.map((member) => member.userId),
    profiles,
  );
  const commandQuery =
    commandBot && sendingAllowed ? readCommandQuery(draft.text) : null;
  const commandMatches =
    commandQuery === null
      ? []
      : filterBotCommands(MUSIC_BOT_COMMANDS, commandQuery);
  const mention = activeMentionQuery(draft.text, cursor);
  // Miembros y roles comparten el `@`: se muestran juntos (usuarios primero).
  const mentionMatches: MentionSuggestion[] = mention
    ? [
        ...filterMentionCandidates(mentionCandidates, mention.query).map(
          (candidate): MentionSuggestion => ({ kind: 'user', candidate }),
        ),
        ...filterRoleCandidates(roleCandidates, mention.query).map(
          (candidate): MentionSuggestion => ({ kind: 'role', candidate }),
        ),
        ...(canMentionEveryone && isEveryoneMentionQuery(mention.query)
          ? [{ kind: 'everyone' } as const]
          : []),
      ]
    : [];
  const latestMention =
    mentions.length > 0 ? mentions[mentions.length - 1] : null;
  const latestMentionAuthor = latestMention
    ? (profiles[latestMention.authorId]?.name ??
      'Usuario desconocido')
    : '';
  // Dónde fue: "#general" o, en un hilo, "Hilo · #general" (como el centro).
  const mentionPlaceOf = useChannelPlaces(latestMention ? [latestMention] : []);
  const latestMentionPlace = latestMention ? mentionPlaceOf(latestMention.channelId) : undefined;
  // Tocarlo navega como el centro y el push: ChannelLinkScreen abre el canal, o el
  // hilo (desde su padre) con scroll al mensaje. "‹" vuelve a esta pantalla.
  const openLatestMention = () => {
    if (!latestMention) return;
    dismissMention(latestMention.messageId);
    go({
      name: 'channel-link',
      serverId: latestMention.serverId,
      channelId: latestMention.channelId,
      messageId: latestMention.messageId,
      back:
        isThread && parentChannel
          ? { name: 'thread', thread: channel, parent: parentChannel, server }
          : { name: 'channel', channel, server },
    });
  };

  // Si el original se borra (o deja de estar cargado), la respuesta se descarta.
  const replyTarget = replying
    ? messages.find((message) => message.messageId === replying.messageId && !message.deleted)
    : undefined;
  const replyCanMention = Boolean(replyTarget && replyTarget.authorId !== user?.id);
  const replyAuthorName = replyTarget
    ? fullAuthorName(replyTarget.authorId, user?.id ?? null, profiles[replyTarget.authorId]?.name)
    : '';

  // Editar y eliminar (como la web): messaging vuelve a validar todo. Se busca en la lista
  // para reflejar lo que llega en vivo con la hoja abierta.
  const liveTarget = reactionTarget
    ? messages.find(
        (message) => message.messageId === reactionTarget.messageId && !message.deleted,
      )
    : undefined;
  const ownTarget = liveTarget && liveTarget.authorId === user?.id ? liveTarget : undefined;
  // Con MANAGE_MESSAGES también los de otros, aun aislado. Editar es solo del autor.
  const deleteTarget =
    ownTarget ??
    (canManageMessages(threadDetail?.effectivePermissions ?? channel.effectivePermissions)
      ? liveTarget
      : undefined);
  // Las encuestas y los reenviados no se editan; un aislado tampoco puede (borrar, sí).
  const canEditTarget = Boolean(
    ownTarget && !timeoutNotice && !ownTarget.poll && !ownTarget.forwarded,
  );
  const editing = editId
    ? messages.find(
        (message) =>
          message.messageId === editId && !message.deleted && message.authorId === user?.id,
      )
    : undefined;
  const editContent = serializeMentionDraft(editDraft).trim();
  const editTooLong = editContent.length > MESSAGE_MAX_LENGTH;
  const canSaveEdit = editContent.length > 0 && !editTooLong && !timeoutNotice;

  const startEdit = (message: Message) => {
    closeReactions();
    setEditDraft(
      mentionDraftFromContent(message.content, {
        user: (userId) => mentionLabel(userId, profiles),
        role: (roleId) => roleMentionLabel(roleId, roleNames),
      }),
    );
    setEditError(null);
    setEditId(message.messageId);
  };

  async function saveEdit() {
    if (!editing || !canSaveEdit || isSavingEdit) return;
    if (editContent === editing.content.trim()) {
      setEditId(null);
      return;
    }
    setIsSavingEdit(true);
    setEditError(null);
    try {
      await edit(editing.messageId, editContent);
      setEditId(null);
    } catch (caught) {
      // Core envuelve el rechazo por palabras prohibidas y deja el original en `cause`.
      const blockedWords = blockedWordsFromError(
        caught instanceof Error ? caught.cause : undefined,
      );
      setEditError(
        memberTimedOutMessage(caught) ??
          (blockedWords
            ? blockedWordsMessage(blockedWords)
            : getUserErrorMessage(caught, 'No se pudo editar el mensaje.')),
      );
    } finally {
      setIsSavingEdit(false);
    }
  }

  const askDelete = ({ messageId, authorId }: Message) => {
    closeReactions();
    const isOwn = authorId === user?.id;
    const authorName = fullAuthorName(authorId, user?.id ?? null, profiles[authorId]?.name);
    Alert.alert(
      isOwn ? 'Eliminar mensaje' : 'Eliminar el mensaje de otra persona',
      isOwn
        ? 'El mensaje va a quedar como eliminado para todos.'
        : `Es un mensaje de ${authorName}. Va a quedar como eliminado por un moderador para todos.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            try {
              await remove(messageId);
            } catch (caught) {
              Alert.alert(
                'No se pudo eliminar el mensaje',
                getUserErrorMessage(caught, 'Intentá de nuevo en unos segundos.'),
              );
            }
          },
        },
      ],
    );
  };

  const startReply = (messageId: string) => {
    setReplying({ messageId, mentionReplied: true });
    closeReactions();
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  /** Cita: scroll al original si está cargado; si no, se abre el canal alrededor de él. */
  const jumpToMessage = (messageId: string) => {
    const index = newestFirst.findIndex((row) => row.messageId === messageId);
    if (index < 0) {
      go({ name: 'channel', channel, server, messageId });
      return;
    }
    stickToBottom.current = false;
    pendingJumpRef.current = messageId;
    listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
    setFlashId(messageId);
  };

  /** Respuesta destacada: scroll si está cargada; si no, se abre el hilo alrededor de ella. */
  const jumpToAcceptedAnswer = (messageId: string) => {
    if (parentChannel && !newestFirst.some((row) => row.messageId === messageId)) {
      go({ name: 'thread', thread: channel, parent: parentChannel, server, messageId });
      return;
    }
    jumpToMessage(messageId);
  };

  const replyPreviewFor = (reply: MessageReply | null | undefined): ReplyPreviewData | null => {
    if (!reply) return null;
    // El original cargado tiene prioridad: refleja ediciones y borrados en vivo.
    const original = messages.find((message) => message.messageId === reply.messageId);
    const deleted = original ? original.deleted : reply.deleted;
    const authorId = original?.authorId ?? reply.authorId;
    const excerpt = replyExcerpt(original?.content ?? reply.content, profiles, roleNames);
    // Sin texto propio solo puede ser un GIF o archivos (messaging no acepta vacíos).
    const attachmentOnly = !deleted && excerpt.length === 0;
    return {
      deleted,
      attachmentOnly,
      // Como la web: la cita de un mensaje propio dice "@Tú".
      authorName: authorId
        ? authorId === user?.id
          ? 'Tú'
          : fullAuthorName(authorId, user?.id ?? null, profiles[authorId]?.name)
        : '',
      text: attachmentOnly ? attachmentsLabel(original?.attachments) : excerpt,
    };
  };

  function insertMention(suggestion: MentionSuggestion) {
    if (!mention || !canSendNow()) return;
    const inserted = insertMentionIntoDraft(
      draft,
      mention.start,
      cursor,
      suggestion,
    );
    setDraft(inserted.draft);
    setCursor(inserted.caret);
    // El TextInput no es controlado por `selection`: movemos el caret nativo después
    // de que se aplique el nuevo texto para dejarlo listo para seguir escribiendo.
    requestAnimationFrame(() => {
      inputRef.current?.setNativeProps({
        selection: { start: inserted.caret, end: inserted.caret },
      });
    });
  }

  /** Reemplaza el `!pl` escrito por `!play ` y deja el caret para los argumentos. */
  function insertCommand(command: BotCommand) {
    if (!canSendNow()) return;
    const text = `${BOT_COMMAND_PREFIX}${command.name} `;
    setDraft({ text, mentions: [] });
    setCursor(text.length);
    requestAnimationFrame(() => {
      inputRef.current?.setNativeProps({
        selection: { start: text.length, end: text.length },
      });
    });
  }

  async function handleSend() {
    if (!canSendNow()) return;
    const content = serializeMentionDraft(draft).trim();
    if (!content && !hasAttachments) return;
    // CA4: pasado del máximo no sale, aunque se llegue acá sin el botón.
    if (isMessageTooLong(content.length)) {
      tooLongNotice.show();
      return;
    }
    const attachments = attachmentDraft.take();
    sentDrafts.current.set(content, draft);
    setDraft(emptyMentionDraft());
    setCursor(0);
    const reply = replyTarget
      ? {
          replyTo: {
            messageId: replyTarget.messageId,
            authorId: replyTarget.authorId,
            content: replyTarget.content,
            mentions: replyTarget.mentions,
            deleted: false,
          },
          mentionReplied: replyCanMention && Boolean(replying?.mentionReplied),
        }
      : undefined;
    setReplying(null);
    pendingJumpRef.current = null;
    stickToBottom.current = true;
    try {
      await send(content, { ...reply, attachments });
      rememberEmojisInText(content);
    } catch {
      // El error queda en el recuadro del mensaje pendiente con su boton de retry.
    }
  }

  /** Elegir un GIF lo manda en el acto; el texto escrito queda en el campo. */
  async function handleSendGif(gif: Gif) {
    setPickerTab(null);
    if (!canSendNow()) return;
    const reply = replyTarget
      ? {
          replyTo: {
            messageId: replyTarget.messageId,
            authorId: replyTarget.authorId,
            content: replyTarget.content,
            mentions: replyTarget.mentions,
            deleted: false,
          },
          mentionReplied: replyCanMention && Boolean(replying?.mentionReplied),
        }
      : undefined;
    setReplying(null);
    pendingJumpRef.current = null;
    stickToBottom.current = true;
    try {
      await send('', { ...reply, gif });
    } catch {
      // El error queda en el recuadro del mensaje pendiente con su boton de retry.
    }
  }

  return (
    <View style={styles.shell}>
      <ServerRailSlot serverId={server.id} />
      <KeyboardAvoidingView
        // En Android con edge-to-edge adjustResize ya no redimensiona la ventana,
        // así que el padding es lo que sube el composer por encima del teclado.
        behavior="padding"
        keyboardVerticalOffset={0}
        style={styles.container}
      >
        <View style={[styles.topbar, { paddingTop: insets.top + 12 }]}>
          {isThread ? (
            <Pressable
              accessibilityLabel="Volver al canal"
              onPress={() => {
                if (parentChannel) go({ name: 'channel', channel: parentChannel, server });
                else go({ name: 'server', server });
              }}
              style={styles.hashButton}
            >
              <ArrowLeftIcon size={20} strokeWidth={1.5} />
            </Pressable>
          ) : (
            <Pressable
              accessibilityLabel="Canales del servidor"
              onPress={() => go({ name: 'server', server })}
              style={styles.hashButton}
            >
              <HashIcon size={20} strokeWidth={1.5} />
            </Pressable>
          )}
          <Pressable
            onPress={() => {
              if (isThread) {
                if (parentChannel) go({ name: 'channel', channel: parentChannel, server });
              } else {
                go({ name: 'server', server });
              }
            }}
            {...(isThread
              ? {}
              : {
                  onLongPress: () => setIsChannelOptionsOpen(true),
                  accessibilityHint: 'Mantené presionado para abrir las opciones del canal',
                  accessibilityActions: [{ name: 'longpress', label: 'Opciones del canal' }],
                  onAccessibilityAction: (event: AccessibilityActionEvent) => {
                    if (event.nativeEvent.actionName === 'longpress') setIsChannelOptionsOpen(true);
                  },
                })}
            style={styles.titleBlock}
          >
            <Text numberOfLines={1} style={styles.title}>
              {threadName}
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.subtitle, (showReconnecting || connectionError) && styles.subtitleOffline]}
            >
              {connectionError ??
                (isConnected
                  ? isThread
                    ? `Hilo en #${parentChannel?.name ?? 'canal'}${threadArchived ? ' · Archivado' : ''}${threadResolved ? ' · Resuelto' : ''}`
                    : server.name
                  : 'Reconectando…')}
            </Text>
          </Pressable>
          {!isThread && (
            <Pressable
              accessibilityLabel="Opciones del canal"
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => setIsChannelOptionsOpen(true)}
              style={styles.headerIconButton}
            >
              <ChevronDownIcon size={14} />
            </Pressable>
          )}
          <View style={styles.spacer} />
          {canManageThread && (
            <Pressable
              accessibilityLabel="Opciones del hilo"
              accessibilityRole="button"
              onPress={openThreadMenu}
              style={styles.headerIconButton}
            >
              <EllipsisVerticalIcon size={18} />
            </Pressable>
          )}
          {supportsPins && (
            <Pressable
              accessibilityLabel="Mensajes fijados"
              accessibilityRole="button"
              onPress={() => void openPins()}
              style={styles.headerIconButton}
            >
              <PinIcon size={19} />
            </Pressable>
          )}
          {channel.type === 'TEXT' && (
            <Pressable
              accessibilityLabel="Hilos del canal"
              accessibilityRole="button"
              onPress={() => {
                setThreadsOpen(true);
                void loadThreads();
              }}
              style={styles.headerIconButton}
            >
              <MessageSquareIcon size={20} />
              {activeThreadCount > 0 && (
                <View style={styles.threadCountBadge}>
                  <Text style={styles.threadCountText}>
                    {activeThreadCount > 99 ? '99+' : activeThreadCount}
                  </Text>
                </View>
              )}
            </Pressable>
          )}
          <Pressable
            accessibilityLabel="Buscar mensajes"
            accessibilityRole="button"
            onPress={() => go({ name: 'message-search', server })}
            style={styles.headerIconButton}
          >
            <SearchIcon size={20} />
          </Pressable>
          <NotificationBell back={{ name: 'channel', channel, server }} />
          <Pressable
            accessibilityLabel="Miembros"
            onPress={() => go({ name: 'members', server })}
          >
            <UsersIcon size={18} />
          </Pressable>
        </View>

      {isThread && threadArchived && (
        <View style={styles.archivedBar}>
          <Text style={styles.archivedText}>
            Este hilo está archivado. Solo quien lo inició puede desarchivarlo.
          </Text>
        </View>
      )}

      {access.error && (
        <View style={styles.errorBar}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            No pudimos comprobar los permisos. Tu borrador está conservado.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void access.refresh(true)}
          >
            <Text style={styles.retry}>Reintentar comprobación</Text>
          </Pressable>
        </View>
      )}

      {error && (
        <View style={styles.errorBar}>
          <Text style={styles.errorText}>
            {getUserErrorMessage(error, 'No pudimos cargar los mensajes.')}
          </Text>
          <Pressable onPress={reload}>
            <Text style={styles.retry}>Reintentar</Text>
          </Pressable>
        </View>
      )}
      {olderError && (
        <View style={styles.errorBar}>
          <Text style={styles.errorText}>{olderError}</Text>
        </View>
      )}

      {isThread && acceptedMessageId && (
        <Pressable
          accessibilityLabel="Ver la respuesta destacada"
          accessibilityRole="button"
          onPress={() => jumpToAcceptedAnswer(acceptedMessageId)}
          style={styles.acceptedBanner}
        >
          <CheckIcon color={colors.green} size={14} strokeWidth={2} />
          <Text style={styles.acceptedBannerText}>Resuelto: hay una respuesta destacada</Text>
          <Text style={styles.acceptedBannerAction}>Ver respuesta</Text>
        </Pressable>
      )}

      {latestMention && (
        <View style={styles.mentionBanner}>
          <Pressable
            accessibilityRole="button"
            onPress={openLatestMention}
            style={styles.mentionBannerOpen}
          >
            <Text style={styles.mentionBannerText}>
              Te mencionó {latestMentionAuthor}
              {latestMentionPlace ? ` en ${formatChannelPlace(latestMentionPlace)}` : ''}
              {mentions.length > 1 ? ` (y ${mentions.length - 1} más)` : ''}
            </Text>
          </Pressable>
          <Pressable onPress={dismissAll}>
            <Text style={styles.mentionBannerDismiss}>Descartar</Text>
          </Pressable>
        </View>
      )}

      {initialMessageId && (
        <Pressable
          accessibilityRole="button"
          onPress={() => go({ name: 'channel', server, channel })}
          style={styles.errorBar}
        >
          <Text style={styles.retry}>Volver al presente</Text>
        </Pressable>
      )}

      {initialMessageId && !isLoading && !error && focusIndex < 0 && (
        <View style={styles.errorBar}>
          <Text accessibilityRole="alert" style={styles.errorText}>
            No pudimos ubicar ese mensaje en el historial del canal.
          </Text>
          <Pressable onPress={reload}>
            <Text style={styles.retry}>Reintentar</Text>
          </Pressable>
        </View>
      )}

      <FlatList
        contentContainerStyle={styles.list}
        data={newestFirst}
        inverted
        // No anclar la bienvenida vacía antes de que llegue la primera página.
        maintainVisibleContentPosition={newestFirst.length > 0 ? { minIndexForVisible: 0 } : undefined}
        // Al abrir desde una búsqueda, no mostrar el presente antes del destino.
        style={awaitingInitialTarget ? { opacity: 0 } : undefined}
        pointerEvents={awaitingInitialTarget ? 'none' : 'auto'}
        accessibilityElementsHidden={awaitingInitialTarget}
        importantForAccessibility={awaitingInitialTarget ? 'no-hide-descendants' : 'auto'}
        initialNumToRender={initialMessageId ? 60 : 10}
        keyExtractor={(row, index) => row.messageId ?? `pending-${index}`}
        onContentSizeChange={() => {
          const jumpIndex = newestFirst.findIndex((row) => row.messageId === pendingJumpRef.current);
          if (jumpIndex >= 0) {
            listRef.current?.scrollToIndex({ index: jumpIndex, animated: false, viewPosition: 0.5 });
            return;
          }
          if (initialMessageId && focusIndex >= 0 && focusedMessageRef.current !== initialMessageId) {
            centerFocusedMessage(focusIndex);
            return;
          }
          if (stickToBottom.current && (!initialMessageId || alignedMessageRef.current === initialMessageId)) scrollToLatest();
        }}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          if (!pendingJumpRef.current) {
            focusedMessageRef.current = null;
            alignedMessageRef.current = null;
          }
          listRef.current?.scrollToOffset({ offset: Math.max(0, index * averageItemLength), animated: false });
          // Reintentar cuando se mida la fila o cambie el contenido, sin temporizadores.
        }}
        onScrollBeginDrag={() => { pendingJumpRef.current = null; }}
        onScroll={(event) => {
          if (!pendingJumpRef.current) {
            stickToBottom.current = event.nativeEvent.contentOffset.y <= 140;
          }
        }}
        onViewableItemsChanged={onViewableMessagesChanged}
        onEndReached={() => {
          if (hasMore && !isLoading && !isLoadingOlder && !olderError) void loadOlder();
        }}
        onEndReachedThreshold={0.4}
        ref={listRef}
        scrollEventThrottle={16}
        ListFooterComponent={
          <View style={styles.welcome}>
            <LinearGradient
              colors={['#8b5cf6', '#c026d3']}
              end={{ x: 1, y: 1 }}
              start={{ x: 0, y: 0 }}
              style={styles.heroAvatar}
            >
              <Text style={styles.heroHash}>#</Text>
            </LinearGradient>
            <Text style={styles.welcomeTitle}>
              {isThread ? `Hilo: ${threadName}` : `Bienvenido a #${channel.name}`}
            </Text>
            <Text style={styles.welcomeText}>
              {isThread
                ? 'Este es el comienzo del hilo. Respondé para continuar la conversación.'
                : 'Este es el comienzo del canal. Compartí ideas, avances y todo lo que estás creando.'}
            </Text>
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <Text style={styles.empty}>Cargando mensajes...</Text>
          ) : (
            <Text style={styles.empty}>Sin mensajes todavía. Escribí uno:</Text>
          )
        }
        renderItem={({ item, index }) => {
          const pendingItem = pending.find(
            (candidate) => candidate.clientMsgId === item.clientMsgId,
          );
          const resolved =
            pendingItem ??
            messages.find((m) => m.messageId === item.messageId) ??
            item;
          const authorId = pendingItem
            ? (user?.id ?? null)
            : 'authorId' in resolved
              ? resolved.authorId
              : null;
          const profile = authorId ? profiles[authorId] : undefined;
          const rowMessageId =
            !pendingItem && 'messageId' in resolved ? resolved.messageId : null;
          // Los avisos más nuevos que todo el historial van antes del primer pendiente.
          const notices = rowMessageId
            ? placedNotices.before.get(rowMessageId)
            : pendingItem && pending[0]?.clientMsgId === pendingItem.clientMsgId
              ? placedNotices.trailing
              : undefined;
          const sourceThread = rowMessageId ? threadsBySource.get(rowMessageId) : undefined;
          // Separador del día (como la web): dentro de la celda del primer mensaje de cada
          // día, arriba de sus avisos. Así no cambian ni los índices ni las keys de la lista.
          const day = rowDay(item);
          const dayDivider = startsDay(day, index + 1 < newestFirst.length ? rowDay(newestFirst[index + 1]) : null) ? (
            <DayDivider day={day} />
          ) : null;

          // Aviso del sistema ("X fijó un mensaje"); uno borrado no se muestra.
          // A single native column isolates date/notices/message ordering from
          // the inverted FlatList cell's column-reverse layout.
          if (!pendingItem && 'system' in resolved && resolved.system) {
            return (
              <View style={{ flexDirection: 'column' }}>
                {dayDivider}
                {notices?.map(renderNotice)}
                {!resolved.deleted && (
                  <PinNotice
                    actorName={profile?.name ?? 'Alguien'}
                    isOwn={resolved.authorId === user?.id}
                    message={resolved}
                    onJump={jumpToMessage}
                    onOpenPins={() => void openPins()}
                    onRemove={(id) => void removeNotice(id)}
                    scope="este canal"
                  />
                )}
              </View>
            );
          }

          return (
            <View style={{ flexDirection: 'column' }}>
              {dayDivider}
              {notices?.map(renderNotice)}
              <MessageRow
                focused={
                  Boolean(initialMessageId && 'messageId' in resolved && resolved.messageId === initialMessageId) ||
                  ('messageId' in resolved && resolved.messageId === flashId) ||
                  ('messageId' in resolved && resolved.messageId === replyTarget?.messageId)
                }
                onPressReply={
                  replyOf(resolved) ? () => jumpToMessage(replyOf(resolved)!.messageId) : undefined
                }
                replyPreview={replyPreviewFor(replyOf(resolved))}
                acceptedAnswer={
                  Boolean(acceptedMessageId) &&
                  'messageId' in resolved &&
                  resolved.messageId === acceptedMessageId
                }
                onLayout={() => {
                  if ('messageId' in resolved && resolved.messageId === pendingJumpRef.current) {
                    listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0.5 });
                  } else if ('messageId' in resolved && resolved.messageId === initialMessageId && alignedMessageRef.current !== initialMessageId) {
                    centerFocusedMessage(index);
                  }
                }}
                authorName={fullAuthorName(
                  authorId ?? '?',
                  user?.id ?? null,
                  profile?.name,
                )}
                avatarLetter={initialsFor(profile?.name, authorId ?? '?')}
                avatarUrl={profile?.avatar_url ?? null}
                currentUserId={user?.id ?? null}
                isPending={Boolean(pendingItem)}
                canRetry={sendingAllowed && !isLoading && !error}
                mentionedUsers={profiles}
                message={resolved}
                onLoadReactions={loadReactions}
                reactionAccess={reactionEmojis.access}
                notifyReaction={reactionNotice.show}
                onOpenReactions={openReactions}
                onRetry={() => {
                  if (
                    canSendNow() &&
                    pendingItem &&
                    pendingItem.status === 'failed'
                  )
                    void retry(pendingItem.clientMsgId);
                }}
                onDiscard={() => {
                  if (pendingItem) discard(pendingItem.clientMsgId);
                }}
                onToggleReaction={handleToggleReaction}
                onVotePoll={votePoll}
                onEndPoll={endPoll}
                onShowPollVoters={setVotersMessageId}
                reactionsLocked={timeoutNotice}
                reactionDetail={
                  'messageId' in resolved
                    ? reactionDetails[resolved.messageId]
                    : undefined
                }
                roleNames={roleNames}
              />
              {sourceThread && (
                <MessageThreadCard
                  threadId={sourceThread.id}
                  archived={sourceThread.archived}
                  name={sourceThread.name}
                  resolved={sourceThread.resolved}
                  onOpen={() =>
                    go({ name: 'thread', thread: sourceThread, parent: channel, server })
                  }
                />
              )}
            </View>
          );
        }}
        ListHeaderComponent={
          pending.length === 0 && placedNotices.trailing.length > 0 ? (
            <View>{placedNotices.trailing.map(renderNotice)}</View>
          ) : null
        }
      />

      {commandBot && commandMatches.length > 0 && (
        <ScrollView
          accessibilityLabel={`Comandos de ${commandBot.name}`}
          contentContainerStyle={styles.mentionList}
          keyboardShouldPersistTaps="handled"
          style={styles.mentionScroller}
        >
          {commandMatches.map((command) => (
            <Pressable
              accessibilityLabel={`${BOT_COMMAND_PREFIX}${command.name}`}
              accessibilityRole="button"
              key={command.name}
              onPress={() => insertCommand(command)}
              style={styles.mentionChip}
            >
              <Avatar
                id={commandBot.id}
                name={commandBot.name}
                size={32}
                uri={commandBot.avatar_url}
              />
              <View style={styles.commandText}>
                <Text numberOfLines={1} style={styles.mentionChipText}>
                  {BOT_COMMAND_PREFIX}
                  {command.name}
                  {command.usage ? (
                    <Text style={styles.commandUsage}> {command.usage}</Text>
                  ) : null}
                </Text>
                <Text numberOfLines={1} style={styles.commandDescription}>
                  {command.description}
                </Text>
              </View>
              <Text style={styles.mentionChipKind}>{commandBot.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}

      {sendingAllowed && mention && mentionMatches.length > 0 && commandMatches.length === 0 && (
        <ScrollView
          contentContainerStyle={styles.mentionList}
          keyboardShouldPersistTaps="handled"
          style={styles.mentionScroller}
        >
          {mentionMatches.map((suggestion) => (
            <Pressable
              key={
                suggestion.kind === 'user'
                  ? suggestion.candidate.userId
                  : suggestion.kind === 'role'
                    ? `role-${suggestion.candidate.roleId}`
                    : 'everyone'
              }
              onPress={() => insertMention(suggestion)}
              style={styles.mentionChip}
            >
              {suggestion.kind === 'user' && suggestion.candidate.avatarUrl ? (
                <Image
                  source={{ uri: suggestion.candidate.avatarUrl }}
                  style={styles.mentionChipAvatar}
                />
              ) : null}
              <Text numberOfLines={1} style={styles.mentionChipText}>
                @
                {suggestion.kind === 'everyone'
                  ? 'everyone'
                  : suggestion.candidate.name}
              </Text>
              {suggestion.kind !== 'user' && (
                <Text style={styles.mentionChipKind}>
                  {suggestion.kind === 'role' ? 'rol' : 'todos'}
                </Text>
              )}
            </Pressable>
          ))}
        </ScrollView>
      )}

      <Modal
        animationType="fade"
        onRequestClose={closeReactions}
        statusBarTranslucent
        transparent
        visible={Boolean(reactionTarget) && !isReactionPickerOpen}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            accessibilityLabel="Cerrar reacciones"
            onPress={closeReactions}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              styles.reactionSheet,
              { paddingBottom: insets.bottom + spacing.lg },
            ]}
          >
            <Text style={styles.sheetTitle}>{timeoutNotice ? 'Mensaje' : 'Reaccionar'}</Text>
            <Text numberOfLines={1} style={styles.sheetSubtitle}>
              a {reactionTarget?.authorName ?? 'este mensaje'}
            </Text>

            {timeoutNotice ? (
              <Text style={styles.sheetTimeoutNotice}>{timeoutNotice}</Text>
            ) : (
              <>
                <View style={styles.quickReactions}>
                  {quickSuggestions(
                    recentReactions.filter((emoji) => reactionEmojis.access(emoji) !== 'unavailable'),
                  ).map((emoji) => (
                    <Pressable
                      accessibilityLabel={`Reaccionar con ${customEmojisAsText(emoji)}${reactionEmojis.access(emoji) === 'premium' ? ", requiere Premium" : ""}`}
                      disabled={reactionEmojis.access(emoji) !== 'allowed'}
                      accessibilityRole="button"
                      key={emoji}
                      onPress={() => void selectReaction(emoji)}
                      style={({ pressed }) => [
                        styles.quickReactionButton,
                        pressed && styles.quickReactionButtonPressed,
                      ]}
                    >
                      <View style={{ width: 26, height: 26 }}>
                        <ReactionEmoji emoji={emoji} size={26} textStyle={styles.quickReactionEmoji} />
                        {reactionEmojis.access(emoji) === 'premium' && (
                          <Text style={{ position: 'absolute', right: -3, bottom: -3 }}>🔒</Text>
                        )}
                      </View>
                    </Pressable>
                  ))}
                </View>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setIsReactionPickerOpen(true)}
                  style={({ pressed }) => [
                    styles.moreReactionsButton,
                    pressed && styles.quickReactionButtonPressed,
                  ]}
                >
                  <Text style={styles.moreReactionsText}>＋ Más emojis</Text>
                </Pressable>
              </>
            )}

            {reactionTarget && sendingAllowed && !timeoutNotice && (
              <Pressable
                accessibilityRole="button"
                onPress={() => startReply(reactionTarget.messageId)}
                style={styles.sheetCancel}
              >
                <Text style={styles.replyActionText}>Responder</Text>
              </Pressable>
            )}

            {ownTarget && canEditTarget && (
              <Pressable
                accessibilityRole="button"
                onPress={() => startEdit(ownTarget)}
                style={styles.sheetCancel}
              >
                <Text style={styles.replyActionText}>Editar</Text>
              </Pressable>
            )}

            {reactionTarget &&
              channel.type === 'TEXT' &&
              sendingAllowed &&
              !timeoutNotice &&
              !creatingThread && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void createThreadFromMessage(reactionTarget)}
                  style={styles.sheetCancel}
                >
                  <Text style={styles.replyActionText}>Crear hilo</Text>
                </Pressable>
              )}

            {reactionTarget && canManageThread && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const accepted = acceptedMessageId === reactionTarget.messageId;
                  closeReactions();
                  void updateThreadResolution(
                    { acceptedMessageId: accepted ? null : reactionTarget.messageId },
                    accepted ? 'No se pudo quitar la respuesta' : 'No se pudo marcar la respuesta',
                  );
                }}
                style={styles.sheetCancel}
              >
                <Text style={styles.replyActionText}>
                  {acceptedMessageId === reactionTarget.messageId
                    ? 'Quitar como respuesta'
                    : 'Marcar como respuesta'}
                </Text>
              </Pressable>
            )}

            {reactionTarget && canPin && (
              <Pressable
                accessibilityRole="button"
                onPress={() => void togglePin(reactionTarget)}
                style={styles.sheetCancel}
              >
                <Text style={styles.replyActionText}>
                  {reactionTarget.pinned ? 'Desfijar mensaje' : 'Fijar mensaje'}
                </Text>
              </Pressable>
            )}

            {reactionTarget?.forwardable && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setForwardingMessage(reactionTarget);
                  closeReactions();
                }}
                style={styles.sheetCancel}
              >
                <Text style={styles.replyActionText}>Reenviar</Text>
              </Pressable>
            )}

            {deleteTarget && (
              <Pressable
                accessibilityRole="button"
                onPress={() => askDelete(deleteTarget)}
                style={styles.sheetCancel}
              >
                <Text style={styles.reportMessageText}>Eliminar</Text>
              </Pressable>
            )}

            {canReportTarget && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setReportingMessage(reactionTarget);
                  closeReactions();
                }}
                style={styles.sheetCancel}
              >
                <Text style={styles.reportMessageText}>Reportar mensaje</Text>
              </Pressable>
            )}

            <Pressable
              accessibilityRole="button"
              onPress={closeReactions}
              style={styles.sheetCancel}
            >
              <Text style={styles.sheetCancelText}>Cancelar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {forwardingMessage && (
        <ForwardMessageSheet
          message={forwardingMessage}
          onClose={() => setForwardingMessage(null)}
          onForwarded={(target) =>
            Alert.alert(
              'Mensaje reenviado',
              target.kind === 'channel' ? `A #${target.channelName}.` : `A ${target.name}.`,
            )
          }
          origin={{ kind: 'channel', channelId: channel.id }}
        />
      )}

      <EditMessageSheet
        canSave={canSaveEdit}
        error={
          timeoutNotice ??
          (editTooLong
            ? `El mensaje puede tener hasta ${MESSAGE_MAX_LENGTH} caracteres.`
            : editError)
        }
        onChange={(text) => {
          setEditDraft((current) => updateMentionDraft(current, text));
          setEditError(null);
        }}
        onClose={() => setEditId(null)}
        onSave={() => void saveEdit()}
        saving={isSavingEdit}
        value={editDraft.text}
        visible={Boolean(editing)}
      />

      {reportingMessage && (
        <ReportSheet
          server={server}
          target={{
            targetType: 'MESSAGE',
            messageId: reportingMessage.messageId,
            content: reportingMessage.content,
          }}
          targetName={reportingMessage.authorName}
          onClose={() => setReportingMessage(null)}
        />
      )}

      <PinnedMessagesSheet
        currentUserId={user?.id ?? null}
        error={pinsError}
        loading={pinsLoading}
        onClose={() => setPinsOpen(false)}
        onJump={(messageId) => {
          setPinsOpen(false);
          jumpToMessage(messageId);
        }}
        onRetry={() => void openPins()}
        onUnpin={canPin ? (messageId) => void unpinFromSheet(messageId) : undefined}
        pins={pins}
        profiles={profiles}
        renderContent={(message) => replyExcerpt(message.content, profiles, roleNames)}
        visible={pinsOpen}
      />

      <RenameThreadSheet
        currentName={threadName}
        error={renameError}
        onClose={() => setRenameOpen(false)}
        onSave={(name) => void renameThread(name)}
        saving={renameSaving}
        visible={renameOpen}
      />

      <ThreadsSheet
        error={threadsError}
        loading={threadsLoading}
        onClose={() => setThreadsOpen(false)}
        onRetry={() => void loadThreads()}
        onSelect={(thread) => {
          setThreadsOpen(false);
          go({ name: 'thread', thread, parent: channel, server });
        }}
        threads={threads}
        visible={threadsOpen}
      />

      {isChannelOptionsOpen && (
        <ChannelOptionsSheet
          channel={channel}
          inChat
          onClose={() => setIsChannelOptionsOpen(false)}
          server={server}
        />
      )}

      <EmojiPicker
        customEmojis={reactionEmojis.emojis}
        isCustomEmojiLocked={(token) => reactionEmojis.access(token) !== 'allowed'}
        onClose={closeReactions}
        onSelect={(emoji) => void selectReaction(emoji)}
        recentEmojis={recentReactions}
        visible={isReactionPickerOpen && Boolean(reactionTarget)}
      />

      <View
        style={[
          styles.composer,
          // Con el teclado abierto el área de gestos queda tapada: no se suma.
          { paddingBottom: (keyboardOpen ? 0 : insets.bottom) + COMPOSER_EDGE_GAP },
        ]}
      >
        <TypingIndicator names={typingNames} />
        {replyTarget && (
          <View style={styles.replyBanner}>
            <Text numberOfLines={1} style={styles.replyBannerText}>
              Respondiendo a <Text style={styles.replyBannerName}>{replyAuthorName}</Text>
            </Text>
            {replyCanMention && (
              <Pressable
                accessibilityLabel={
                  replying?.mentionReplied
                    ? `Mención a ${replyAuthorName} activada`
                    : `Mención a ${replyAuthorName} desactivada`
                }
                accessibilityRole="button"
                accessibilityState={{ selected: Boolean(replying?.mentionReplied) }}
                onPress={() =>
                  setReplying((current) =>
                    current ? { ...current, mentionReplied: !current.mentionReplied } : current,
                  )
                }
                style={styles.replyBannerButton}
              >
                <Text
                  style={[
                    styles.replyBannerMention,
                    !replying?.mentionReplied && styles.replyBannerMentionOff,
                  ]}
                >
                  @ {replying?.mentionReplied ? 'SÍ' : 'NO'}
                </Text>
              </Pressable>
            )}
            <Pressable
              accessibilityLabel="Cancelar respuesta"
              accessibilityRole="button"
              onPress={() => setReplying(null)}
              style={styles.replyBannerButton}
            >
              <Text style={styles.replyBannerClose}>✕</Text>
            </Pressable>
          </View>
        )}
        <AttachmentTray
          attachments={attachmentDraft.attachments}
          onRemove={attachmentDraft.remove}
        />
        <MarkdownPreview text={draft.text} />
        <MessageTooLongNotice visible={tooLongNotice.visible} />
        <MessageLengthCounter length={wireContent.length} />
        <View
          style={[
            styles.inputPill,
            composerLayout.grown && styles.inputPillGrown,
            !sendingAllowed && styles.inputDisabled,
          ]}
        >
          <Pressable
            accessibilityHint={timeoutBlockedText ?? undefined}
            accessibilityLabel="Más opciones"
            accessibilityRole="button"
            accessibilityState={{ disabled: !sendingAllowed || timeoutBlocked }}
            disabled={!sendingAllowed && !timeoutBlocked}
            hitSlop={COMPOSER_HIT_SLOP}
            onPress={timeoutBlocked ? alertTimeoutBlocked : () => setPlusMenuOpen(true)}
            style={[styles.plus, timeoutBlocked && styles.composerIconBlocked]}
          >
            <PlusIcon size={16} strokeWidth={1.2} />
          </Pressable>
          {channel.type === 'TEXT' && (timeoutBlocked || !hasSendPermission || sendDenied) && (
            <Text
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[styles.banIcon, timeoutBlocked && styles.banIconTimeout]}
            >
              ⊘
            </Text>
          )}
          {timeoutBlocked ? (
            // Aislado: en lugar del TextInput (que no se puede editar) un campo de solo
            // lectura del MISMO tamaño (flex 1, minWidth 0, alto de una línea del input),
            // con el texto corto en una sola línea. Tocarlo explica por qué no puede escribir.
            <Pressable
              accessibilityHint={timeoutBlockedText ?? undefined}
              accessibilityLabel={`Mensaje para #${channel.name}`}
              accessibilityState={{ disabled: true }}
              onPress={alertTimeoutBlocked}
              style={styles.inputTimeout}
              testID="composer-timeout-field"
            >
              <Text ellipsizeMode="tail" numberOfLines={1} style={styles.inputTimeoutText}>
                {composerTimeoutShortNotice}
              </Text>
            </Pressable>
          ) : (
            <TextInput
              accessibilityLabel={`Mensaje para #${channel.name}`}
              accessibilityHint={
                !sendingAllowed
                  ? !hasSendPermission || sendDenied
                    ? 'No tenés permiso para enviar mensajes en este canal'
                    : 'Envío bloqueado hasta comprobar los permisos'
                  : undefined
              }
              accessibilityState={{ disabled: !sendingAllowed }}
              editable={sendingAllowed}
              multiline
              onChangeText={(text) => {
                setDraft((current) => updateMentionDraft(current, text));
                if (sendingAllowed && text.trim().length > 0) notifyTyping();
              }}
              onContentSizeChange={composerLayout.onContentSizeChange}
              onLayout={composerLayout.onLayout}
              onSelectionChange={(event) => setCursor(event.nativeEvent.selection.start)}
              // Corto y recortado al ancho: en Android el placeholder de un campo multilínea
              // no se corta solo y, si no entra, la caja vacía crece a dos líneas.
              placeholder={fitPlaceholder(
                channel.type === 'TEXT' && (!hasSendPermission || sendDenied)
                  ? `No podés enviar mensajes en #${channel.name}`
                  : !sendingAllowed
                    ? 'Comprobando permisos…'
                    : `Mensaje en #${channel.name}`,
                composerLayout.inputWidth,
                COMPOSER_FONT_SIZE,
              )}
              placeholderTextColor={colors.textTertiary}
              ref={inputRef}
              style={styles.input}
              value={draft.text}
            />
          )}
          {/* Emojis y GIFs: siempre, entre el campo y Enviar (como en la web). Sin permiso
              se ve deshabilitado; aislado, también, y tocarlo avisa por qué. */}
          <Pressable
            accessibilityHint={timeoutBlockedText ?? undefined}
            accessibilityLabel="Emojis y GIFs"
            accessibilityRole="button"
            accessibilityState={{ disabled: !sendingAllowed || timeoutBlocked }}
            disabled={!sendingAllowed && !timeoutBlocked}
            hitSlop={COMPOSER_HIT_SLOP}
            onPress={
              timeoutBlocked
                ? alertTimeoutBlocked
                : () => setPickerTab(rememberedComposerPickerTab(['emoji', 'custom', 'gif']))
            }
            style={[
              styles.composerIcon,
              (!sendingAllowed || timeoutBlocked) && styles.composerIconBlocked,
            ]}
          >
            <SmileIcon size={18} />
          </Pressable>
          {/* Enviar: solo con algo para mandar. Pasado del límite se ve deshabilitado pero
              avisa por qué; aislado, avisa del aislamiento. */}
          {hasContent && (
            <Pressable
              accessibilityHint={timeoutBlockedText ?? undefined}
              accessibilityLabel="Enviar"
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSend }}
              disabled={!canSend && !timeoutBlocked && !tooLongBlocked}
              hitSlop={COMPOSER_HIT_SLOP}
              onPress={
                timeoutBlocked
                  ? alertTimeoutBlocked
                  : tooLongBlocked
                    ? tooLongNotice.show
                    : handleSend
              }
              style={({ pressed }) => [
                styles.sendButton,
                !canSend && styles.sendButtonDisabled,
                timeoutBlocked && styles.composerIconBlocked,
                pressed && canSend && styles.pressed,
              ]}
            >
              <SendIcon color={colors.textStrong} size={16} strokeWidth={1.6} />
            </Pressable>
          )}
        </View>
      </View>

      {pickerTab !== null && (
        <ComposerPickerSheet
          custom={{
            server,
            servers: userServers,
            isPremium: premium?.isPremium === true,
            onLocked: () => {
              setPickerTab(null);
              go({ name: 'premium', back: { name: 'channel', channel, server } });
            },
          }}
          onClose={() => setPickerTab(null)}
          onInsertEmoji={(emoji) => {
            setPickerTab(null);
            // Personalizado: se ve `:nombre:` y se envía `<:nombre:id>`.
            const custom = parseCustomEmojiToken(emoji);
            setDraft((current) =>
              custom
                ? appendEmojiToDraft(current, emoji, custom.name)
                : updateMentionDraft(current, `${current.text}${emoji}`),
            );
          }}
          onSendGif={(gif) => void handleSendGif(gif)}
          onTabChange={setPickerTab}
          recentEmojis={recentReactions}
          tab={pickerTab}
        />
      )}
      {/* Se montan solo abiertas: no cargan nada mientras el composer está en uso. */}
      {plusMenuOpen && (
      <ActionSheet
        onClose={() => setPlusMenuOpen(false)}
        title="Agregar al mensaje"
        visible
      >
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setPlusMenuOpen(false);
            void attachmentDraft.pick();
          }}
          style={({ pressed }) => [styles.plusMenuAction, pressed && styles.plusMenuActionPressed]}
        >
          <PlusIcon size={18} />
          <Text style={styles.plusMenuText}>Subir un archivo</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setPlusMenuOpen(false);
            setCreatingPoll(true);
          }}
          style={({ pressed }) => [styles.plusMenuAction, pressed && styles.plusMenuActionPressed]}
        >
          <PollIcon size={18} />
          <Text style={styles.plusMenuText}>Crear encuesta</Text>
        </Pressable>
      </ActionSheet>
      )}
      {creatingPoll && (
        <CreatePollSheet
          onClose={() => setCreatingPoll(false)}
          onCreate={createPoll}
          recentEmojis={recentReactions}
          visible
        />
      )}
      {votersPoll && (
        <PollVotersSheet onClose={() => setVotersMessageId(null)} poll={votersPoll} />
      )}
      <ReactionNotice message={reactionNotice.message} />
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.panel,
  },
  container: {
    flex: 1,
    backgroundColor: colors.panel,
  },
  accessState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
  },
  accessLoadingText: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  accessError: {
    color: '#f08d91',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  accessRetryButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.panelElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  accessRetryButtonPressed: {
    opacity: 0.75,
  },
  accessRetryText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },
  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: colors.panelSunken,
  },
  hashButton: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flexShrink: 1,
  },
  title: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  },
  subtitle: {
    color: colors.textTertiary,
    fontSize: 10,
    lineHeight: 12,
  },
  subtitleOffline: {
    color: colors.statusAway,
  },
  spacer: {
    flex: 1,
  },
  headerIconButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadCountBadge: {
    position: 'absolute',
    top: 1,
    right: 0,
    minWidth: 15,
    height: 15,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadCountText: {
    color: colors.textStrong,
    fontSize: 9,
    fontWeight: '700',
  },
  archivedBar: {
    borderBottomWidth: 1,
    borderBottomColor: '#4a3a1a',
    backgroundColor: '#241f14',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  archivedText: {
    color: colors.statusAway,
    fontSize: 12,
  },
  welcome: {
    gap: 18,
  },
  heroAvatar: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroHash: {
    color: colors.textStrong,
    fontSize: 28,
    lineHeight: 30,
    fontWeight: '600',
    includeFontPadding: false,
  },
  welcomeTitle: {
    color: colors.text,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '600',
    marginTop: 4,
  },
  welcomeText: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginTop: -8,
  },
  errorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: '#58383d',
    backgroundColor: '#24191d',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  errorText: {
    flex: 1,
    color: '#f08d91',
    fontSize: 12,
  },
  retry: {
    color: colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  list: {
    paddingHorizontal: 18,
    paddingTop: 22,
    paddingBottom: 16,
    gap: 20,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  rowAccepted: {
    marginLeft: -(2 + spacing.sm),
    marginVertical: -spacing.xs,
    borderLeftWidth: 2,
    borderLeftColor: colors.green,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(34, 197, 94, 0.08)',
    paddingLeft: spacing.sm,
    paddingVertical: spacing.xs,
  },
  acceptedMark: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 2,
  },
  acceptedMarkText: {
    color: colors.green,
    fontSize: 11,
    fontWeight: '600',
  },
  acceptedBanner: {
    alignItems: 'center',
    backgroundColor: 'rgba(34, 197, 94, 0.08)',
    borderBottomColor: 'rgba(34, 197, 94, 0.2)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  acceptedBannerText: {
    color: colors.green,
    flex: 1,
    fontSize: 12,
  },
  acceptedBannerAction: {
    color: colors.green,
    fontSize: 12,
    fontWeight: '700',
  },
  rowFocused: {
    marginHorizontal: -spacing.sm,
    marginVertical: -spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    backgroundColor: 'rgba(124, 92, 252, 0.10)',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: 'rgba(167, 139, 250, 0.5)',
  },
  messageBody: {
    flex: 1,
    gap: 4,
  },
  messageHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  pinnedMark: {
    alignItems: 'center',
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 2,
  },
  author: {
    flexShrink: 1,
    fontWeight: '600',
    fontSize: 14,
    lineHeight: 20,
  },
  // "Tú": en el color del texto (como en la web), con el peso de los demás nombres.
  authorOwn: {
    color: colors.text,
  },
  timestamp: {
    flexShrink: 0,
    color: colors.textTertiary,
    fontSize: 11,
    lineHeight: 14,
  },
  content: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  contentFailed: {
    color: '#f08d91',
  },
  // El chip sale hacia afuera con márgenes negativos (igual al padding y al borde) para que el
  // contenido quede alineado con las filas sin mención y el avatar no toque el borde.
  rowMentioned: {
    marginLeft: -(2 + spacing.sm),
    marginVertical: -spacing.xs,
    borderLeftWidth: 2,
    borderLeftColor: colors.accent,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(124, 92, 252, 0.12)',
    paddingLeft: spacing.sm,
    paddingVertical: spacing.xs,
  },
  contentMentioned: {
    color: colors.textStrong,
  },
  reactionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  reactionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: colors.panelElevated,
  },
  reactionChipMine: {
    borderColor: colors.accent,
    backgroundColor: 'rgba(124, 92, 252, 0.18)',
  },
  reactionChipPressed: {
    opacity: 0.7,
  },
  reactionEmoji: {
    fontSize: 15,
  },
  reactionCount: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  reactionCountMine: {
    color: colors.textStrong,
  },
  addReactionChip: {
    minWidth: 30,
    justifyContent: 'center',
  },
  addReactionText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: '700',
  },
  reactionsErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  reactionsErrorText: {
    flexShrink: 1,
    color: '#f08d91',
    fontSize: 11,
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  reactionSheet: {
    width: '100%',
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderTopWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.lg,
    backgroundColor: colors.panel,
  },
  sheetTitle: {
    color: colors.textStrong,
    fontSize: 16,
    fontWeight: '800',
  },
  sheetSubtitle: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  quickReactions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  quickReactionButton: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.panelElevated,
  },
  quickReactionButtonPressed: {
    opacity: 0.7,
  },
  quickReactionEmoji: {
    fontSize: 26,
  },
  moreReactionsButton: {
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  moreReactionsText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  sheetCancel: {
    marginTop: spacing.xs,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  replyActionText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  replyPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 2,
  },
  replyGlyph: {
    color: colors.textTertiary,
    fontSize: 12,
  },
  replyText: {
    flex: 1,
    color: colors.textMuted,
    fontSize: 12,
  },
  replyAuthor: {
    color: colors.text,
    fontWeight: '600',
  },
  replyDeleted: {
    fontStyle: 'italic',
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.panelElevated,
  },
  replyBannerText: {
    flex: 1,
    color: colors.textMuted,
    fontSize: 12,
  },
  replyBannerName: {
    color: colors.text,
    fontWeight: '700',
  },
  replyBannerButton: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
  },
  replyBannerMention: {
    color: colors.accentSoft,
    fontSize: 12,
    fontWeight: '800',
  },
  replyBannerMentionOff: {
    color: colors.textTertiary,
  },
  replyBannerClose: {
    color: colors.textMuted,
    fontSize: 14,
  },
  reportMessageText: {
    color: '#f08d91',
    fontSize: 15,
    fontWeight: '700',
  },
  sheetCancelText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  mention: {
    color: '#c7c9ff',
    fontWeight: '700',
  },
  mentionOwn: {
    color: colors.accent,
  },
  mentionRole: {
    color: '#f0d38b',
    fontWeight: '700',
  },
  mentionEveryone: {
    color: '#ffd166',
    fontWeight: '700',
  },
  mentionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: 'rgba(98, 102, 232, 0.16)',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  mentionBannerOpen: { flex: 1 },
  mentionBannerText: {
    flex: 1,
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  mentionBannerDismiss: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  mentionScroller: {
    maxHeight: 220,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.panelElevated,
  },
  mentionList: {
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  mentionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    backgroundColor: colors.input,
  },
  mentionChipAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  mentionChipText: {
    flex: 1,
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },
  commandText: {
    flex: 1,
    minWidth: 0,
  },
  commandUsage: {
    color: colors.textMuted,
    fontWeight: '400',
  },
  commandDescription: {
    color: colors.textMuted,
    fontSize: 11,
  },
  mentionChipKind: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  deletedText: {
    color: colors.textMuted,
    fontSize: 13,
    fontStyle: 'italic',
  },
  empty: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
  // Sin fondo propio: sobre el fondo del chat solo se ve la píldora, con poco aire arriba.
  composer: {
    paddingHorizontal: 14,
    paddingTop: COMPOSER_EDGE_GAP,
  },
  // Una línea: +, el campo, Enviar y Emoji miden lo mismo (32) y quedan centrados. Cuando
  // el texto crece, los botones bajan junto a la última línea (como `items-end` en la web).
  inputPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: radius.full,
    paddingHorizontal: 6,
    paddingVertical: 6,
    backgroundColor: colors.panelElevated,
  },
  inputPillGrown: { alignItems: 'flex-end' },
  plusMenuAction: {
    alignItems: 'center',
    borderRadius: radius.md,
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  plusMenuActionPressed: { backgroundColor: colors.panelElevated },
  plusMenuText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  plus: {
    width: COMPOSER_CONTROL_SIZE,
    height: COMPOSER_CONTROL_SIZE,
    borderRadius: COMPOSER_CONTROL_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2e2e36',
  },
  inputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    backgroundColor: colors.input,
  },
  inputDisabled: {
    backgroundColor: colors.panelElevated,
    borderColor: colors.border,
  },
  banIcon: { color: colors.textMuted, fontSize: 22, paddingLeft: spacing.sm },
  // Aislado: el mismo amarillo de aviso que el cartel de la barra de voz.
  banIconTimeout: { color: colors.warning },
  // Campo del aislado: mismo lugar y alto que `input` (6 + 19 + 6) para que la barra no
  // cambie de tamaño; minWidth 0 deja que el texto se recorte en vez de empujar los íconos.
  inputTimeout: {
    flex: 1,
    minWidth: 0,
    minHeight: COMPOSER_CONTROL_SIZE,
    justifyContent: 'center',
    paddingTop: 6,
    paddingBottom: 6,
  },
  inputTimeoutText: {
    color: colors.warning,
    fontSize: COMPOSER_FONT_SIZE,
    lineHeight: COMPOSER_LINE_HEIGHT,
  },
  // Emoji: la misma caja que + y Enviar, sin fondo (como en la web).
  composerIcon: {
    width: COMPOSER_CONTROL_SIZE,
    height: COMPOSER_CONTROL_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerIconBlocked: { opacity: 0.5 },
  sheetTimeoutNotice: {
    color: colors.warning,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    marginVertical: spacing.md,
  },
  reactionChipLocked: { opacity: 0.5 },
  input: { ...composerInputStyle, color: colors.text },
  sendButton: {
    width: COMPOSER_CONTROL_SIZE,
    height: COMPOSER_CONTROL_SIZE,
    borderRadius: COMPOSER_CONTROL_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  sendButtonDisabled: {
    backgroundColor: colors.borderStrong,
  },
  pressed: {
    backgroundColor: colors.accentHover,
  },
});
