import { api } from './client';
import { getApiMock } from './mock';
import { ApiError, PROBLEM_TYPES } from './errors';
import { appendFile, imageUploadErrorMessage, UPLOAD_TIMEOUT_MS, type UploadableFile } from './images';
import { bitmaskToPermissions } from './roles';
import {
  LOCAL_CATEGORY_PREFIX,
  toBackendCategoryId,
  toCategoryOrder,
  toChannelOrder,
} from './channelLayout';

export { isLocalCategoryId } from './channelLayout';
import {
  Server,
  Category,
  Channel,
  MutualServer,
  ServerBackendResponse,
  ChannelBackendResponse,
  CategoryBackendResponse,
  ServerMember,
  ServerMemberPage,
  ServerMemberBackendResponse,
  ServerMemberPageBackendResponse,
  MemberGrowthResponse,
} from '../types';

export interface CreateServerRequest {
  name: string;
  /** Ícono opcional: File en la web, { uri, name, type } en React Native. */
  icon?: UploadableFile;
}

export interface CreateChannelRequest {
  name: string;
  type: 'text' | 'voice' | 'announcement';
  topic?: string;
  parentId?: string;
}

export interface GetServerMembersOptions {
  limit?: number;
  offset?: number;
}

/**
 * Adaptador: Convierte un miembro del backend (snake_case) al modelo de dominio (camelCase).
 */
export function mapServerMemberFromBackend(raw: ServerMemberBackendResponse): ServerMember {
  return {
    id: raw.id,
    userId: raw.user_id,
    nickname: raw.nickname,
    roleIds: raw.role_ids,
  };
}

/**
 * Consulta una página de miembros de un servidor, con los roles de cada uno.
 * El backend pagina de a 50 por defecto.
 */
export async function getServerMembers(
  serverId: string,
  options: GetServerMembersOptions = {}
): Promise<ServerMemberPage> {
  const raw = await api.get<ServerMemberPageBackendResponse>(`/api/v1/servers/${serverId}/members`, {
    query: { limit: options.limit, offset: options.offset },
  });
  return {
    items: (raw.items || []).map(mapServerMemberFromBackend),
    total: raw.total,
    limit: raw.limit,
    offset: raw.offset,
  };
}

/**
 * Adaptador: Convierte un canal del backend (snake_case) al modelo de dominio (camelCase).
 */
export function mapChannelFromBackend(raw: ChannelBackendResponse): Channel {
  return {
    id: raw.id,
    name: raw.name,
    type: raw.type,
    serverId: raw.server_id,
    categoryId: raw.category_id || undefined,
    position: raw.position,
    topic: raw.topic || undefined,
    myPermissions: raw.my_permissions === undefined ? undefined : bitmaskToPermissions(raw.my_permissions),
  };
}

/**
 * Adaptador: Convierte un servidor del backend (snake_case) al modelo de dominio (camelCase).
 */
export function mapServerFromBackend(raw: ServerBackendResponse): Server {
  const channels = (raw.channels || []).map(mapChannelFromBackend);

  // Canales sin categoría (CA 3: se muestran fuera de cualquier agrupación, en una sección general)
  const uncategorizedChannels = channels.filter((ch) => !ch.categoryId);

  // Categorías persistidas en el backend
  const mappedCategories: Category[] = (raw.categories || []).map((cat) => ({
    id: cat.id,
    serverId: raw.id,
    name: cat.name,
    position: cat.position,
    channels: channels.filter((ch) => ch.categoryId === cat.id),
  }));

  const categories: Category[] = [];
  const isSuspended = raw.is_suspended === true;

  // Si hay canales sin categoría, o si no hay ninguna categoría creada aún, mostramos la sección general.
  // Un servidor suspendido no tiene contenido para mostrar: ni siquiera la sección vacía
  if (!isSuspended && (uncategorizedChannels.length > 0 || mappedCategories.length === 0)) {
    categories.push({
      id: `${LOCAL_CATEGORY_PREFIX}${raw.id}-general`,
      serverId: raw.id,
      name: 'GENERAL',
      channels: uncategorizedChannels,
    });
  }

  categories.push(...mappedCategories);

  return {
    id: raw.id,
    name: raw.name,
    ownerId: raw.owner_id,
    myPermissions: raw.my_permissions === undefined ? undefined : bitmaskToPermissions(raw.my_permissions),
    iconUrl: raw.icon_url || undefined,
    banner: raw.banner_url || undefined,
    description: raw.description || undefined,
    channels,
    categories,
    roles: [],
    members: [],
    // Lo decide Payments (mejoras) y lo guarda Server-Roles: habilita banner, ícono animado e invitación propia
    boostLevel: raw.boost_level ?? 0,
    boostCount: 0,
    vanityInviteCode: raw.vanity_invite_code || undefined,
    createdAt: raw.created_at,
    isSuspended,
  };
}

/** Texto del panel de un servidor suspendido, igual en web y mobile. */
export const SUSPENDED_SERVER_TITLE = 'Servidor suspendido';
export const SUSPENDED_SERVER_MESSAGE =
  'La plataforma suspendió este servidor mientras revisa una denuncia. Su contenido se conserva: vas a poder ' +
  'volver a usarlo cuando se levante la suspensión.';

/**
 * Consulta la lista de servidores a los que pertenece el usuario.
 */
export async function getServers(): Promise<Server[]> {
  const mock = getApiMock();
  if (mock?.getServers) return mock.getServers();

  const rawServers = await api.get<ServerBackendResponse[]>('/api/v1/servers');
  return (rawServers || []).map(mapServerFromBackend);
}

/** Servidores del usuario autenticado donde también está `userId`. */
export async function getMutualServers(userId: string): Promise<MutualServer[]> {
  const mock = getApiMock();
  if (mock?.getMutualServers) return mock.getMutualServers(userId);

  const raw = await api.get<{ id: string; name: string; icon_url?: string | null }[]>(
    `/api/v1/servers/mutual/${encodeURIComponent(userId)}`
  );
  return (raw || []).map(({ id, name, icon_url }) => ({ id, name, ...(icon_url ? { iconUrl: icon_url } : {}) }));
}

/**
 * Crea un nuevo servidor en Server-Roles-Core-Service.
 */
export async function createServer(payload: CreateServerRequest): Promise<Server> {
  const mock = getApiMock();
  if (mock?.createServer) return mock.createServer(payload);

  const formData = new FormData();
  formData.append('name', payload.name);
  if (payload.icon) {
    appendFile(formData, 'icon', payload.icon, 'icon');
  }
  const rawServer = await api.post<ServerBackendResponse>('/api/v1/servers', formData, {
    timeoutMs: payload.icon ? UPLOAD_TIMEOUT_MS : undefined,
  });
  return mapServerFromBackend(rawServer);
}

/**
 * Reemplaza el ícono de un servidor (PUT /servers/{id}/icon, campo "icon"). Hace falta ser el dueño o tener
 * Gestionar servidor. Devuelve el servidor con la URL nueva: la anterior deja de existir.
 */
export async function updateServerIcon(serverId: string, icon: UploadableFile): Promise<Server> {
  const formData = new FormData();
  appendFile(formData, 'icon', icon, 'icon');
  const rawServer = await api.put<ServerBackendResponse>(`/api/v1/servers/${serverId}/icon`, formData, {
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
  return mapServerFromBackend(rawServer);
}

/** Quita el ícono de un servidor (vuelve a mostrar sus iniciales). Mismos permisos que updateServerIcon. */
export async function removeServerIcon(serverId: string): Promise<Server> {
  return mapServerFromBackend(await api.delete<ServerBackendResponse>(`/api/v1/servers/${serverId}/icon`));
}

/** Mensaje para mostrar si no se pudo cambiar o quitar el ícono de un servidor. */
export function serverIconErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 400 && /GIF/i.test(err.detail ?? '')) {
    return 'Los íconos animados (GIF) son un beneficio del nivel 1 de mejoras del servidor.';
  }
  if (err instanceof ApiError && err.status === 403) {
    return 'Necesitás el permiso Gestionar servidor para cambiar el ícono.';
  }
  return imageUploadErrorMessage(err);
}

/** Mismos límites que valida Server-Roles (PATCH /servers/{id}). */
export const SERVER_NAME_MAX_LENGTH = 100;
export const SERVER_DESCRIPTION_MAX_LENGTH = 1000;

export interface UpdateServerRequest {
  name?: string;
  /** Vacía la borra. */
  description?: string;
}

/**
 * Error de validación de la configuración del servidor, o null si se puede mandar. Se valida antes de
 * mandar para avisar enseguida; Server-Roles vuelve a validar y es el que decide.
 */
export function serverSettingsValidationError(payload: UpdateServerRequest): string | null {
  if (payload.name !== undefined) {
    const name = payload.name.trim();
    if (!name) return 'El nombre no puede quedar vacío.';
    if (name.length > SERVER_NAME_MAX_LENGTH) return `El nombre puede tener hasta ${SERVER_NAME_MAX_LENGTH} caracteres.`;
    if (name.includes('\u0000')) return 'El nombre tiene caracteres no permitidos.';
  }
  if (payload.description !== undefined) {
    const description = payload.description.trim();
    if (description.length > SERVER_DESCRIPTION_MAX_LENGTH) {
      return `La descripción puede tener hasta ${SERVER_DESCRIPTION_MAX_LENGTH} caracteres.`;
    }
    if (description.includes('\u0000')) return 'La descripción tiene caracteres no permitidos.';
  }
  return null;
}

/**
 * Cambia el nombre y/o la descripción (PATCH /servers/{id}, solo los campos que se mandan, con trim). Hace
 * falta ser el dueño o tener Gestionar servidor. Los demás miembros lo ven por el evento SERVER_UPDATED.
 */
export async function updateServer(serverId: string, payload: UpdateServerRequest): Promise<Server> {
  const body: UpdateServerRequest = {};
  if (payload.name !== undefined) body.name = payload.name.trim();
  if (payload.description !== undefined) body.description = payload.description.trim();
  return mapServerFromBackend(await api.patch<ServerBackendResponse>(`/api/v1/servers/${serverId}`, body));
}

/** Mensaje para mostrar si no se pudo guardar el nombre o la descripción. */
export function serverSettingsErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403) return 'Necesitás el permiso Gestionar servidor para cambiar la configuración.';
    if (err.status === 404) return 'El servidor ya no existe.';
    if (err.status === 422) {
      const fields = (err.invalidParams ?? []).map((p) => p.name ?? p.loc?.[p.loc.length - 1]);
      if (fields.includes('description')) {
        return `La descripción puede tener hasta ${SERVER_DESCRIPTION_MAX_LENGTH} caracteres.`;
      }
      return `El nombre tiene que tener entre 1 y ${SERVER_NAME_MAX_LENGTH} caracteres.`;
    }
  }
  return 'No se pudo guardar la configuración. Probá de nuevo.';
}

/**
 * Reemplaza el banner (PUT /servers/{id}/banner, campo "banner"). Server-Roles lo recorta al centro a 16:9.
 * Mismos permisos que el ícono.
 */
export async function updateServerBanner(serverId: string, banner: UploadableFile): Promise<Server> {
  const formData = new FormData();
  appendFile(formData, 'banner', banner, 'banner');
  const rawServer = await api.put<ServerBackendResponse>(`/api/v1/servers/${serverId}/banner`, formData, {
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
  return mapServerFromBackend(rawServer);
}

/** Quita el banner (la franja queda con su color, y el ícono encima). */
export async function removeServerBanner(serverId: string): Promise<Server> {
  return mapServerFromBackend(await api.delete<ServerBackendResponse>(`/api/v1/servers/${serverId}/banner`));
}

/** Mensaje para mostrar si no se pudo cambiar o quitar el banner. */
export function serverBannerErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.type === PROBLEM_TYPES.BOOST_LEVEL_REQUIRED) {
    return 'El banner es un beneficio del nivel 2 de mejoras del servidor.';
  }
  if (err instanceof ApiError && err.status === 403) {
    return 'Necesitás el permiso Gestionar servidor para cambiar el banner.';
  }
  return imageUploadErrorMessage(err);
}

/** Nivel de mejoras que desbloquea la invitación personalizada (Payments, ADR-001 §2.10). */
export const VANITY_INVITE_LEVEL = 3;

/** El mismo formato que exige Server-Roles: 3 a 16 caracteres, minúsculas, números y guiones internos. */
const VANITY_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{1,14}[a-z0-9]$/;

/** Lo que escribió el usuario, como lo va a guardar el backend (sin espacios y en minúsculas). */
export function normalizeVanityCode(input: string): string {
  return input.trim().toLowerCase();
}

/** Error de formato para mostrar antes de mandarlo, o null si el código sirve. */
export function vanityCodeError(code: string): string | null {
  return VANITY_CODE_PATTERN.test(code)
    ? null
    : 'De 3 a 16 caracteres: letras minúsculas, números y guiones (no al principio ni al final).';
}

/**
 * Invitación personalizada (beneficio del nivel 3 de mejoras): el servidor elige el código, sin vencimiento ni
 * límite de usos. Se une con el mismo /invite/<código>. Reemplaza la anterior si había.
 */
export async function setVanityInvite(serverId: string, code: string): Promise<Server> {
  return mapServerFromBackend(
    await api.put<ServerBackendResponse>(`/api/v1/servers/${serverId}/vanity-invite`, { code: normalizeVanityCode(code) })
  );
}

/** Quita la invitación personalizada: el código queda libre. */
export async function removeVanityInvite(serverId: string): Promise<Server> {
  return mapServerFromBackend(await api.delete<ServerBackendResponse>(`/api/v1/servers/${serverId}/vanity-invite`));
}

/** Mensaje para mostrar si no se pudo guardar o quitar la invitación personalizada. */
export function vanityInviteErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.type === PROBLEM_TYPES.BOOST_LEVEL_REQUIRED) {
      return `La invitación personalizada es un beneficio del nivel ${VANITY_INVITE_LEVEL} de mejoras del servidor.`;
    }
    if (err.status === 409) return 'Ese código ya lo usa otro servidor. Probá con otro.';
    if (err.status === 422) return 'De 3 a 16 caracteres: letras minúsculas, números y guiones (no al principio ni al final).';
    if (err.status === 403) return 'Necesitás el permiso Gestionar servidor para cambiar la invitación.';
  }
  return 'No se pudo guardar la invitación. Probá de nuevo.';
}

/**
 * Crea un canal dentro de un servidor específico.
 */
export async function createChannel(
  serverId: string,
  payload: CreateChannelRequest
): Promise<Channel> {
  const backendPayload = {
    name: payload.name,
    type: payload.type,
    category_id: toBackendCategoryId(payload.parentId) ?? undefined,
  };
  const rawChannel = await api.post<ChannelBackendResponse>(`/api/v1/servers/${serverId}/channels`, backendPayload);
  return mapChannelFromBackend(rawChannel);
}

/**
 * Elimina un canal de un servidor.
 */
export async function deleteChannel(serverId: string, channelId: string): Promise<void> {
  await api.delete(`/api/v1/servers/${serverId}/channels/${channelId}`);
}


export interface EditChannelRequest {
  name?: string;
  topic?: string;
  categoryId?: string | null;
}

/**
 * Edita un canal de un servidor.
 */
export async function editChannel(serverId: string, channelId: string, payload: EditChannelRequest): Promise<Channel> {
  const backendPayload: Record<string, string | null | undefined> = {};
  if (payload.name !== undefined) backendPayload.name = payload.name;
  if (payload.topic !== undefined) backendPayload.topic = payload.topic;
  if (payload.categoryId !== undefined) backendPayload.category_id = toBackendCategoryId(payload.categoryId);

  const rawChannel = await api.patch<ChannelBackendResponse>(`/api/v1/servers/${serverId}/channels/${channelId}`, backendPayload);
  return mapChannelFromBackend(rawChannel);
}

export interface CreateCategoryRequest {
  name: string;
}

/**
 * Crea una nueva categoría dentro de un servidor específico.
 */
export async function createCategory(serverId: string, payload: CreateCategoryRequest): Promise<Category> {
  const rawCategory = await api.post<CategoryBackendResponse>(`/api/v1/servers/${serverId}/categories`, payload);
  return {
    id: rawCategory.id,
    serverId: rawCategory.server_id,
    name: rawCategory.name,
    position: rawCategory.position,
    channels: [],
  };
}

/**
 * Obtiene las categorías de un servidor.
 */
export async function getCategories(serverId: string): Promise<Category[]> {
  const rawCategories = await api.get<CategoryBackendResponse[]>(`/api/v1/servers/${serverId}/categories`);
  return (rawCategories || []).map((cat) => ({
    id: cat.id,
    serverId: cat.server_id,
    name: cat.name,
    position: cat.position,
    channels: [],
  }));
}

/**
 * Elimina una categoría de un servidor.
 */
export async function deleteCategory(serverId: string, categoryId: string): Promise<void> {
  await api.delete(`/api/v1/servers/${serverId}/categories/${categoryId}`);
}

export async function createInvite(serverId: string, payload: { maxUses?: number, expiresInSeconds?: number }): Promise<{ code: string }> {
  return await api.post(`/api/v1/servers/${serverId}/invites`, {
    max_uses: payload.maxUses || undefined,
    expires_in_seconds: payload.expiresInSeconds || undefined
  });
}

export async function joinServerViaInvite(code: string): Promise<{ server_id: string }> {
  return await api.post(`/api/v1/invites/${code}/join`);
}

export async function leaveServer(serverId: string): Promise<void> {
  await api.delete(`/api/v1/servers/${serverId}/leave`);
}

export async function deleteServer(serverId: string): Promise<void> {
  await api.delete(`/api/v1/servers/${serverId}`);
}


/** Respuesta de GET /api/v1/invites/{code}: el servidor al que lleva la invitación. */
export interface InvitePreviewResponse {
  server_name: string;
  server_description?: string | null;
  server_icon?: string | null;
  member_count?: number;
}

export async function getInvitePreview(code: string): Promise<InvitePreviewResponse> {
  return await api.get<InvitePreviewResponse>(`/api/v1/invites/${code}`);
}

/**
 * Guarda el orden de todos los canales del servidor tal como se muestran en `categories`
 * (incluye la categoría de cada canal, así un arrastre también puede moverlo de categoría).
 */
export async function reorderChannels(serverId: string, categories: Category[]): Promise<void> {
  await api.put(`/api/v1/servers/${serverId}/channels/order`, { channels: toChannelOrder(categories) });
}

/** Guarda el orden de todas las categorías del servidor tal como se muestran en `categories`. */
export async function reorderCategories(serverId: string, categories: Category[]): Promise<void> {
  await api.put(`/api/v1/servers/${serverId}/categories/order`, { category_ids: toCategoryOrder(categories) });
}

export interface GetMemberGrowthOptions {
  days?: number;
  start_date?: string;
  end_date?: string;
}

export async function getMemberGrowth(
  serverId: string,
  options?: GetMemberGrowthOptions
): Promise<MemberGrowthResponse> {
  const params = new URLSearchParams();
  if (options?.days !== undefined) {
    params.set('days', String(options.days));
  }
  if (options?.start_date) {
    params.set('start_date', options.start_date);
  }
  if (options?.end_date) {
    params.set('end_date', options.end_date);
  }
  const query = params.toString() ? `?${params.toString()}` : '';
  return await api.get<MemberGrowthResponse>(`/api/v1/servers/${serverId}/metrics/member-growth${query}`);
}

