import { useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  PREMIUM_REQUIRED_CODE,
  PREMIUM_REQUIRED_MESSAGE,
  deleteMessage as apiDeleteMessage,
  editMessage as apiEditMessage,
  toggleReaction as apiToggleReaction,
  toggleReactionLocally,
  updateCachedMessages,
  usePinMessage,
  type CustomReactionEmoji,
} from '@discordia/core';
import type { Message, MessageAttachment, Reaction } from '../../types';
import { showToast } from '../../app/uiStore';
import { useCurrentUser } from '../profile/currentUserStore';
import { useSendChannelMessage } from './chatConnectionContext';

/**
 * Acciones sobre los mensajes de un canal o una conversación (`dm-…`). El envío al canal va por WebSocket
 * (el de un DM está en useDirectChat) y el resto se aplica sobre el caché de React Query: editar y borrar
 * todavía no están en el backend.
 */
export function useMessageActions(channelId: string | null) {
  const queryClient = useQueryClient();
  const currentUser = useCurrentUser();
  const sendMessageWs = useSendChannelMessage();
  const pinMessage = usePinMessage(channelId);

  const updateMessages = (update: (old: Message[]) => Message[]) => {
    if (channelId) updateCachedMessages(queryClient, channelId, update);
  };

  // Enviar mensaje al canal seleccionado
  const sendMessage = async (content: string, attachment?: MessageAttachment, replyToId?: string) => {
    if (!channelId) return;
    const send = async () => {
      try {
        await sendMessageWs(content, attachment ? [attachment] : undefined, replyToId);
      } catch {
        showToast('No se pudo enviar el mensaje', 'danger', { label: 'reintentar', onPress: send });
      }
    };
    await send();
  };

  // Alternar reacción emoji
  const toggleReaction = async (messageId: string, emoji: string, custom?: CustomReactionEmoji) => {
    if (!channelId) return;

    let previousReactions: Reaction[] | undefined;

    updateMessages((list) => {
      const msg = list.find((m) => m.id === messageId);
      if (msg) {
        previousReactions = msg.reactions ? [...msg.reactions] : [];
      }
      return list.map((m) =>
        m.id === messageId ? { ...m, reactions: toggleReactionLocally(m.reactions, currentUser.id, emoji, custom) } : m
      );
    });

    try {
      const updated = custom
        ? await apiToggleReaction(channelId, messageId, emoji, custom.id)
        : await apiToggleReaction(channelId, messageId, emoji);
      updateMessages((list) =>
        list.map((m) => (m.id === messageId ? { ...m, reactions: updated.reactions } : m))
      );
    } catch (err: unknown) {
      if (previousReactions !== undefined) {
        updateMessages((list) =>
          list.map((m) => (m.id === messageId ? { ...m, reactions: previousReactions } : m))
        );
      }
      const message =
        err instanceof ApiError && err.code === PREMIUM_REQUIRED_CODE
          ? PREMIUM_REQUIRED_MESSAGE
          : err instanceof Error
            ? err.message
            : 'No se pudo actualizar la reacción';
      showToast(message, 'danger');
    }
  };

  // Eliminar mensaje
  const deleteMessage = async (messageId: string) => {
    if (!channelId) return;

    let previousMessage: Message | undefined;

    // 1. Actualización optimista
    updateMessages((list) => {
      previousMessage = list.find((m) => m.id === messageId);
      return list.map((m) =>
        m.id === messageId
          ? { ...m, type: 'deleted' as const, content: '', attachments: [] }
          : m,
      );
    });

    // 2. Llamada al backend
    try {
      await apiDeleteMessage(channelId, messageId);
    } catch (err: unknown) {
      // Rollback en caso de error
      if (previousMessage) {
        updateMessages((list) =>
          list.map((m) => (m.id === messageId ? previousMessage! : m)),
        );
      }
      const message = err instanceof Error ? err.message : 'No se pudo eliminar el mensaje';
      showToast(message, 'danger');
    }
  };

  // Editar mensaje
  const editMessage = async (messageId: string, newContent: string) => {
    if (!channelId) return;

    let previousContent = '';
    let previousEdited = false;
    let previousEditedTimestamp: string | null | undefined = null;

    // 1. Actualización optimista
    updateMessages((list) =>
      list.map((m) => {
        if (m.id === messageId) {
          previousContent = m.content;
          previousEdited = m.edited ?? false;
          previousEditedTimestamp = m.editedTimestamp;
          return { ...m, content: newContent, edited: true };
        }
        return m;
      })
    );

    // 2. Llamada al backend
    try {
      const updated = await apiEditMessage(channelId, messageId, newContent);
      updateMessages((list) =>
        list.map((m) => (m.id === messageId ? { ...m, ...updated } : m))
      );
    } catch (err: unknown) {
      // Rollback en caso de error
      updateMessages((list) =>
        list.map((m) =>
          m.id === messageId
            ? {
                ...m,
                content: previousContent,
                edited: previousEdited,
                editedTimestamp: previousEditedTimestamp,
              }
            : m
        )
      );
      const message = err instanceof Error ? err.message : 'No se pudo editar el mensaje';
      showToast(message, 'danger');
    }
  };

  // Fijar o desfijar: la lógica optimista (historial y fijados) es de core; acá solo el aviso si falla
  const togglePin = async (message: Message) => {
    try {
      await pinMessage(message);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'No se pudo fijar el mensaje', 'danger');
    }
  };

  return { sendMessage, toggleReaction, deleteMessage, editMessage, togglePin };
}
