import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Keyboard, KeyboardAvoidingView, Platform, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAuth, useData, useUI } from '../providers/AppProviders'
import { makeStyles } from '../theme'
import { Bell, Pin, Search, Settings } from 'lucide-react-native'
import { Background, ConnectionBanner, EmptyState, IconButton, ServerIcon, Skeleton, ActionLink, Text, keyboardAvoidingBehavior } from '../ui'
import type { Channel, Message, User } from '../types'
import ChannelActionModals from './channels/ChannelActionModals'
import ChannelList from './channels/ChannelList'
import ChatHeader from './chat/ChatHeader'
import Composer, { type PendingAttachment } from './chat/Composer'
import { quotePreview } from './chat/ReplyQuote'
import ConfirmModal from './shared/ConfirmModal'
import { NotificationLevelModal } from './shared/NotificationLevelModal'
import { notificationChannelName } from '../utils/notifications'
import InviteModal from './servers/InviteModal'
import CreateChannelModal from './channels/CreateChannelModal'
import CreateCategoryModal from './channels/CreateCategoryModal'
import CreateServerModal from './servers/CreateServerModal'
import MessageList from './chat/MessageList'
import ThreadScreen, { type OpenThread } from './chat/ThreadScreen'
import { NotificationsTab } from './shell/NotificationsTab'
import MessageActionsModal from './chat/MessageActionsModal'
import ReportModal, { type ReportTarget } from './reports/ReportModal'
import PinnedMessagesModal from './chat/PinnedMessagesModal'
import MessageSearchModal from './chat/MessageSearchModal'
import EditMessageModal from './chat/EditMessageModal'
import EditProfileModal from './profile/EditProfileModal'
import PublicProfileModal from './profile/PublicProfileModal'
import FriendsTab from './friends/FriendsTab'
import Toast from './shared/Toast'
import {
  SERVER_SETTINGS_SECTIONS,
  ServerSettingsScreen,
  type ServerSettingsSection,
} from './settings/server/ServerSettingsScreen'
import { UserSettingsScreen } from './settings/user/UserSettingsScreen'
import VoiceScreen, { type VoiceScreenParticipant } from './voice/VoiceScreen'
import VoiceParticipantActions, { type VoiceParticipantTarget } from './voice/VoiceParticipantActions'
import { BottomTabs, type ShellTab } from './shell/BottomTabs'
import { CallLayer, PrivateCallBar } from './calls/CallLayer'
import { CallBar } from './shell/CallBar'
import { ProfileTab } from './shell/ProfileTab'
import { ServerMenu } from './shell/ServerMenu'
import { ServerTabsRow } from './shell/ServerTabsRow'
import { Padded, Pane, Screen } from './shell/ShellScreen'
import { useUserDisplay } from '../hooks/useUserProfiles'
import { useAppActive } from '../hooks/useAppActive'
import { useDmInbox } from '../hooks/useDmInbox'
import { usePushNotifications } from '../hooks/usePushNotifications'
import { usePrivateCallSession } from '../hooks/usePrivateCallSession'
import { usePickAttachment } from '../hooks/usePickAttachment'
import type { VoiceChannelParticipant } from './channels/VoiceChannelParticipants'
import { isVoiceSupported } from '../utils/voice'
import {
  ApiError,
  PREMIUM_REQUIRED_CODE,
  PREMIUM_REQUIRED_MESSAGE,
  canStartThread,
  useNotificationsQuery,
  notificationDestination,
  type NotificationPreferenceTarget,
  type AppNotification,
  type NotificationDestination,
  errorMessageFor,
  isLocalCategoryId,
  shiftCategory,
  shiftChannel,
  chatRemovalMessage,
  chatWriteBlockMessage,
  useChatSocket,
  useVoicePresence,
  useVoiceRoom,
  canInChannel,
  canInServer,
  canPinMessage,
  canPinMessages,
  JUMP_LOAD_FAILED_MESSAGE,
  JUMP_NOT_FOUND_MESSAGE,
  useDmThreadWriteBlock,
  isConversationId,
  usePinnedMessagesQuery,
  canSeeSettingsSection,
  isVoiceChannelLocked,
  voiceDisconnectMessage,
  applyUnread,
  useAutoMarkChannelRead,
  useMarkAllReadMutation,
  useMarkChannelReadMutation,
  useUnreadQuery,
  uploadAttachment,
  SUSPENDED_SERVER_MESSAGE,
  SUSPENDED_SERVER_TITLE,
  type MessageAttachment,
  type CustomReactionEmoji,
  attachmentLimitFor,
  useMySubscriptionQuery,
  transferErrorMessage,
  usePendingServerTransferQuery,
  useAcceptServerTransferMutation,
  useRejectServerTransferMutation,
  useCancelServerTransferMutation,
} from '@discordia/core'

/** Lo que se ve en Servidores: la lista de canales, o un canal abierto a pantalla completa. */
type MobileScreen = 'channels' | 'chat' | 'voice'

/** Mientras el teclado está abierto la barra inferior se oculta: la de escritura queda sobre el teclado. */
function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setVisible(true))
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setVisible(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return visible
}

/**
 * App mobile del rediseño (docs/TODO-REDISENO.md, sección 5), como la mobile web: barra inferior con
 * Servidores, Amigos, Notificaciones y Mi perfil; en Servidores, la tira de franjas arriba y los canales del
 * servidor bajo su nombre en gigante; un canal (chat o voz) se abre a pantalla completa con la vuelta
 * arriba. Durante una llamada, sus controles van sobre la barra inferior en toda la app.
 */
export default function MobileShell() {
  const styles = useStyles()
  const { logout } = useAuth()
  const {
    users,
    servers: loadedServers,
    serversLoaded,
    messages,
    currentUserId,
    sendMessage,
    deleteMessage,
    fetchChannelMessages,
    fetchOlderChannelMessages,
    hasOlderMessages,
    loadingOlderMessages,
    leaveServer,
    deleteServer,
    removeServerLocally,
    reorderChannels,
    reorderCategories,
    addOptimisticMessage,
    confirmOptimisticMessage,
    applyRemoteUpdate,
    applyRemoteDelete,
    applyThreadReplyEvent,
    failOptimisticMessage,
    toggleReaction,
    togglePin,
    loadChannelMessagesUntil,
    refreshServers,
  } = useData()
  const { selectedServerId, selectedChannelId, selectChannel, selectServer, showToast } = useUI()
  const [tab, setTab] = useState<ShellTab>('servers')
  // Hilo abierto: tapa la pestaña hasta que se vuelve (CA1, CA2)
  const [openThread, setOpenThread] = useState<OpenThread | null>(null)
  const closeThread = useCallback(() => setOpenThread(null), [])
  const notifications = useNotificationsQuery()
  const [screen, setScreen] = useState<MobileScreen>('channels')
  const keyboardVisible = useKeyboardVisible()
  const appActive = useAppActive()
  const pickAttachment = usePickAttachment()
  // La suscripción vigente (cancelada incluida, hasta que vence) es tener Premium: adjuntos de 50 MB
  const premium = Boolean(useMySubscriptionQuery().data)
  // Pestaña Amigos: el usuario del chat abierto (null: las listas)
  const [dmUserId, setDmUserId] = useState<string | null>(null)
  // Perfil público abierto, desde cualquier pestaña
  const [profileUserId, setProfileUserId] = useState<string | null>(null)
  const notifiedDeletedServersRef = useRef(new Set<string>())
  const activeServerIdRef = useRef<string | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [draft, setDraft] = useState('')
  // Mensaje al que se responde, elegido en el menú del mensaje, con el chat donde se eligió (ver replyingTo)
  const [reply, setReply] = useState<{ message: Message; chat: string } | null>(null)
  const cancelReply = useCallback(() => setReply(null), [])
  // Desde el menú del mensaje o deslizándolo: responde en el chat que está abierto
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null)
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false)
  const [createServerModalOpen, setCreateServerModalOpen] = useState(false)
  const [createServerMode, setCreateServerMode] = useState<'create' | 'join'>('create')
  const [createChannelModalOpen, setCreateChannelModalOpen] = useState(false)
  const [createCategoryModalOpen, setCreateCategoryModalOpen] = useState(false)
  // Modo ordenar canales y categorías (flechas subir/bajar)
  const [reorderMode, setReorderMode] = useState(false)
  // Un reorden por vez: cada pedido manda el orden completo y no deben pisarse
  const reorderInFlight = useRef(false)
  const [channelModalCategoryId, setChannelModalCategoryId] = useState<string | null>(null)
  // Ajustes del servidor abiertos, en qué sección (null: cerrados)
  const [serverSettings, setServerSettings] = useState<ServerSettingsSection | null>(null)
  const [deleteServerConfirmOpen, setDeleteServerConfirmOpen] = useState(false)
  const [deleteMessageConfirm, setDeleteMessageConfirm] = useState<Message | null>(null)
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false)
  const [leaveServerConfirmOpen, setLeaveServerConfirmOpen] = useState(false)
  const [inviteModalOpen, setInviteModalOpen] = useState(false)
  const [editChannelModalOpen, setEditChannelModalOpen] = useState(false)
  const [deleteChannelModalOpen, setDeleteChannelModalOpen] = useState(false)
  const [targetChannelForAction, setTargetChannelForAction] = useState<Channel | null>(null)
  const [editProfileOpen, setEditProfileOpen] = useState(false)
  const [actionTargetMessage, setActionTargetMessage] = useState<Message | null>(null)
  // Un mensaje que todavía no confirmó el servidor no tiene acciones (su id es temporal)
  const openMessageActions = (message: Message) => {
    if (message.status === 'pending' || message.status === 'failed' || message.id.startsWith('temp-')) return
    setActionTargetMessage(message)
  }
  const [editingMessage, setEditingMessage] = useState<Message | null>(null)
  // Mensaje o miembro que se está reportando a los moderadores (historia #62)
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null)
  // Lista de fijados del canal abierto
  const [pinnedOpen, setPinnedOpen] = useState(false)
  // Mensaje fijado al que se está yendo (MessageList lo centra y lo marca)
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null)
  const [userSettingsOpen, setUserSettingsOpen] = useState(false)
  // Búsqueda de mensajes del servidor abierto
  const [messageSearchOpen, setMessageSearchOpen] = useState(false)
  // Canal de voz al que se quiere pasar estando conectado a otro (pide confirmación)
  const [pendingVoiceSwitch, setPendingVoiceSwitch] = useState<Channel | null>(null)
  // Participante sobre el que se mantuvo presionado (menú para silenciarlo solo para vos)
  const [voiceActionTarget, setVoiceActionTarget] = useState<VoiceParticipantTarget | null>(null)
  // Preferencia de notificaciones abierta (servidor o canal), con el nombre para la bajada
  const [levelTarget, setLevelTarget] = useState<{ target: NotificationPreferenceTarget; name: string } | null>(null)

  const clearDeletedServerUi = useCallback(
    (deletedServerId: string, notify: boolean) => {
      removeServerLocally(deletedServerId)
      if (activeServerIdRef.current === deletedServerId) {
        setServerSettings(null)
        setDeleteServerConfirmOpen(false)
        setLeaveServerConfirmOpen(false)
        setInviteModalOpen(false)
        setCreateChannelModalOpen(false)
        setCreateCategoryModalOpen(false)
        setEditChannelModalOpen(false)
        setDeleteChannelModalOpen(false)
        setMessageSearchOpen(false)
        selectChannel(null)
        setScreen('channels')
        if (notify && !notifiedDeletedServersRef.current.has(deletedServerId)) {
          notifiedDeletedServersRef.current.add(deletedServerId)
          showToast(chatRemovalMessage('server-deleted'), 'error')
        }
      }
    },
    [removeServerLocally, selectChannel, showToast],
  )

  const inbox = useDmInbox({
    activeUserId: tab === 'messages' ? dmUserId : null,
    appActive,
    onServerUpdated: () => {
      refreshServers().catch(() => undefined)
    },
    onServerDeleted: deletedServerId => {
      clearDeletedServerUi(deletedServerId, true)
      refreshServers().catch(() => undefined)
    },
  })

  // No leídos de cada canal y servidor. El chat abierto no cuenta: ya se está leyendo
  const { data: unread } = useUnreadQuery()
  const readingChannelId = tab === 'servers' && screen === 'chat' ? selectedChannelId : null
  const servers = useMemo(
    () => applyUnread(loadedServers, unread, readingChannelId),
    [loadedServers, unread, readingChannelId],
  )
  const markChannelRead = useMarkChannelReadMutation()
  const markAllRead = useMarkAllReadMutation()

  // Voz (LiveKit). Si la conexión se corta sola, volver a la lista de canales
  const voice = useVoiceRoom({
    onUnexpectedDisconnect: reason => {
      setScreen(current => (current === 'voice' ? 'channels' : current))
      showToast(voiceDisconnectMessage(reason), reason === 'duplicate' ? 'info' : 'error')
    },
  })
  // Llamada privada 1 a 1, con la misma sala: entrar a una cierra el canal de voz y al revés
  const privateCall = usePrivateCallSession({ voice, enabled: appActive })

  const server = servers.find(s => s.id === selectedServerId) ?? servers[0]
  activeServerIdRef.current = server?.id ?? null
  const pendingTransferQuery = usePendingServerTransferQuery(server?.id ?? null)
  const acceptTransferMutation = useAcceptServerTransferMutation(server?.id ?? '')
  const rejectTransferMutation = useRejectServerTransferMutation(server?.id ?? '')
  const cancelTransferMutation = useCancelServerTransferMutation(server?.id ?? '')
  const pendingTransfer = pendingTransferQuery.data?.status === 'PENDING' ? pendingTransferQuery.data : null
  const isTransferMutating =
    acceptTransferMutation.isPending || rejectTransferMutation.isPending || cancelTransferMutation.isPending

  const handleAcceptTransfer = async () => {
    if (!pendingTransfer) return
    try {
      await acceptTransferMutation.mutateAsync(pendingTransfer.id)
      await refreshServers()
      showToast('Aceptaste la transferencia de propiedad. Ahora sos la dueña/el dueño del servidor.', 'success')
    } catch (err) {
      showToast(transferErrorMessage(err), 'error')
    }
  }

  const handleRejectTransfer = async () => {
    if (!pendingTransfer) return
    try {
      await rejectTransferMutation.mutateAsync(pendingTransfer.id)
      showToast('Rechazaste la transferencia de propiedad.', 'info')
    } catch (err) {
      showToast(transferErrorMessage(err), 'error')
    }
  }

  const handleCancelTransfer = async () => {
    if (!pendingTransfer) return
    try {
      await cancelTransferMutation.mutateAsync(pendingTransfer.id)
      showToast('Se canceló la solicitud de transferencia de propiedad.', 'info')
    } catch (err) {
      showToast(transferErrorMessage(err), 'error')
    }
  }
  const allChannels: Channel[] = server ? server.categories.flatMap(c => c.channels) : []
  const channel = allChannels.find(c => c.id === selectedChannelId) ?? null

  useEffect(() => {
    if (!serversLoaded) return
    if (selectedServerId && !servers.some(s => s.id === selectedServerId)) {
      selectServer(servers[0]?.id ?? null)
      selectChannel(null)
      setServerSettings(null)
      setScreen('channels')
    }
  }, [serversLoaded, servers, selectedServerId, selectServer, selectChannel])
  const channelMessages: Message[] = channel ? messages[channel.id] ?? [] : []
  // El propio usuario (llega con el perfil de la sesión)
  const me: User = users[currentUserId] ?? { id: currentUserId, username: 'usuario', displayName: 'Usuario', status: 'online' }

  // Canal de voz activo (puede ser de otro servidor que el seleccionado)
  const voiceLocation = useMemo(() => {
    if (!voice.channelId) return null
    for (const srv of servers) {
      const ch = srv.categories.flatMap(c => c.channels).find(c => c.id === voice.channelId)
      if (ch) return { server: srv, channel: ch }
    }
    return null
  }, [servers, voice.channelId])

  // Quién está en cada canal de voz del servidor actual, en vivo (#4)
  const serverVoiceChannelIds = useMemo(
    () =>
      (server?.categories ?? [])
        .flatMap(c => c.channels)
        .filter(c => c.type === 'voice')
        .map(c => c.id),
    [server],
  )
  const voicePresence = useVoicePresence(serverVoiceChannelIds)

  // IDs (LiveKit, presencia, autores, mencionados o de avisos) -> nombre y avatar; los que la app no conoce se piden al backend
  const describeUser = useUserDisplay([
    ...voice.participants.map(p => p.id),
    ...Object.values(voicePresence).flat(),
    // Quién escribió cada aviso (pestaña Avisos)
    ...notifications.items.map(n => n.actorId),
    ...channelMessages.flatMap(m => [
      m.authorId,
      ...(m.mentions?.users ?? []),
      ...(m.thread?.replierIds?.slice(0, 3) ?? []),
      ...(m.replyTo ? [m.replyTo.authorId] : []),
    ]),
  ])

  const voiceParticipants: VoiceScreenParticipant[] = voice.participants.map(p => ({
    id: p.id,
    ...describeUser(p.id),
    isLocal: p.isLocal,
    isSpeaking: p.isSpeaking,
    isMuted: p.isMuted,
    isLocallyMuted: !p.isLocal && !!voice.locallyMutedUsers[p.id],
    videoTrack: p.videoTrack,
    screenShareTrack: p.screenShareTrack,
  }))

  // Lista de canales: presencia de todos; en el canal propio, los datos de LiveKit (quién habla, mute)
  const sidebarVoiceParticipants: Record<string, VoiceChannelParticipant[]> = {}
  for (const [channelId, userIds] of Object.entries(voicePresence)) {
    sidebarVoiceParticipants[channelId] = userIds.map(id => ({
      id,
      ...describeUser(id),
      isLocallyMuted: id !== currentUserId && !!voice.locallyMutedUsers[id],
    }))
  }
  if (voice.channelId && voiceParticipants.length > 0) {
    sidebarVoiceParticipants[voice.channelId] = voiceParticipants
  }

  const lastMessageId = useMemo(() => {
    for (let i = channelMessages.length - 1; i >= 0; i--) {
      const m = channelMessages[i]
      if (m.status !== 'pending' && m.status !== 'failed' && !m.id.startsWith('temp-')) {
        return m.id
      }
    }
    return undefined
  }, [channelMessages])

  // Con el chat a la vista se marca leído al abrirlo y con cada mensaje; en segundo plano, no
  useAutoMarkChannelRead(readingChannelId, lastMessageId, { enabled: appActive })

  const activeSocketChannelId =
    channel && channel.type !== 'voice' ? channel.id : null

  const socket = useChatSocket({
    channelId: activeSocketChannelId,
    userId: currentUserId,
    lastMessageIdSeen: lastMessageId,
    onMessage: payload => {
      if (channel) {
        confirmOptimisticMessage(channel.id, payload)
      }
    },
    onMessageUpdated: payload => {
      if (channel) {
        applyRemoteUpdate(channel.id, payload)
      }
    },
    // Deuda C6 (D8): sin esto, un mensaje que borra otro sigue visible (y fijado) hasta recargar el canal
    onMessageDeleted: payload => {
      if (channel) applyRemoteDelete(channel.id, payload)
    },
    onThreadReply: ({ parentId, reply, thread }) => {
      if (channel) applyThreadReplyEvent(channel.id, parentId, reply, thread)
    },
    onError: errMsg => {
      if (channel) {
        failOptimisticMessage(channel.id)
        if (
          errMsg.toLowerCase().includes('permission') ||
          errMsg.toLowerCase().includes('permiso')
        ) {
          showToast('No tienes permisos para escribir en este canal.', 'error')
        } else {
          showToast(errMsg, 'error')
        }
      }
    },
    onRemoved: reason => {
      // Lo sacaron del servidor (ban, expulsión o eliminación): el chat no reintenta y el servidor sale de la lista.
      // Si el staff suspendió el servidor, sigue en la lista y la pantalla de canales muestra el aviso
      if (reason === 'server-deleted' && server) {
        notifiedDeletedServersRef.current.add(server.id)
      }
      showToast(chatRemovalMessage(reason), 'error')
      setScreen('channels')
      selectChannel(null)
      if (reason !== 'server-suspended' && server) {
        clearDeletedServerUi(server.id, false)
      }
      refreshServers().catch(() => undefined)
    },
  })
  const chatBlockedMessage = activeSocketChannelId ? chatWriteBlockMessage(socket) : null

  const isServerOwner = !!server && server.ownerId === currentUserId
  // Qué acciones se ofrecen en el servidor elegido (el backend vuelve a chequear cada una)
  const canManageChannels = canInServer(server, currentUserId, 'MANAGE_CHANNELS')
  const canManageMessages = channel && server
    ? canInChannel(server, channel, currentUserId, 'MANAGE_MESSAGES')
    : false
  const canAddReactions = channel && server
    ? canInChannel(server, channel, currentUserId, 'ADD_REACTIONS')
    : true

  // Fijados del canal abierto (para el badge del encabezado). Los de un DM los maneja DmChatScreen
  const channelPinned = usePinnedMessagesQuery(activeSocketChannelId)
  const canPinInChannel = canPinMessages({ isDirect: false, canManageMessages })
  // El menú del mensaje es compartido: si es de un DM (`dm-…`), puede fijar cualquiera de los dos
  // Una respuesta de hilo no se fija: los fijados son del canal
  const canPinTarget = actionTargetMessage && !actionTargetMessage.threadParentId
    ? canPinMessage(actionTargetMessage, { isDirect: isConversationId(actionTargetMessage.channelId), canManageMessages })
    : false
  const handleTogglePin = useCallback(
    (message: Message) => {
      togglePin(message.channelId, message).catch(err =>
        showToast(err instanceof Error ? err.message : 'No se pudo fijar el mensaje', 'error'),
      )
    },
    [togglePin, showToast],
  )
  const handleJumpToMessage = useCallback(
    async (message: Pick<Message, 'id' | 'channelId'>) => {
      try {
        const found = await loadChannelMessagesUntil(message.channelId, message.id)
        if (found) setFocusMessageId(message.id)
        else showToast(JUMP_NOT_FOUND_MESSAGE, 'info')
      } catch {
        showToast(JUMP_LOAD_FAILED_MESSAGE, 'error')
      }
    },
    [loadChannelMessagesUntil, showToast],
  )

  const handleToggleReaction = useCallback(
    async (channelId: string, messageId: string, emoji: string, custom?: CustomReactionEmoji) => {
      try {
        await toggleReaction(channelId, messageId, emoji, custom)
      } catch (err) {
        const msg =
          err instanceof ApiError && err.code === PREMIUM_REQUIRED_CODE
            ? PREMIUM_REQUIRED_MESSAGE
            : err instanceof Error
              ? err.message
              : 'No se pudo actualizar la reacción'
        showToast(msg, 'error')
      }
    },
    [toggleReaction, showToast]
  )
  const canInvite = canInServer(server, currentUserId, 'CREATE_INSTANT_INVITE')
  const canOpenSettingsSection = (section: ServerSettingsSection) => canSeeSettingsSection(server, currentUserId, section)
  const isChannelLocked = (ch: Channel) => isVoiceChannelLocked(server, ch, currentUserId)

  const handleOpenEditChannel = (ch: Channel) => {
    // CA 2: Sin permisos
    if (!canManageChannels) {
      showToast('No tenés permiso para editar canales en este servidor.', 'error')
      return
    }
    setTargetChannelForAction(ch)
    setEditChannelModalOpen(true)
  }

  const handleChannelDeleted = () => {
    if (targetChannelForAction && targetChannelForAction.id === selectedChannelId) {
      const remaining = allChannels.filter(c => c.id !== targetChannelForAction.id)
      if (remaining.length > 0) {
        selectChannel(remaining[0].id)
      } else {
        selectChannel(null)
        setScreen('channels')
      }
    }
    setTargetChannelForAction(null)
    setEditChannelModalOpen(false)
    setDeleteChannelModalOpen(false)
  }

  const handleSelectServer = (id: string) => selectServer(id)

  const handleSelectChannel = (ch: Channel) => {
    if (ch.type === 'voice') {
      if (voice.channelId && voice.channelId !== ch.id && isVoiceSupported) {
        setPendingVoiceSwitch(ch)
      } else {
        handleJoinVoiceChannel(ch)
      }
      return
    }
    selectChannel(ch.id)
    fetchChannelMessages(ch.id)
    setScreen('chat')
  }

  const handleJoinVoiceChannel = async (ch: Channel) => {
    if (!isVoiceSupported) {
      showToast('La voz necesita el development build (ver README de mobile)', 'info')
      return
    }
    setScreen('voice')
    if (voice.channelId === ch.id) return
    try {
      const { microphoneAvailable } = await voice.join(ch.id)
      showToast(
        microphoneAvailable
          ? 'Conectado al canal de voz'
          : 'Conectado sin micrófono: revisá los permisos de la app',
        microphoneAvailable ? 'success' : 'info',
      )
    } catch (err) {
      console.error('[Voice] Error al unirse al canal:', err)
      setScreen(current => (current === 'voice' ? 'channels' : current))
      const forbidden = err instanceof ApiError && err.status === 403
      showToast(
        forbidden ? 'No tenés permiso para entrar a este canal de voz' : 'No se pudo conectar al canal de voz',
        'error',
      )
      // Le cambiaron los permisos desde que se cargó el servidor: se vuelven a pedir para mostrar el candado
      if (forbidden) refreshServers()
    }
  }

  const handleDisconnectVoice = () => {
    voice.leave()
    setScreen(current => (current === 'voice' ? 'channels' : current))
    showToast('Desconectado de la llamada', 'info')
  }

  const handleToggleCamera = async () => {
    const turningOn = !voice.isCameraOn
    const ok = await voice.toggleCamera()
    if (!ok && turningOn) {
      showToast('No se pudo prender la cámara: revisá los permisos de la app', 'info')
    }
  }

  const handleToggleScreenShare = async () => {
    const turningOn = !voice.isScreenShareOn
    const ok = await voice.toggleScreenShare()
    if (!ok && turningOn) {
      showToast('No se pudo compartir la pantalla: revisá los permisos de la app', 'info')
    }
  }

  const toggleCategory = (id: string) =>
    setCollapsed(prev => ({ ...prev, [id]: !prev[id] }))

  // La sección general es local (canales sin categoría): para el backend equivale a null.
  const saveOrder = async (save: () => Promise<void>) => {
    if (reorderInFlight.current) return
    reorderInFlight.current = true
    try {
      await save()
    } catch (err) {
      showToast(
        errorMessageFor(
          err,
          {
            400: 'Hay un canal con el mismo nombre en esa categoría.',
            403: 'No tenés permisos para reordenar canales y categorías en este servidor.',
          },
          'No se pudo guardar el nuevo orden.',
        ),
        'error',
      )
    } finally {
      reorderInFlight.current = false
    }
  }

  const handleShiftChannel = (channelId: string, direction: -1 | 1) => {
    if (!server) return
    const categories = shiftChannel(server.categories, channelId, direction)
    if (categories === server.categories) return
    saveOrder(() => reorderChannels(server.id, categories))
  }

  const handleShiftCategory = (categoryId: string, direction: -1 | 1) => {
    if (!server) return
    const categories = shiftCategory(server.categories, categoryId, direction)
    if (categories === server.categories) return
    saveOrder(() => reorderCategories(server.id, categories))
  }

  const handleAddChannel = (categoryId: string | null) => {
    setChannelModalCategoryId(categoryId && !isLocalCategoryId(categoryId) ? categoryId : null)
    setCreateChannelModalOpen(true)
  }

  const handlePickAttachment = async () => {
    // El límite de adjuntos es el del servidor (25 MB con nivel 2 de mejoras; un hilo de un DM, el de siempre) o 50 MB
    // con Premium
    const inDmThread = openThread !== null && isConversationId(openThread.channelId)
    const picked = await pickAttachment(attachmentLimitFor(inDmThread ? 0 : server?.boostLevel, premium))
    if (picked) setPendingAttachment(picked)
  }

  // Cambiar de chat (canal, DM, hilo o pestaña) deja de responder: la cita era del chat anterior
  const openChat = [tab, screen, channel?.id, dmUserId, openThread?.messageId].join('|')
  const replyingTo = reply?.chat === openChat ? reply.message : null
  const startReply = (message: Message) => setReply({ message, chat: openChat })
  // La barra del hilo de un DM la bloquean la relación y el estado de la conversación, no el canal
  const dmThreadBlock = useDmThreadWriteBlock(openThread && isConversationId(openThread.channelId) ? openThread.channelId : null)

  const handleSend = async () => {
    if (!channel || isUploadingAttachment) return
    const trimmed = draft.trim()

    // CA 2: Evitar envío si está vacío y sin adjunto (o si no puede escribir: el input ya está deshabilitado)
    if ((!trimmed && !pendingAttachment) || chatBlockedMessage) return

    // CA 4: Bloquear o advertir si supera los 2000 caracteres
    if (trimmed.length > 2000) {
      showToast('El mensaje no puede superar los 2000 caracteres.', 'error')
      return
    }

    let attachmentPayload: MessageAttachment | undefined

    if (pendingAttachment) {
      try {
        setIsUploadingAttachment(true)
        const uploaded = await uploadAttachment(channel.id, {
          uri: pendingAttachment.uri,
          name: pendingAttachment.name,
          type: pendingAttachment.type,
        })
        attachmentPayload = uploaded
      } catch (err: unknown) {
        setIsUploadingAttachment(false)
        const msg = (err instanceof Error && err.message) || 'No se pudo subir el archivo.'
        showToast(msg, 'error')
        return
      } finally {
        setIsUploadingAttachment(false)
      }
    }

    const attachmentsList = attachmentPayload ? [attachmentPayload] : undefined
    const replyTo = replyingTo

    // CA 1: Actualización optimista
    addOptimisticMessage(channel.id, trimmed, attachmentsList, replyTo)
    setDraft('')
    setPendingAttachment(null)
    setReply(null)

    // Envío por WebSocket si es un canal activo, o fallback
    if (activeSocketChannelId) {
      socket.sendMessage(trimmed, attachmentsList, replyTo?.id).catch(() => {
        failOptimisticMessage(channel.id)
        showToast('No se pudo enviar el mensaje por WebSocket.', 'error')
      })
    } else {
      sendMessage(channel.id, trimmed, attachmentsList, replyTo)
    }
  }

  const voiceParticipantActions = (
    <VoiceParticipantActions
      participant={voiceActionTarget}
      isLocallyMuted={!!(voiceActionTarget && voice.locallyMutedUsers[voiceActionTarget.id])}
      onToggleLocalMute={voice.toggleLocalMute}
      onClose={() => setVoiceActionTarget(null)}
    />
  )

  const channelActionModals = (
    <ChannelActionModals
      serverId={server?.id}
      channel={targetChannelForAction}
      categories={server?.categories}
      editVisible={editChannelModalOpen}
      deleteVisible={deleteChannelModalOpen}
      onCloseEdit={() => {
        setEditChannelModalOpen(false)
        setTargetChannelForAction(null)
      }}
      onRequestDelete={ch => {
        setEditChannelModalOpen(false)
        setTargetChannelForAction(ch)
        setDeleteChannelModalOpen(true)
      }}
      onCloseDelete={() => {
        setDeleteChannelModalOpen(false)
        setTargetChannelForAction(null)
      }}
      onDeleted={handleChannelDeleted}
    />
  )

  const goTo = (next: ShellTab) => {
    if (next !== tab) {
      setScreen('channels')
      setDmUserId(null)
    }
    setOpenThread(null)
    setTab(next)
  }

  /** Abre el hilo de un mensaje del canal o del DM abierto. */
  const openThreadOf = useCallback(
    (message: Message) =>
      setOpenThread({
        channelId: message.channelId,
        messageId: message.id,
        serverId: isConversationId(message.channelId) ? null : (server?.id ?? null),
      }),
    [server?.id],
  )

  /** Lleva a donde pasó lo del aviso (de la bandeja o un push tocado) y, si es de un hilo, lo abre. */
  const openDestination = (destination: NotificationDestination) => {
    // Un reporte nuevo (a los moderadores): la cola en los ajustes de ese servidor
    if (destination.kind === 'reports') {
      setTab('servers')
      selectServer(destination.serverId)
      setScreen('channels')
      setServerSettings('reports')
      return
    }
    switch (destination.kind) {
      case 'channel':
        setTab('servers')
        selectServer(destination.serverId)
        selectChannel(destination.channelId)
        fetchChannelMessages(destination.channelId)
        setScreen('chat')
        break
      case 'dm':
        setTab('messages')
        setDmUserId(destination.userId)
        break
    }
    setOpenThread(
      destination.threadId
        ? {
            channelId: destination.channelId,
            messageId: destination.threadId,
            serverId: destination.kind === 'channel' ? destination.serverId : null,
          }
        : null,
    )
  }

  /** En un DM 1 a 1, quien escribió es el otro. */
  const openNotification = (notification: AppNotification) => openDestination(notificationDestination(notification))
  usePushNotifications(openDestination)

  // El propio perfil no se abre: se edita desde la pestaña Perfil
  const openProfile = useCallback(
    (userId: string) => {
      if (userId !== currentUserId) setProfileUserId(userId)
    },
    [currentUserId],
  )

  const openDirectMessage = (userId: string) => {
    goTo('messages')
    setDmUserId(userId)
  }

  const pickServer = (id: string) => {
    handleSelectServer(id)
    setScreen('channels')
  }

  const openVoice = () => {
    setTab('servers')
    setScreen('voice')
  }

  const firstSettingsSection = SERVER_SETTINGS_SECTIONS.find(canOpenSettingsSection)
  const markReadError = () => showToast('No se pudo marcar como leído', 'error')
  const unreadChannels = allChannels.filter(c => (c.unreadCount ?? 0) > 0)
  const serverMenuItems = server
    ? [
        {
          label: 'Marcar como leído',
          onSelect: unreadChannels.length
            ? () => unreadChannels.forEach(c => markChannelRead.mutate({ channelId: c.id }, { onError: markReadError }))
            : undefined,
        },
        {
          label: 'Marcar todo como leído',
          onSelect: servers.some(s => s.unread)
            ? () => markAllRead.mutate(undefined, { onError: markReadError })
            : undefined,
        },
        {
          label: 'Notificaciones',
          onSelect: () => setLevelTarget({ target: { scopeType: 'server', serverId: server.id }, name: server.name }),
        },
        { label: 'Invitar personas', onSelect: canInvite ? () => setInviteModalOpen(true) : undefined },
        {
          label: 'Ajustes del servidor',
          onSelect: firstSettingsSection ? () => setServerSettings(firstSettingsSection) : undefined,
        },
        // Cualquier miembro puede ver y dar mejoras (Payments)
        { label: 'Mejoras del servidor', onSelect: () => setServerSettings('boost'), detail: `nivel ${server.boostLevel}` },
        { label: 'Miembros', onSelect: canOpenSettingsSection('members') ? () => setServerSettings('members') : undefined },
        { label: 'Roles', onSelect: canOpenSettingsSection('roles') ? () => setServerSettings('roles') : undefined },
        { label: 'Crear canal', onSelect: canManageChannels ? () => handleAddChannel(null) : undefined },
        { label: 'Crear categoría', onSelect: canManageChannels ? () => setCreateCategoryModalOpen(true) : undefined },
        {
          label: reorderMode ? 'Terminar de ordenar' : 'Ordenar canales',
          onSelect: canManageChannels ? () => setReorderMode(on => !on) : undefined,
          detail: reorderMode ? 'activo' : undefined,
        },
        isServerOwner
          ? { label: 'Eliminar servidor', onSelect: () => setDeleteServerConfirmOpen(true), separated: true }
          : { label: 'Abandonar servidor', onSelect: () => setLeaveServerConfirmOpen(true), separated: true },
      ]
    : []

  /* ---------- Servidores: canales, o un canal abierto ---------- */
  const serversContent = () => {
    if (!serversLoaded && servers.length === 0) {
      return (
        <Screen title="Servidores">
          <Padded>
            <Skeleton lines={5} label="Cargando servidores" />
          </Padded>
        </Screen>
      )
    }

    if (servers.length === 0) {
      return (
        <Screen title="Servidores">
          <Padded>
            <EmptyState title="todavía no estás en ningún servidor" hint="creá uno o entrá con una invitación" />
            <View style={styles.links}>
              <ActionLink
                onPress={() => {
                  setCreateServerMode('create')
                  setCreateServerModalOpen(true)
                }}
              >
                crear servidor
              </ActionLink>
              <ActionLink
                onPress={() => {
                  setCreateServerMode('join')
                  setCreateServerModalOpen(true)
                }}
              >
                unirme con una invitación
              </ActionLink>
            </View>
          </Padded>
        </Screen>
      )
    }

    // Suspendido por el staff: sigue en la tira con el cartel rojo; adentro, solo el aviso (ADR-002 de Server-Roles).
    // Va antes del chat y la voz: si tenía un canal abierto cuando llegó la suspensión, también se reemplaza
    if (server?.isSuspended) {
      return (
        <Screen title={server.name} tinted leading={<ServerIcon server={server} size="md" />}>
          <Padded>
            <View style={styles.suspendedTag}>
              <Text variant="meta" tone="onDanger" bold>
                SUSPENDED
              </Text>
            </View>
            <EmptyState title={SUSPENDED_SERVER_TITLE} hint={SUSPENDED_SERVER_MESSAGE} />
            {!isServerOwner && (
              <View style={styles.links}>
                <ActionLink onPress={() => setLeaveServerConfirmOpen(true)}>salir del servidor</ActionLink>
              </View>
            )}
          </Padded>
        </Screen>
      )
    }

    if (screen === 'voice' && voice.channelId) {
      return (
        <Pane backLabel={server?.name ?? 'Servidores'} onBack={() => setScreen('channels')}>
          <VoiceScreen
            channelName={voiceLocation?.channel.name ?? 'Canal de voz'}
            serverName={voiceLocation?.server.name}
            connectionState={voice.connectionState}
            participants={voiceParticipants}
            onInvite={canInvite ? () => setInviteModalOpen(true) : undefined}
            onLongPressParticipant={p => setVoiceActionTarget({ id: p.id, name: p.name })}
          />
        </Pane>
      )
    }

    if (screen === 'chat' && channel) {
      return (
        <Pane backLabel={server?.name ?? 'Servidores'} onBack={() => setScreen('channels')}>
          <ChatHeader
            channelName={channel.name}
            socketConnected={activeSocketChannelId ? socket.isConnected : undefined}
            actions={
              <>
                <IconButton icon={Search} label="Buscar mensajes" onPress={() => setMessageSearchOpen(true)} />
                <IconButton
                  icon={Pin}
                  label="Mensajes fijados"
                  badge={channelPinned.data?.length}
                  pressed={pinnedOpen}
                  onPress={() => setPinnedOpen(true)}
                />
                <IconButton
                  icon={Bell}
                  label={`Notificaciones de ${channel.name}`}
                  onPress={() =>
                    setLevelTarget({
                      target: { scopeType: 'channel', serverId: server?.id ?? null, channelId: channel.id },
                      name: `#${channel.name}`,
                    })
                  }
                />
                <IconButton icon={Settings} label={`Editar el canal ${channel.name}`} onPress={() => handleOpenEditChannel(channel)} />
              </>
            }
          />
          <MessageList
            channelName={channel.name}
            messages={channelMessages}
            currentUserId={currentUserId}
            describeUser={describeUser}
            hasOlder={!!hasOlderMessages[channel.id]}
            loadingOlder={!!loadingOlderMessages[channel.id]}
            onLoadOlder={() => {
              fetchOlderChannelMessages(channel.id).catch(() =>
                showToast('No se pudieron cargar los mensajes anteriores', 'error'),
              )
            }}
            onPressAuthor={openProfile}
            onLongPressMessage={openMessageActions}
            onToggleReaction={(messageId, emoji, custom) => handleToggleReaction(channel.id, messageId, emoji, custom)}
            focusMessageId={focusMessageId}
            onFocusDone={() => setFocusMessageId(null)}
            onOpenThread={openThreadOf}
            onPressQuote={id => void handleJumpToMessage({ id, channelId: channel.id })}
            onReplyMessage={chatBlockedMessage ? undefined : startReply}
          />
          <Composer
            channelName={channel.name}
            value={draft}
            onChangeText={setDraft}
            onSend={handleSend}
            serverId={server?.id}
            blockedMessage={chatBlockedMessage}
            attachment={pendingAttachment}
            onAttach={handlePickAttachment}
            onRemoveAttachment={() => setPendingAttachment(null)}
            isUploading={isUploadingAttachment}
            replyingTo={
              replyingTo
                ? {
                    ...quotePreview(replyingTo, id => describeUser(id).name),
                    onPress: () => void handleJumpToMessage(replyingTo),
                    onCancel: cancelReply,
                  }
                : null
            }
          />
        </Pane>
      )
    }

    return (
      <Screen title={server?.name ?? 'Servidores'} tinted scroll={false} leading={server && <ServerIcon server={server} size="md" />}>
        {server ? (
          <>
            <ServerMenu
              onInvite={canInvite ? () => setInviteModalOpen(true) : undefined}
              items={serverMenuItems}
              badge={server.boostLevel >= 3 ? 'servidor boosteado' : undefined}
            />
            {pendingTransfer && pendingTransfer.targetUserId === currentUserId && (
              <View style={styles.transferBanner}>
                <Text variant="bodySmall">/ Te ofrecieron la propiedad de este servidor.</Text>
                <View style={styles.links}>
                  <ActionLink onPress={() => void handleAcceptTransfer()} disabled={isTransferMutating}>
                    aceptar
                  </ActionLink>
                  <ActionLink onPress={() => void handleRejectTransfer()} disabled={isTransferMutating}>
                    rechazar
                  </ActionLink>
                </View>
              </View>
            )}
            {pendingTransfer && server.ownerId === currentUserId && (
              <View style={styles.transferBanner}>
                <Text variant="bodySmall">/ Transferencia de propiedad pendiente.</Text>
                <View style={styles.links}>
                  <ActionLink onPress={() => void handleCancelTransfer()} disabled={isTransferMutating}>
                    cancelar solicitud
                  </ActionLink>
                </View>
              </View>
            )}
            <ChannelList
              categories={server.categories}
              collapsed={collapsed}
              selectedChannelId={selectedChannelId}
              onToggleCategory={toggleCategory}
              onAddChannel={canManageChannels ? handleAddChannel : undefined}
              onSelectChannel={handleSelectChannel}
              onLongPressChannel={handleOpenEditChannel}
              isChannelLocked={isChannelLocked}
              voiceParticipants={sidebarVoiceParticipants}
              currentUserId={currentUserId}
              onLongPressVoiceParticipant={p => setVoiceActionTarget({ id: p.id, name: p.name })}
              reorderMode={reorderMode}
              onShiftChannel={handleShiftChannel}
              onShiftCategory={handleShiftCategory}
            />
          </>
        ) : (
          <Padded>
            <Skeleton lines={5} label="Cargando canales" />
          </Padded>
        )}
      </Screen>
    )
  }

  const showBars = !keyboardVisible

  return (
    <View style={styles.root}>
      <Background />
      <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
        {tab === 'servers' && (
          <ServerTabsRow
            servers={servers}
            activeServerId={server?.id}
            onSelect={pickServer}
            onAdd={() => {
              setCreateServerMode('create')
              setCreateServerModalOpen(true)
            }}
            onJoin={() => {
              setCreateServerMode('join')
              setCreateServerModalOpen(true)
            }}
          />
        )}

        <KeyboardAvoidingView style={styles.content} behavior={keyboardAvoidingBehavior}>
          {openThread && (
            <ThreadScreen
              key={openThread.messageId}
              thread={openThread}
              locationLabel={
                isConversationId(openThread.channelId)
                  ? (dmUserId ? describeUser(dmUserId).name : 'el chat')
                  : `•${server?.categories.flatMap(c => c.channels).find(c => c.id === openThread.channelId)?.name ?? 'canal'}`
              }
              currentUserId={currentUserId}
              describeUser={describeUser}
              blockedMessage={
                isConversationId(openThread.channelId)
                  ? dmThreadBlock
                  : openThread.channelId === activeSocketChannelId
                    ? chatBlockedMessage
                    : null
              }
              serverId={isConversationId(openThread.channelId) ? undefined : server?.id}
              onBack={closeThread}
              onPressAuthor={openProfile}
              onLongPressMessage={openMessageActions}
              onToggleReaction={(messageId, emoji, custom) => handleToggleReaction(openThread.channelId, messageId, emoji, custom)}
              replyingTo={replyingTo}
              onCancelReply={cancelReply}
              onReplyMessage={
                (isConversationId(openThread.channelId) ? dmThreadBlock : openThread.channelId === activeSocketChannelId && chatBlockedMessage)
                  ? undefined
                  : startReply
              }
            />
          )}

          {!openThread && tab === 'servers' && serversContent()}

          {!openThread && tab === 'messages' && (
            <FriendsTab
              openUserId={dmUserId}
              inboxConnected={inbox.isConnected}
              onOpenChat={setDmUserId}
              onCloseChat={() => setDmUserId(null)}
              onOpenProfile={openProfile}
              onLongPressMessage={openMessageActions}
              replyingTo={replyingTo}
              onCancelReply={cancelReply}
              onReplyMessage={startReply}
              onOpenThread={openThreadOf}
              onCall={privateCall.requestCall}
              callConversationId={privateCall.callConversationId}
            />
          )}

          {!openThread && tab === 'notifications' && (
            <NotificationsTab
              describeUser={describeUser}
              channelNameOf={n => notificationChannelName(servers, n.serverId, n.channelId)}
              onOpen={openNotification}
            />
          )}

          {!openThread && tab === 'profile' && (
            <ProfileTab
              user={me}
              inCall={!!voice.channelId}
              onEditProfile={() => setEditProfileOpen(true)}
              onOpenSettings={() => setUserSettingsOpen(true)}
              onLogout={() => setLogoutConfirmOpen(true)}
            />
          )}

          <Toast />
        </KeyboardAvoidingView>

        {showBars && voice.channelId && (
          <CallBar
            channelName={voiceLocation?.channel.name ?? 'Canal de voz'}
            serverName={voiceLocation?.server.name}
            connectionState={voice.connectionState}
            isMuted={voice.isMuted}
            isDeafened={voice.isDeafened}
            onOpen={openVoice}
            onToggleMute={voice.toggleMute}
            onToggleDeafen={voice.toggleDeafen}
            onDisconnect={handleDisconnectVoice}
            isCameraOn={voice.isCameraOn}
            onToggleCamera={isVoiceSupported ? handleToggleCamera : undefined}
            isScreenShareOn={voice.isScreenShareOn}
            onToggleScreenShare={isVoiceSupported ? handleToggleScreenShare : undefined}
            cannotSpeak={!voice.canSpeak}
            cannotUseCamera={!voice.canVideo}
            cannotScreenShare={!voice.canScreenShare}
            onBlocked={message => showToast(message, 'info')}
          />
        )}
        {showBars && (
          <PrivateCallBar
            session={privateCall}
            voice={voice}
            onToggleCamera={isVoiceSupported ? handleToggleCamera : undefined}
            onToggleScreenShare={isVoiceSupported ? handleToggleScreenShare : undefined}
          />
        )}
        {showBars && (
          <BottomTabs
            value={tab}
            onChange={goTo}
            unread={{ messages: inbox.unread > 0, notifications: notifications.unreadCount }}
          />
        )}
      </SafeAreaView>

      <ConnectionBanner
        active={(!!activeSocketChannelId && screen === 'chat' && socket.isReconnecting) || (!!dmUserId && inbox.isReconnecting)}
      />

      <NotificationLevelModal target={levelTarget?.target ?? null} name={levelTarget?.name ?? ''} onClose={() => setLevelTarget(null)} />

      <CreateServerModal
        visible={createServerModalOpen}
        initialMode={createServerMode}
        onClose={() => setCreateServerModalOpen(false)}
      />
      {server && (
        <CreateChannelModal
          visible={createChannelModalOpen}
          serverId={server.id}
          categories={server.categories}
          categoryId={channelModalCategoryId}
          onClose={() => setCreateChannelModalOpen(false)}
        />
      )}
      {server && (
        <CreateCategoryModal visible={createCategoryModalOpen} serverId={server.id} onClose={() => setCreateCategoryModalOpen(false)} />
      )}
      {server && (
        <ServerSettingsScreen
          visible={serverSettings !== null}
          initialSection={serverSettings ?? 'overview'}
          server={server}
          currentUserId={currentUserId}
          onClose={() => setServerSettings(null)}
          // En iOS un modal no se presenta encima de otro que no lo contiene: los ajustes se cierran antes
          onInvite={
            canInvite
              ? () => {
                  setServerSettings(null)
                  setInviteModalOpen(true)
                }
              : undefined
          }
          onDeleteServer={() => {
            setServerSettings(null)
            setDeleteServerConfirmOpen(true)
          }}
          onLeaveServer={() => {
            setServerSettings(null)
            setLeaveServerConfirmOpen(true)
          }}
          onOpenProfile={userId => {
            setServerSettings(null)
            openProfile(userId)
          }}
        />
      )}
      <UserSettingsScreen
        visible={userSettingsOpen}
        onClose={() => setUserSettingsOpen(false)}
        // Los ajustes se cierran antes de abrir otro modal (iOS no presenta uno encima de otro que no lo contiene)
        onEditProfile={() => {
          setUserSettingsOpen(false)
          setEditProfileOpen(true)
        }}
        onLogout={() => {
          setUserSettingsOpen(false)
          setLogoutConfirmOpen(true)
        }}
      />
      <EditProfileModal visible={editProfileOpen} onClose={() => setEditProfileOpen(false)} />
      <PublicProfileModal
        userId={profileUserId}
        onClose={() => setProfileUserId(null)}
        onMessage={openDirectMessage}
        onReport={
          tab === 'servers' && server
            ? (userId, displayName) =>
                setReportTarget({ serverId: server.id, targetType: 'user', userId, label: `a ${displayName}` })
            : undefined
        }
      />
      <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />
      <MessageActionsModal
        visible={!!actionTargetMessage}
        message={actionTargetMessage}
        isAuthor={actionTargetMessage?.authorId === currentUserId}
        canManageMessages={canManageMessages}
        canAddReactions={canAddReactions}
        serverId={actionTargetMessage && !isConversationId(actionTargetMessage.channelId) ? server?.id : undefined}
        onToggleReaction={(messageId, emoji, custom) => {
          const targetChannelId = actionTargetMessage?.channelId ?? channel?.id
          if (targetChannelId) {
            handleToggleReaction(targetChannelId, messageId, emoji, custom)
          }
        }}
        onEdit={() => {
          if (actionTargetMessage) setEditingMessage(actionTargetMessage)
        }}
        onReplyInThread={
          actionTargetMessage && canStartThread(actionTargetMessage) && !openThread
            ? () => openThreadOf(actionTargetMessage)
            : undefined
        }
        onReply={() => {
          if (actionTargetMessage) startReply(actionTargetMessage)
        }}
        onDelete={() => {
          if (actionTargetMessage) {
            setDeleteMessageConfirm(actionTargetMessage)
          }
        }}
        canPin={canPinTarget}
        onTogglePin={() => {
          if (actionTargetMessage) handleTogglePin(actionTargetMessage)
        }}
        onReport={
          actionTargetMessage && server && !isConversationId(actionTargetMessage.channelId)
            ? () =>
                setReportTarget({
                  serverId: server.id,
                  targetType: 'message',
                  messageId: actionTargetMessage.id,
                  label: `el mensaje de ${describeUser(actionTargetMessage.authorId).name}`,
                  preview: actionTargetMessage.content,
                })
            : undefined
        }
        onClose={() => setActionTargetMessage(null)}
      />
      <PinnedMessagesModal
        visible={pinnedOpen && !!activeSocketChannelId}
        channelId={activeSocketChannelId}
        describeUser={describeUser}
        canPin={canPinInChannel}
        onUnpin={handleTogglePin}
        onJump={handleJumpToMessage}
        onClose={() => setPinnedOpen(false)}
      />
      <EditMessageModal
        visible={!!editingMessage}
        message={editingMessage}
        channelId={editingMessage?.channelId ?? channel?.id}
        serverId={editingMessage && !isConversationId(editingMessage.channelId) ? server?.id : undefined}
        onClose={() => setEditingMessage(null)}
      />
      {server && (
        <MessageSearchModal
          visible={messageSearchOpen}
          serverId={server.id}
          serverName={server.name}
          channels={allChannels}
          onClose={() => setMessageSearchOpen(false)}
          onOpenMessage={message => {
            if (!allChannels.some(c => c.id === message.channelId)) return
            // Sin fetchChannelMessages (pisaría las páginas que trae el salto): loadChannelMessagesUntil carga lo que falte
            selectChannel(message.channelId)
            setScreen('chat')
            void handleJumpToMessage(message)
          }}
        />
      )}
      <InviteModal visible={inviteModalOpen} server={server || undefined} onClose={() => setInviteModalOpen(false)} />

      {channelActionModals}
      {voiceParticipantActions}
      <CallLayer
        session={privateCall}
        voice={voice}
        voiceChannelName={voiceLocation?.channel.name}
        onToggleCamera={isVoiceSupported ? handleToggleCamera : undefined}
        onToggleScreenShare={isVoiceSupported ? handleToggleScreenShare : undefined}
      />

      <ConfirmModal
        visible={leaveServerConfirmOpen}
        title="¿Abandonar servidor?"
        message={`Vas a salir de ${server?.name ?? 'este servidor'}. Para volver vas a necesitar otra invitación.`}
        confirmLabel="Abandonar"
        tone="danger"
        onCancel={() => setLeaveServerConfirmOpen(false)}
        onConfirm={async () => {
          if (!server) return
          setLeaveServerConfirmOpen(false)
          try {
            await leaveServer(server.id)
            setServerSettings(null)
            showToast('Abandonaste el servidor', 'success')
            const remaining = servers.filter(s => s.id !== server.id)
            selectServer(remaining.length > 0 ? remaining[0].id : null)
            selectChannel(null)
          } catch {
            showToast('Error al abandonar el servidor', 'error')
          }
        }}
      />
      <ConfirmModal
        visible={deleteServerConfirmOpen}
        title="¿Eliminar servidor?"
        message={`Se borra ${server?.name ?? 'el servidor'} con todos sus canales, mensajes y roles. No se puede deshacer.`}
        confirmLabel="Eliminar"
        tone="danger"
        requireText={server?.name}
        onCancel={() => setDeleteServerConfirmOpen(false)}
        onConfirm={async () => {
          if (!server) return
          if (!isServerOwner) {
            setDeleteServerConfirmOpen(false)
            showToast('Solo quien creó el servidor puede eliminarlo.', 'error')
            return
          }
          try {
            await deleteServer(server.id)
            setDeleteServerConfirmOpen(false)
            setServerSettings(null)
            showToast(`Servidor ${server.name} eliminado`, 'success')
            const remaining = servers.filter(s => s.id !== server.id)
            selectServer(remaining.length > 0 ? remaining[0].id : null)
            selectChannel(null)
          } catch (err) {
            showToast(
              errorMessageFor(err, { 403: 'Solo quien creó el servidor puede eliminarlo.' }, 'No se pudo eliminar el servidor.'),
              'error',
            )
          }
        }}
      />
      <ConfirmModal
        visible={!!pendingVoiceSwitch}
        title="¿Cambiar de canal?"
        message={`Estás conectado a •${voiceLocation?.channel.name ?? 'otro canal de voz'}. Si entrás a •${pendingVoiceSwitch?.name ?? ''}, salís de ese canal.`}
        confirmLabel="Cambiar"
        onCancel={() => setPendingVoiceSwitch(null)}
        onConfirm={() => {
          const target = pendingVoiceSwitch
          setPendingVoiceSwitch(null)
          if (target) handleJoinVoiceChannel(target)
        }}
      />
      <ConfirmModal
        visible={logoutConfirmOpen}
        title="¿Cerrar sesión?"
        message="Vas a salir de Discordia en este dispositivo."
        confirmLabel="Cerrar sesión"
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={() => {
          setLogoutConfirmOpen(false)
          voice.leave()
          logout()
        }}
      />
      <ConfirmModal
        visible={!!deleteMessageConfirm}
        title="¿Eliminar mensaje?"
        message="¿Seguro que querés eliminar este mensaje? No se puede deshacer."
        confirmLabel="Eliminar"
        tone="danger"
        onCancel={() => setDeleteMessageConfirm(null)}
        onConfirm={async () => {
          const target = deleteMessageConfirm
          setDeleteMessageConfirm(null)
          if (!target) return
          const targetChannelId = target.channelId || channel?.id
          if (!targetChannelId) return
          try {
            await deleteMessage(targetChannelId, target.id)
          } catch {
            showToast('No se pudo eliminar el mensaje', 'error')
          }
        }}
      />
    </View>
  )
}

const useStyles = makeStyles(t => ({
  root: { flex: 1 },
  content: { flex: 1 },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space[5], rowGap: t.space[2] },
  // Cartel rojo "suspended", igual que en la franja de la tira de servidores
  suspendedTag: {
    alignSelf: 'flex-start',
    paddingHorizontal: t.space[1],
    marginBottom: t.space[2],
    backgroundColor: t.colors.danger,
  },
  transferBanner: {
    gap: t.space[2],
    marginHorizontal: t.space[4],
    marginBottom: t.space[3],
    padding: t.space[3],
    borderWidth: t.lines.hairline,
    borderColor: t.colors.lineStrong,
    backgroundColor: t.colors.background,
  },
}))
