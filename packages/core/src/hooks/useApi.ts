import { useCallback } from 'react';
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query';
import { getMyProfile, upsertMyProfile, CreateProfileRequest } from '../api/users';
import {
  getServers,
  setVanityInvite,
  removeVanityInvite,
  getServerMembers,
  createServer,
  CreateServerRequest,
  createChannel,
  CreateChannelRequest,
  editChannel,
  EditChannelRequest,
  deleteChannel,
  createCategory,
  CreateCategoryRequest,
  deleteCategory,
  reorderChannels,
  reorderCategories,
  getMemberGrowth,
  GetMemberGrowthOptions,
} from '../api/servers';
import {
  getRoles,
  getRoleMembers,
  assignRoleToMember,
  removeRoleFromMember,
  createRole,
  deleteRole,
  updateRolePermissions,
  updateRoleInfo,
  setDefaultRole,
  reorderRoles,
  getChannelRoleOverrides,
  setChannelRoleOverride,
  deleteChannelRoleOverride,
  CreateRoleRequest,
  UpdateRoleInfoRequest,
} from '../api/roles';
import {
  addBannedWord,
  banMember,
  getBannedWords,
  getServerBans,
  kickMember,
  muteMember,
  removeBannedWord,
  unbanMember,
  unmuteMember,
} from '../api/moderation';
import { deleteServerEmoji, getServerEmojis, uploadServerEmoji } from '../api/emojis';
import type { UploadableFile } from '../api/images';
import {
  initiateServerTransfer,
  getPendingServerTransfer,
  acceptServerTransfer,
  rejectServerTransfer,
  cancelServerTransfer,
} from '../api/serverTransfer';
import { getMessages, sendMessage, GetMessagesOptions } from '../api/messages';
import { MESSAGES_PAGE_SIZE, flattenMessagePages, messagesQueryKey, olderPageParam, type MessagePages } from './messageCache';
import { loadUntilMessage } from '../chat/pins';
import type { Category, Role, Server } from '../types';
import { useSession } from '../auth/session';

export function useMyProfileQuery() {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: ['myProfile'],
    queryFn: getMyProfile,
    enabled: status === 'authenticated',
    staleTime: 1000 * 60 * 5, // 5 minutos
  });
}

export function useUpsertProfileMutation() {
  const queryClient = useQueryClient();
  const setStatus = useSession((s) => s.setStatus);

  return useMutation({
    mutationFn: (payload: CreateProfileRequest) => upsertMyProfile(payload),
    onSuccess: (profile) => {
      queryClient.setQueryData(['myProfile'], profile);
      setStatus('authenticated', { profile });
    },
  });
}

export function useServersQuery() {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: ['servers'],
    queryFn: getServers,
    enabled: status === 'authenticated',
  });
}

export function useServerMembersQuery(serverId: string | null) {
  const status = useSession((s) => s.status);
  return useInfiniteQuery({
    queryKey: ['server-members', serverId],
    queryFn: ({ pageParam }) => getServerMembers(serverId as string, { offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => {
      const loaded = lastPage.offset + lastPage.items.length;
      return loaded < lastPage.total ? loaded : undefined;
    },
    enabled: status === 'authenticated' && Boolean(serverId),
  });
}

export function useServerBansQuery(serverId: string | null) {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: ['server-bans', serverId],
    queryFn: () => getServerBans(serverId as string),
    enabled: status === 'authenticated' && Boolean(serverId),
  });
}

export function useBanMemberMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, reason }: { userId: string; reason?: string }) => banMember(serverId, userId, reason),
    // El baneado deja de ser miembro y pasa a la lista de baneos
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['server-members', serverId] });
      queryClient.invalidateQueries({ queryKey: ['role-members', serverId] });
      queryClient.invalidateQueries({ queryKey: ['server-bans', serverId] });
    },
  });
}

export function useUnbanMemberMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => unbanMember(serverId, userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['server-bans', serverId] });
    },
  });
}

export function useBannedWordsQuery(serverId: string | null) {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: ['banned-words', serverId],
    queryFn: () => getBannedWords(serverId as string),
    enabled: status === 'authenticated' && Boolean(serverId),
  });
}

export function useAddBannedWordMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (word: string) => addBannedWord(serverId, word),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['banned-words', serverId] });
    },
  });
}

export function useRemoveBannedWordMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (wordId: string) => removeBannedWord(serverId, wordId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['banned-words', serverId] });
    },
  });
}

export function useServerEmojisQuery(serverId: string | null) {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: ['server-emojis', serverId],
    queryFn: () => getServerEmojis(serverId as string),
    enabled: status === 'authenticated' && Boolean(serverId),
  });
}

export function useUploadServerEmojiMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ name, image }: { name: string; image: UploadableFile }) => uploadServerEmoji(serverId, name, image),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['server-emojis', serverId] });
    },
  });
}

export function useDeleteServerEmojiMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (emojiId: string) => deleteServerEmoji(serverId, emojiId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['server-emojis', serverId] });
    },
  });
}

export function useKickMemberMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, reason }: { userId: string; reason?: string }) => kickMember(serverId, userId, reason),
    // El expulsado deja de ser miembro (puede volver con una invitación)
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['server-members', serverId] });
      queryClient.invalidateQueries({ queryKey: ['role-members', serverId] });
    },
  });
}

/** Silenciar no cambia la lista de miembros (el backend no expone quién está silenciado). */
export function useMuteMemberMutation(serverId: string) {
  return useMutation({
    mutationFn: ({ userId, durationSeconds, reason }: { userId: string; durationSeconds: number | null; reason?: string }) =>
      muteMember(serverId, userId, durationSeconds, reason),
  });
}

export function useUnmuteMemberMutation(serverId: string) {
  return useMutation({
    mutationFn: (userId: string) => unmuteMember(serverId, userId),
  });
}

export function useCreateServerMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateServerRequest) => createServer(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers'] });
    },
  });
}

// El autor de cada mensaje no se embebe acá: la UI lo resuelve por authorId contra el mapa de
// usuarios, que mantiene al día el perfil propio (p. ej. tras cambiar el nombre visible).
/**
 * Historial de un canal, paginado hacia atrás: arranca con los MESSAGES_PAGE_SIZE más recientes y
 * `fetchOlder` pide la página anterior. `data` es la lista completa en orden cronológico.
 */
export function useChannelMessagesQuery(channelId: string | null, options: Pick<GetMessagesOptions, 'limit'> = {}) {
  const status = useSession((s) => s.status);
  const queryClient = useQueryClient();
  const limit = options.limit ?? MESSAGES_PAGE_SIZE;

  const query = useInfiniteQuery({
    queryKey: messagesQueryKey(channelId),
    queryFn: ({ pageParam }) => getMessages(channelId as string, { before: pageParam, limit }),
    initialPageParam: undefined as string | undefined,
    // "Next" para React Query es la página siguiente en la lista de páginas: acá, la más vieja
    getNextPageParam: (oldestPage) => olderPageParam(oldestPage, limit),
    select: flattenMessagePages,
    enabled: status === 'authenticated' && Boolean(channelId),
  });

  const { fetchNextPage } = query;
  // Se lee el caché y no `data`: entre página y página no hay render que la actualice
  const loadUntil = useCallback(
    (messageId: string) =>
      loadUntilMessage({
        isLoaded: () => {
          const pages = queryClient.getQueryData<MessagePages>(messagesQueryKey(channelId));
          return Boolean(pages?.pages.some((page) => page.some((m) => m.id === messageId)));
        },
        loadOlder: async () => {
          const result = await fetchNextPage();
          if (result.isError) throw result.error;
          return result.hasNextPage;
        },
      }),
    [queryClient, channelId, fetchNextPage]
  );

  return {
    ...query,
    /** Hay mensajes anteriores a los cargados. */
    hasOlder: query.hasNextPage,
    isFetchingOlder: query.isFetchingNextPage,
    fetchOlder: query.fetchNextPage,
    /** Carga páginas anteriores hasta tener el mensaje (ir a un fijado). false si no apareció. */
    loadUntil,
  };
}

export function useSendMessageMutation(channelId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ content, clientMessageId }: { content: string; clientMessageId?: string }) =>
      sendMessage(channelId, content, clientMessageId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['messages', channelId] });
    },
  });
}


export function useCreateChannelMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ serverId, payload }: { serverId: string; payload: CreateChannelRequest }) => createChannel(serverId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers'] });
    },
  });
}

export function useEditChannelMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ serverId, channelId, payload }: { serverId: string; channelId: string; payload: EditChannelRequest }) => editChannel(serverId, channelId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers'] });
    },
  });
}

export function useDeleteChannelMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ serverId, channelId }: { serverId: string; channelId: string }) => deleteChannel(serverId, channelId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers'] });
    },
  });
}

export function useCreateCategoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ serverId, payload }: { serverId: string; payload: CreateCategoryRequest }) =>
      createCategory(serverId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers'] });
    },
  });
}

export function useDeleteCategoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ serverId, categoryId }: { serverId: string; categoryId: string }) =>
      deleteCategory(serverId, categoryId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers'] });
    },
  });
}

/**
 * Reorden optimista: muestra el orden nuevo al instante, lo guarda en el backend y,
 * si falla (p. ej. 403 sin permisos), vuelve al orden anterior.
 */
function useReorderMutation(save: (serverId: string, categories: Category[]) => Promise<void>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ serverId, categories }: { serverId: string; categories: Category[] }) =>
      save(serverId, categories),
    onMutate: async ({ serverId, categories }) => {
      await queryClient.cancelQueries({ queryKey: ['servers'] });
      const previous = queryClient.getQueryData<Server[]>(['servers']);
      queryClient.setQueryData<Server[]>(['servers'], (old) =>
        old?.map((srv) =>
          srv.id === serverId
            ? { ...srv, categories, channels: categories.flatMap((c) => c.channels) }
            : srv
        )
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(['servers'], context.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['servers'] });
    },
  });
}

export function useReorderChannelsMutation() {
  return useReorderMutation(reorderChannels);
}

export function useReorderCategoriesMutation() {
  return useReorderMutation(reorderCategories);
}

export function useRolesQuery(serverId: string | null) {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: ['roles', serverId],
    queryFn: () => getRoles(serverId as string),
    enabled: status === 'authenticated' && Boolean(serverId),
  });
}

export function useRoleMembersQuery(serverId: string | null, roleId: string | null) {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: ['role-members', serverId, roleId],
    queryFn: () => getRoleMembers(serverId as string, roleId as string),
    enabled: status === 'authenticated' && Boolean(serverId) && Boolean(roleId),
  });
}

export function useAssignRoleMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ roleId, userId }: { roleId: string; userId: string }) =>
      assignRoleToMember(serverId, roleId, userId),
    onSuccess: (_data, { roleId }) => {
      queryClient.invalidateQueries({ queryKey: ['server-members', serverId] });
      queryClient.invalidateQueries({ queryKey: ['role-members', serverId, roleId] });
    },
  });
}

export function useRemoveRoleMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ roleId, userId }: { roleId: string; userId: string }) =>
      removeRoleFromMember(serverId, roleId, userId),
    onSuccess: (_data, { roleId }) => {
      queryClient.invalidateQueries({ queryKey: ['server-members', serverId] });
      queryClient.invalidateQueries({ queryKey: ['role-members', serverId, roleId] });
    },
  });
}

export function useCreateRoleMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateRoleRequest) => createRole(serverId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles', serverId] });
    },
  });
}

export function useUpdateRolePermissionsMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ roleId, permissions }: { roleId: string; permissions: string[] }) =>
      updateRolePermissions(serverId, roleId, permissions),
    onSuccess: (updated) => {
      queryClient.setQueryData<Role[]>(['roles', serverId], (old) =>
        old?.map((r) => (r.id === updated.id ? updated : r))
      );
    },
  });
}

export function useUpdateRoleInfoMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ roleId, payload }: { roleId: string; payload: UpdateRoleInfoRequest }) =>
      updateRoleInfo(serverId, roleId, payload),
    onSuccess: (updated) => {
      queryClient.setQueryData<Role[]>(['roles', serverId], (old) =>
        old?.map((r) => (r.id === updated.id ? updated : r))
      );
    },
  });
}

export function useSetDefaultRoleMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (roleId: string) => setDefaultRole(serverId, roleId),
    // El backend también desmarca al rol por defecto anterior, así que se recarga toda la lista
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles', serverId] });
    },
  });
}

export function useDeleteRoleMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (roleId: string) => deleteRole(serverId, roleId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['roles', serverId] });
    },
  });
}

export function useReorderRolesMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (roleIds: string[]) => reorderRoles(serverId, roleIds),
    onSuccess: (updatedRoles) => {
      queryClient.setQueryData<Role[]>(['roles', serverId], updatedRoles);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['roles', serverId] });
    },
  });
}

export function useChannelRoleOverridesQuery(serverId: string | null, channelId: string | null) {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: ['channel-role-overrides', serverId, channelId],
    queryFn: () => getChannelRoleOverrides(serverId as string, channelId as string),
    enabled: status === 'authenticated' && Boolean(serverId) && Boolean(channelId),
  });
}

/** Cambiar una excepción cambia los permisos en el canal (myPermissions viene con los servidores). */
function useInvalidateChannelOverrides(serverId: string) {
  const queryClient = useQueryClient();
  return (channelId: string) => {
    queryClient.invalidateQueries({ queryKey: ['channel-role-overrides', serverId, channelId] });
    queryClient.invalidateQueries({ queryKey: ['servers'] });
  };
}

export function useSetChannelRoleOverrideMutation(serverId: string) {
  const invalidate = useInvalidateChannelOverrides(serverId);
  return useMutation({
    mutationFn: ({ channelId, roleId, allow, deny }: { channelId: string; roleId: string; allow: string[]; deny: string[] }) =>
      setChannelRoleOverride(serverId, channelId, roleId, { allow, deny }),
    onSuccess: (_data, { channelId }) => invalidate(channelId),
  });
}

export function useDeleteChannelRoleOverrideMutation(serverId: string) {
  const invalidate = useInvalidateChannelOverrides(serverId);
  return useMutation({
    mutationFn: ({ channelId, roleId }: { channelId: string; roleId: string }) =>
      deleteChannelRoleOverride(serverId, channelId, roleId),
    onSuccess: (_data, { channelId }) => invalidate(channelId),
  });
}

export function usePendingServerTransferQuery(serverId: string | null) {
  const status = useSession((s) => s.status);

  return useQuery({
    queryKey: ['servers', serverId, 'transfers', 'pending'],
    queryFn: async () => {
      if (!serverId) return null;
      return getPendingServerTransfer(serverId);
    },
    enabled: status === 'authenticated' && Boolean(serverId),
  });
}

export function useInitiateServerTransferMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (targetUserId: string) => initiateServerTransfer(serverId, targetUserId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers', serverId, 'transfers', 'pending'] });
    },
  });
}

export function useAcceptServerTransferMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (transferId?: string) => acceptServerTransfer(serverId, transferId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers'] });
      queryClient.invalidateQueries({ queryKey: ['servers', serverId, 'transfers', 'pending'] });
    },
  });
}

export function useRejectServerTransferMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (transferId?: string) => rejectServerTransfer(serverId, transferId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers', serverId, 'transfers', 'pending'] });
    },
  });
}

export function useCancelServerTransferMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (transferId: string) => cancelServerTransfer(serverId, transferId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers', serverId, 'transfers', 'pending'] });
    },
  });
}

export function useMemberGrowthQuery(
  serverId: string | undefined,
  options?: GetMemberGrowthOptions,
  enabled: boolean = true
) {
  const status = useSession((s) => s.status);
  return useQuery({
    queryKey: ['memberGrowth', serverId, options?.days, options?.start_date, options?.end_date],
    queryFn: () => {
      if (!serverId) throw new Error('serverId is required');
      return getMemberGrowth(serverId, options);
    },
    enabled: status === 'authenticated' && !!serverId && enabled,
    staleTime: 1000 * 60,
  });
}


/**
 * Invitación personalizada (nivel 3 de mejoras): `code` la guarda o la reemplaza, null la quita. Recarga los
 * servidores: el nuevo `vanityInviteCode` viene con el servidor.
 */
export function useVanityInviteMutation(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string | null) => (code === null ? removeVanityInvite(serverId) : setVanityInvite(serverId, code)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['servers'] });
    },
  });
}
