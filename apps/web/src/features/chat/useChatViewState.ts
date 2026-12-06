import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type Dispatch,
  type KeyboardEvent,
  type SetStateAction,
} from 'react';
import {
  customEmojiLabel,
  customEmojisToText,
  emojiQueryAt,
  encodeCustomEmojis,
  encodeMentions,
  getMySubscription,
  getServerEmojis,
  getServers,
  isPinnableMessage,
  mayContainEmojiShortcode,
  rememberCustomEmojis,
  useEmojiSuggestions,
  toggleReactionLocally,
  type CustomReactionEmoji,
  type EmojiSuggestion,
  validateAttachmentFile,
  attachmentBlobContentError,
  ATTACHMENT_MAX_BYTES,
  uploadAttachment,
  type PickedMention,
} from '@discordia/core';
import type { Channel, Message, MessageAttachment, Role, User } from '../../types';
import { showToast, useUIStore } from '../../app/uiStore';

export {
  QUICK_EMOJIS,
  POPULAR_EMOJIS,
  EMOJI_CATEGORIES,
  type EmojiCategory,
} from '@discordia/core';

/**
 * Limpia caracteres nulos \x00 para evitar fallos de persistencia en PostgreSQL.
 */
export function sanitizeText(raw: string): string {
  // eslint-disable-next-line no-control-regex -- el \x00 es justamente lo que se quiere sacar
  return raw.replace(/\x00/g, '');
}

/** A quién se puede mencionar en un canal de servidor (#46). En los DMs no hay: se sugieren los usuarios conocidos. */
export interface Mentionables {
  /** Miembros del servidor. */
  members: User[];
  /** Roles del servidor, sin el por defecto (a ese se lo menciona con @everyone). */
  roles: Role[];
  /** MENTION_EVERYONE en el canal: solo así se ofrecen @everyone y los roles (Chat-Engine lo vuelve a validar). */
  canMentionEveryone: boolean;
  /** Roles propios en el servidor, para resaltar los mensajes que mencionan a uno de ellos. */
  myRoleIds: string[];
}

/** Chat directo: con quién, y el id de la conversación. null: todavía no existe, nace con el primer mensaje. */
export interface DirectChat {
  conversationId: string | null;
  user: User;
}

export type MentionCandidate =
  | { kind: 'user'; key: string; label: string; token: string; user: User }
  | { kind: 'role'; key: string; label: string; token: string; role: Role }
  | { kind: 'everyone'; key: string; label: string; token: string };

/** Cómo se muestra un usuario en una mención: su username, o el nombre si todavía no llegó su perfil. */
export function mentionLabel(user: User): string {
  return user.username && user.username !== user.id ? user.username : user.displayName;
}

const MAX_USER_CANDIDATES = 5;
const MAX_ROLE_CANDIDATES = 3;

const NO_CUSTOM_EMOJIS: CustomReactionEmoji[] = [];

// Emojis de cada servidor ya pedidos, por unos segundos: el autocompletado los usa en cada tecla
const EMOJI_CACHE_MS = 30_000;
const emojiCache = new Map<string, { at: number; emojis: CustomReactionEmoji[] }>();

async function loadServerEmojis(serverId: string): Promise<CustomReactionEmoji[]> {
  const cached = emojiCache.get(serverId);
  if (cached && Date.now() - cached.at < EMOJI_CACHE_MS) return cached.emojis;
  const { emojis } = await getServerEmojis(serverId);
  const list = emojis.map((e) => ({ id: e.id, name: e.name, imageUrl: e.imageUrl, animated: e.animated }));
  emojiCache.set(serverId, { at: Date.now(), emojis: list });
  return list;
}

// Si tiene Premium y sus servidores, por el mismo rato: se piden al abrir el autocompletado y al enviar
let premiumCache: { at: number; premium: boolean; serverIds: string[] } | null = null;

async function loadPremiumScope(): Promise<{ premium: boolean; serverIds: string[] }> {
  if (premiumCache && Date.now() - premiumCache.at < EMOJI_CACHE_MS) return premiumCache;
  // La suscripción vigente (cancelada incluida, hasta que vence) es tener Premium. Si falla, se toma sin Premium
  const premium = Boolean(await getMySubscription().catch(() => null));
  const serverIds = premium ? (await getServers().catch(() => [])).map((server) => server.id) : [];
  premiumCache = { at: Date.now(), premium, serverIds };
  return premiumCache;
}

/** Vacía los cachés de emojis y de Premium (para las pruebas). */
export function forgetEmojiCaches(): void {
  emojiCache.clear();
  premiumCache = null;
}

/**
 * Los emojis que el usuario puede usar en un canal de `serverId`, con las reglas de Server-Roles (ADR-011 de
 * Payments): sin Premium, los del servidor que no son animados; con Premium, todos los de cada servidor del que es
 * miembro. Los del servidor del canal van primero: con dos del mismo nombre, gana el suyo.
 */
async function loadUsableEmojis(serverId: string): Promise<CustomReactionEmoji[]> {
  const [own, scope] = await Promise.all([loadServerEmojis(serverId), loadPremiumScope()]);
  if (!scope.premium) return own.filter((emoji) => !emoji.animated);
  const others = await Promise.all(
    scope.serverIds.filter((id) => id !== serverId).map((id) => loadServerEmojis(id).catch(() => []))
  );
  return [...own, ...others.flat()];
}

export interface ChatViewStateOptions {
  channel?: Channel | null;
  directChat?: DirectChat | null;
  messages?: Message[];
  currentUserId?: string;
  users?: Record<string, User>;
  mentionables?: Mentionables;
  onSendMessage?: (content: string, attachment?: MessageAttachment, replyToId?: string) => void;
  onToggleReaction?: (messageId: string, emoji: string, custom?: CustomReactionEmoji) => void;
  onDeleteMessage?: (messageId: string) => void;
  onEditMessage?: (messageId: string, newContent: string) => void;
  /** Fija o desfija (usePinMessage de core). Sin esto, el fijado es solo local. */
  onPinMessage?: (message: Message) => void;
  /** Fijados que trae el servidor (usePinnedMessagesQuery). Sin esto, salen de los mensajes cargados. */
  pinnedMessages?: Message[];
  /** Si el usuario puede fijar acá (canPinMessages de core). Por defecto sí, para el modo local. */
  canPinMessages?: boolean;
  /**
   * Tamaño máximo de un adjunto: el del servidor del canal (attachmentLimitFor de core, 25 MB con nivel 2 de
   * mejoras). Por defecto 10 MB, el de los DMs.
   */
  attachmentMaxBytes?: number;
}

/**
 * Estado y acciones del chat (mensajes, escritura, respuestas, edición, reacciones, menciones, fijados),
 * compartidos por la vista del rediseño (ChatView) y la anterior (legacy/LegacyChatView). Sin los
 * callbacks, las acciones se aplican solo en local.
 */
export function useChatViewState({
  channel,
  directChat,
  messages: externalMessages,
  currentUserId,
  users = {},
  mentionables,
  onSendMessage,
  onToggleReaction,
  onDeleteMessage,
  onEditMessage,
  onPinMessage,
  pinnedMessages: serverPinnedMessages,
  canPinMessages = true,
  attachmentMaxBytes = ATTACHMENT_MAX_BYTES,
}: ChatViewStateOptions) {
  // Inicialización de mensajes locales
  const initialList = useMemo(() => {
    if (externalMessages) return externalMessages;
    if (channel) return [];
    return [];
  }, [externalMessages, channel]);

  const [localMessages, setLocalMessages] = useState<Message[]>(initialList);

  useEffect(() => {
    setLocalMessages(initialList);
  }, [initialList]);

  // Estado del composer y acciones
  const [inputText, setInputText] = useState('');
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [attachment, setAttachment] = useState<MessageAttachment | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Menús flotantes e interactivos
  const [isEmojiPickerOpen, setIsEmojiPickerOpenRaw] = useState(false);
  const [isPinnedPanelOpen, setIsPinnedPanelOpen] = useState(false);
  const [activeContextMenuMessageId, setActiveContextMenuMessageIdRaw] = useState<string | null>(null);
  const [reactionPickerMessageId, setReactionPickerMessageIdRaw] = useState<string | null>(null);

  const setIsEmojiPickerOpen: Dispatch<SetStateAction<boolean>> = useCallback((action) => {
    setIsEmojiPickerOpenRaw((prev) => {
      const next = typeof action === 'function' ? action(prev) : action;
      if (next) {
        setActiveContextMenuMessageIdRaw(null);
        setReactionPickerMessageIdRaw(null);
      }
      return next;
    });
  }, []);

  const setActiveContextMenuMessageId: Dispatch<SetStateAction<string | null>> = useCallback((action) => {
    setActiveContextMenuMessageIdRaw((prev) => {
      const next = typeof action === 'function' ? action(prev) : action;
      if (next) {
        setIsEmojiPickerOpenRaw(false);
        setReactionPickerMessageIdRaw(null);
      }
      return next;
    });
  }, []);

  const setReactionPickerMessageId: Dispatch<SetStateAction<string | null>> = useCallback((action) => {
    setReactionPickerMessageIdRaw((prev) => {
      const next = typeof action === 'function' ? action(prev) : action;
      if (next) {
        setIsEmojiPickerOpenRaw(false);
        setActiveContextMenuMessageIdRaw(null);
      }
      return next;
    });
  }, []);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionCursorIndex, setMentionCursorIndex] = useState<number>(-1);
  const [activeMentionIndex, setActiveMentionIndex] = useState(0);
  // Menciones elegidas en el autocompletado: se ven como @label y se envían como token
  const [pickedMentions, setPickedMentions] = useState<PickedMention[]>([]);
  // Emojis personalizados elegidos del selector: se ven como :nombre: y se envían como token
  const [pickedEmojis, setPickedEmojis] = useState<CustomReactionEmoji[]>([]);

  // Autocompletado de :emoji: (como el de @). Los Unicode en todos lados; los personalizados solo en canales (un DM
  // no tiene servidor)
  const emojiServerId = channel?.serverId ?? null;
  const [emojiQuery, setEmojiQuery] = useState<{ query: string; start: number } | null>(null);
  const [activeEmojiIndex, setActiveEmojiIndex] = useState(0);
  const [serverEmojiList, setServerEmojiList] = useState<CustomReactionEmoji[]>([]);
  // Emojis del mensaje que se está editando (los de su copia): para volver a pasarlos a token al guardar
  const [editEmojis, setEditEmojis] = useState<CustomReactionEmoji[]>([]);

  const composerInputRef = useRef<HTMLInputElement | null>(null);

  // Al empezar a escribir `:xx` se traen (o se reusan) los emojis que puede usar: los del servidor o, con Premium, de todos
  const emojiQueryActive = emojiQuery !== null;
  useEffect(() => {
    if (!emojiQueryActive || !emojiServerId) return;
    let cancelled = false;
    loadUsableEmojis(emojiServerId)
      .then((list) => {
        if (!cancelled) setServerEmojiList(list);
      })
      .catch(() => {
        // Sin la lista no hay sugerencias, y escribir el emoji a mano no se rompe
      });
    return () => {
      cancelled = true;
    };
  }, [emojiQueryActive, emojiServerId]);

  const emojiCandidates: EmojiSuggestion[] = useEmojiSuggestions(
    emojiServerId ? serverEmojiList : NO_CUSTOM_EMOJIS,
    emojiQuery?.query ?? null
  );

  // Los :nombre: escritos a mano (o heredados de una edición) se pasan a token con los emojis del servidor. Solo se
  // piden al servidor si el texto puede tener alguno: si no, el envío sigue siendo inmediato
  const needsEmojiLookup = (text: string) => Boolean(emojiServerId) && mayContainEmojiShortcode(text);
  const encodeWithServerEmojis = async (text: string, known: CustomReactionEmoji[]): Promise<string> => {
    try {
      return encodeCustomEmojis(text, [...known, ...(await loadUsableEmojis(emojiServerId as string))]);
    } catch {
      return encodeCustomEmojis(text, known);
    }
  };

  // Título e información de cabecera
  const chatTitle = channel ? channel.name : directChat?.user.displayName || 'Chat';
  const chatTopic = channel?.topic || directChat?.user.customStatus || 'No topic set.';
  const isDirectMessage = Boolean(directChat);
  // Subir un adjunto exige el id de un canal o conversación: el primer mensaje de un DM es solo texto
  const attachmentChannelId = channel?.id ?? directChat?.conversationId ?? null;

  // Autocompletado de @: miembros y, con MENTION_EVERYONE, roles y @everyone
  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    if (mentionQuery === null) return [];
    const query = mentionQuery.toLowerCase();
    const matches = (...texts: string[]) => texts.some((t) => t.toLowerCase().includes(query));
    const people = mentionables ? mentionables.members : Object.values(users);
    const candidates: MentionCandidate[] = people
      .filter((u) => matches(u.username, u.displayName))
      .slice(0, MAX_USER_CANDIDATES)
      .map((user) => ({ kind: 'user', key: `user:${user.id}`, label: mentionLabel(user), token: `<@${user.id}>`, user }));
    if (mentionables?.canMentionEveryone) {
      mentionables.roles
        .filter((role) => matches(role.name))
        .slice(0, MAX_ROLE_CANDIDATES)
        .forEach((role) => candidates.push({ kind: 'role', key: `role:${role.id}`, label: role.name, token: `<@&${role.id}>`, role }));
      if ('everyone'.startsWith(query)) {
        candidates.push({ kind: 'everyone', key: 'everyone', label: 'everyone', token: '@everyone' });
      }
    }
    return candidates;
  }, [mentionQuery, users, mentionables]);

  // Manejo de entrada de texto con detección de '@'
  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInputText(val);

    const cursorPos = e.target.selectionStart || 0;
    const textBeforeCursor = val.slice(0, cursorPos);
    const atIndex = textBeforeCursor.lastIndexOf('@');

    const emojiAt = emojiQueryAt(val, cursorPos);
    if (emojiAt?.query !== emojiQuery?.query) setActiveEmojiIndex(0);
    setEmojiQuery(emojiAt);

    if (atIndex !== -1 && !textBeforeCursor.slice(atIndex).includes(' ')) {
      const query = textBeforeCursor.slice(atIndex + 1);
      setMentionQuery(query);
      setMentionCursorIndex(atIndex);
      setActiveMentionIndex(0);
    } else {
      setMentionQuery(null);
      setMentionCursorIndex(-1);
    }
  };

  // Elegir una sugerencia: un Unicode queda como el carácter; uno personalizado como :nombre: (se pasa a token al enviar)
  const handleSelectEmoji = (suggestion: EmojiSuggestion) => {
    if (!emojiQuery) return;
    const before = inputText.slice(0, emojiQuery.start);
    const after = inputText.slice(emojiQuery.start + emojiQuery.query.length + 1);
    if (suggestion.kind === 'custom') {
      const emoji = suggestion.emoji;
      rememberCustomEmojis([emoji]);
      setPickedEmojis((prev) => (prev.some((e) => e.id === emoji.id) ? prev : [...prev, emoji]));
    }
    const inserted = suggestion.kind === 'custom' ? customEmojiLabel(suggestion.emoji) : suggestion.emoji.unicode;
    setInputText(`${before}${inserted} ${after.replace(/^ /, '')}`);
    setEmojiQuery(null);
    composerInputRef.current?.focus();
  };

  const handleSelectMention = (candidate: MentionCandidate) => {
    if (mentionCursorIndex === -1) return;
    const before = inputText.slice(0, mentionCursorIndex);
    const after = inputText.slice(mentionCursorIndex + (mentionQuery?.length || 0) + 1);
    const completed = `${before}@${candidate.label} ${after}`;
    setInputText(completed);
    if (candidate.kind !== 'everyone') {
      setPickedMentions((prev) => [...prev, { label: candidate.label, token: candidate.token }]);
    }
    setMentionQuery(null);
    setMentionCursorIndex(-1);
    composerInputRef.current?.focus();
  };

  // Un emoji personalizado elegido del selector: se agrega como :nombre: y se convierte al enviar
  const handlePickCustomEmoji = (emoji: CustomReactionEmoji) => {
    rememberCustomEmojis([emoji]);
    setInputText((prev) => prev + customEmojiLabel(emoji) + ' ');
    setPickedEmojis((prev) => (prev.some((e) => e.id === emoji.id) ? prev : [...prev, emoji]));
    setIsEmojiPickerOpen(false);
    composerInputRef.current?.focus();
  };

  // Envío de mensaje
  const handleSend = async () => {
    if (isUploading) return;
    // Lo elegido en el autocompletado y, si se escribió a mano, el @username de un miembro
    const typed = (mentionables?.members ?? []).map((u) => ({ label: mentionLabel(u), token: `<@${u.id}>` }));
    const withMentions = encodeMentions(sanitizeText(inputText.trim()), [...pickedMentions, ...typed]);
    const sanitized = needsEmojiLookup(withMentions)
      ? await encodeWithServerEmojis(withMentions, pickedEmojis)
      : encodeCustomEmojis(withMentions, pickedEmojis);
    if (!sanitized && !attachment && !pendingFile) return;

    let finalAttachment = attachment;

    if (pendingFile && attachmentChannelId) {
      try {
        setIsUploading(true);
        const uploaded = await uploadAttachment(attachmentChannelId, pendingFile);
        finalAttachment = uploaded;
      } catch (err: unknown) {
        setIsUploading(false);
        const msg = (err instanceof Error && err.message) || 'No se pudo subir el archivo.';
        showToast(msg, 'danger');
        return;
      } finally {
        setIsUploading(false);
      }
    }

    if (onSendMessage) {
      onSendMessage(sanitized, finalAttachment || undefined, replyingTo?.id);
    } else {
      const authorUser = users[currentUserId || ''] || {
        id: currentUserId,
        username: 'currentUser',
        displayName: 'Current User',
        status: 'online',
      };

      const newMsg: Message = {
        id: `msg-${Date.now()}`,
        channelId: attachmentChannelId || 'ch-custom',
        authorId: currentUserId || '',
        author: authorUser,
        content: sanitized,
        timestamp: new Date().toISOString(),
        type: 'normal',
        reactions: [],
        attachments: finalAttachment ? [finalAttachment] : undefined,
        replyToId: replyingTo?.id || null,
        replyTo: replyingTo || null,
      };

      setLocalMessages((prev) => [...prev, newMsg]);
    }

    setInputText('');
    setPickedMentions([]);
    setPickedEmojis([]);
    setPendingFile(null);
    setAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setReplyingTo(null);
    setIsEmojiPickerOpen(false);
    setMentionQuery(null);
    setEmojiQuery(null);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (emojiCandidates.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActiveEmojiIndex((i) => (i + step + emojiCandidates.length) % emojiCandidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        handleSelectEmoji(emojiCandidates[Math.min(activeEmojiIndex, emojiCandidates.length - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setEmojiQuery(null);
        return;
      }
    }
    // Con el autocompletado abierto: flechas para moverse, Enter o Tab para elegir
    if (mentionCandidates.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActiveMentionIndex((i) => (i + step + mentionCandidates.length) % mentionCandidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        handleSelectMention(mentionCandidates[Math.min(activeMentionIndex, mentionCandidates.length - 1)]);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    } else if (e.key === 'Escape') {
      // Marcado solo si cerró algo: si no, el Escape le queda al panel del hilo (lo cierra)
      if (replyingTo || mentionQuery !== null) e.preventDefault();
      setReplyingTo(null);
      setMentionQuery(null);
    }
  };

  // Reacciones a mensajes
  const handleToggleReaction = (messageId: string, emoji: string, custom?: CustomReactionEmoji) => {
    if (onToggleReaction) {
      if (custom) onToggleReaction(messageId, emoji, custom);
      else onToggleReaction(messageId, emoji);
      return;
    }

    setLocalMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId
          ? { ...msg, reactions: toggleReactionLocally(msg.reactions, currentUserId || '', emoji, custom) }
          : msg
      )
    );
    setReactionPickerMessageId(null);
  };

  // Edición de mensaje
  const handleStartEdit = (msg: Message) => {
    setEditingMessageId(msg.id);
    // Se edita como se escribió: :nombre:, no el token. Al guardar se vuelve a pasar a token
    rememberCustomEmojis(msg.emojis);
    setEditEmojis((msg.emojis ?? []).map((e) => ({ id: e.id, name: e.name, imageUrl: e.imageUrl, animated: e.animated })));
    setEditContent(customEmojisToText(msg.content));
    setActiveContextMenuMessageId(null);
  };

  const handleSaveEdit = async (messageId: string) => {
    const typed = sanitizeText(editContent.trim());
    if (!typed) return;
    const sanitized = needsEmojiLookup(typed)
      ? await encodeWithServerEmojis(typed, editEmojis)
      : encodeCustomEmojis(typed, editEmojis);

    if (onEditMessage) {
      onEditMessage(messageId, sanitized);
    } else {
      setLocalMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? { ...m, content: sanitized, editedTimestamp: new Date().toISOString() }
            : m
        )
      );
    }
    setEditingMessageId(null);
    setEditContent('');
    setEditEmojis([]);
  };

  // Eliminación de mensaje
  const handleDeleteMessage = (messageId: string) => {
    if (onDeleteMessage) {
      onDeleteMessage(messageId);
    } else {
      setLocalMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, type: 'deleted', content: '' } : m))
      );
    }
    setActiveContextMenuMessageId(null);
  };

  const promptDeleteMessage = (messageId: string) => {
    setActiveContextMenuMessageId(null);
    useUIStore.getState().openConfirm('delete-message', 'este mensaje', '', () => {
      handleDeleteMessage(messageId);
    });
  };

  // Fijado de mensaje
  const canPin = (msg: Message) => canPinMessages && isPinnableMessage(msg);
  const handleTogglePin = (msg: Message) => {
    if (onPinMessage) {
      onPinMessage(msg);
    } else {
      setLocalMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, isPinned: !m.isPinned } : m))
      );
    }
    setActiveContextMenuMessageId(null);
  };

  // Copiar texto
  const handleCopyText = (content: string, id: string) => {
    navigator.clipboard.writeText(content);
    setCopiedMessageId(id);
    setTimeout(() => setCopiedMessageId(null), 2000);
    setActiveContextMenuMessageId(null);
  };

  const handleAttachClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Extensión, tipo declarado y tamaño; después, el contenido real (un .exe renombrado a .png no pasa)
    const error =
      validateAttachmentFile({ name: file.name, type: file.type, size: file.size }, attachmentMaxBytes) ??
      (await attachmentBlobContentError(file, file.name));

    if (error) {
      showToast(error, 'danger');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setPendingFile(file);
    setAttachment({
      id: `preview-${Date.now()}`,
      name: file.name,
      size: file.size,
      type: file.type,
      url: URL.createObjectURL(file),
    });
  };

  const handleRemoveAttachment = () => {
    setPendingFile(null);
    setAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Simular adjuntar archivo
  const handleAttachMock = () => {
    const mockAtt: MessageAttachment = {
      id: `att-${Date.now()}`,
      name: 'discordia-preview.png',
      url: '',
      size: '1.2 MB',
      type: 'image/png',
    };
    setAttachment(mockAtt);
  };

  // Mensajes fijados
  const localPinnedMessages = useMemo(() => localMessages.filter((m) => m.isPinned), [localMessages]);
  const pinnedMessages = serverPinnedMessages ?? localPinnedMessages;

  return {
    localMessages,
    chatTitle,
    chatTopic,
    isDirectMessage,
    canAttach: attachmentChannelId !== null,
    inputText,
    setInputText,
    replyingTo,
    setReplyingTo,
    editingMessageId,
    setEditingMessageId,
    editContent,
    setEditContent,
    attachment,
    setAttachment,
    pendingFile,
    isUploading,
    fileInputRef,
    isEmojiPickerOpen,
    setIsEmojiPickerOpen,
    isPinnedPanelOpen,
    setIsPinnedPanelOpen,
    activeContextMenuMessageId,
    setActiveContextMenuMessageId,
    reactionPickerMessageId,
    setReactionPickerMessageId,
    copiedMessageId,
    mentionQuery,
    setMentionQuery,
    mentionCandidates,
    activeMentionIndex,
    composerInputRef,
    pinnedMessages,
    handleInputChange,
    handleSelectMention,
    handleSend,
    handleKeyDown,
    handleToggleReaction,
    handleStartEdit,
    handleSaveEdit,
    handlePickCustomEmoji,
    emojiQuery,
    emojiCandidates,
    activeEmojiIndex,
    handleSelectEmoji,
    handleDeleteMessage,
    promptDeleteMessage,
    handleTogglePin,
    canPin,
    canPinMessages,
    handleCopyText,
    handleAttachMock,
    handleAttachClick,
    handleFileChange,
    handleRemoveAttachment,
  };
}

export type ChatViewState = ReturnType<typeof useChatViewState>;
