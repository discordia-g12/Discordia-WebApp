import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { ApiError, NetworkError, PROBLEM_TYPES, TimeoutError } from '../api/errors';
import { isForbidden, isUnauthorized } from './platformStatus';
import type { ServerReport } from '../api/reports';
import { adminServersQueryKey } from './serverSuspensions';
import { platformAccountsQueryKey } from './userSuspensions';

/**
 * Expedientes de investigación del backoffice (historia optativa): todo lo que la plataforma sabe de un usuario o
 * de un servidor, en una respuesta. Los arma Notification-Audit-Metrics (GET /api/v1/admin/cases/..., ADR-009)
 * consultando Auth-User, Server-Roles, Chat, su registro de auditoría y los reportes (ADR-010). Kong exige el rol staff y el servicio lo
 * vuelve a chequear: el front solo muestra el 401 o el 403 que devuelvan.
 *
 * Si una fuente no respondió, esa parte viene en null y `partial` en true: el resto sirve igual.
 */

export const CASE_DEFAULT_DAYS = 30;

export type ModerationAction =
  | 'MEMBER_BAN_ADD'
  | 'MEMBER_BAN_REMOVE'
  | 'MEMBER_KICK'
  | 'MEMBER_MUTE'
  | 'MEMBER_UNMUTE'
  | 'MESSAGE_DELETE';

export const MODERATION_ACTION_LABEL: Record<ModerationAction, string> = {
  MEMBER_BAN_ADD: 'baneo',
  MEMBER_BAN_REMOVE: 'baneo levantado',
  MEMBER_KICK: 'expulsión',
  MEMBER_MUTE: 'silencio',
  MEMBER_UNMUTE: 'silencio levantado',
  MESSAGE_DELETE: 'mensaje borrado',
};

export interface ModerationEntry {
  id: string;
  serverId: string;
  action: ModerationAction;
  /** Quién moderó (id de usuario). */
  actorId: string;
  /** A quién (id de usuario); null en acciones sin destinatario. */
  targetId: string | null;
  reason: string | null;
  createdAt: string;
}

export interface ModerationHistory {
  /** Cuenta todas las acciones, aunque `items` traiga solo las 50 más recientes. */
  summary: { bans: number; kicks: number; mutes: number; deletedMessages: number };
  items: ModerationEntry[];
  hasMore: boolean;
}

/** Reportes recibidos (usuario, en cualquier servidor) o del servidor: resumen y los 50 más recientes. */
export interface CaseReports {
  summary: { total: number; pending: number };
  items: ServerReport[];
  hasMore: boolean;
}

export interface CaseAccount {
  userId: string;
  username: string;
  displayName: string | null;
  email: string | null;
  createdAt: string | null;
  isSuspended: boolean;
  suspendedAt: string | null;
  suspendedBy: string | null;
  suspensionReason: string | null;
}

export interface CaseUserServer {
  id: string;
  name: string;
  iconUrl: string | null;
  isOwner: boolean;
  joinedAt: string | null;
  memberCount: number;
  isSuspended: boolean;
}

export interface CaseUserActivity {
  from: string;
  to: string;
  messages: number;
  /** De esos mensajes, los que hoy están borrados. */
  deletedMessages: number;
  /** Canales de servidor distintos donde escribió. */
  channels: number;
  /** Conversaciones directas distintas donde escribió. */
  directMessages: number;
  /** Su último mensaje, de cualquier fecha. */
  lastMessageAt: string | null;
}

export interface UserCaseFile {
  /** Id canónico (si se pidió por un alias, el de la cuenta). */
  userId: string;
  generatedAt: string;
  partial: boolean;
  account: CaseAccount | null;
  servers: CaseUserServer[] | null;
  activity: CaseUserActivity | null;
  moderation: ModerationHistory | null;
  /** null: no se pudieron leer. */
  reports: CaseReports | null;
}

export interface CaseServer {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  iconUrl: string | null;
  memberCount: number;
  boostLevel: number;
  createdAt: string | null;
  isSuspended: boolean;
  suspendedAt: string | null;
  suspendedBy: string | null;
  suspensionReason: string | null;
}

export interface CaseServerActivity {
  from: string;
  to: string;
  /** null: esa fuente no respondió. */
  activeMembers: number | null;
  messagesSent: number | null;
  newMembers: number | null;
  partial: boolean;
}

export interface ServerCaseFile {
  serverId: string;
  generatedAt: string;
  partial: boolean;
  server: CaseServer;
  activity: CaseServerActivity | null;
  moderation: ModerationHistory | null;
  /** null: no se pudieron leer. */
  reports: CaseReports | null;
}

// Debajo de las claves de cuentas y de servidores: suspender, reactivar, levantar o eliminar desde el
// expediente (o desde otra sección) lo refresca solo, sin invalidaciones extra.
export const userCaseQueryKey = (userId: string, days: number) =>
  [...platformAccountsQueryKey, 'case', userId, days] as const;
export const serverCaseQueryKey = (serverId: string, days: number) =>
  [...adminServersQueryKey, 'case', serverId, days] as const;

export function getUserCaseFile(userId: string, days: number = CASE_DEFAULT_DAYS): Promise<UserCaseFile> {
  return api.get<UserCaseFile>(`/api/v1/admin/cases/users/${encodeURIComponent(userId)}`, { query: { days } });
}

export function getServerCaseFile(serverId: string, days: number = CASE_DEFAULT_DAYS): Promise<ServerCaseFile> {
  return api.get<ServerCaseFile>(`/api/v1/admin/cases/servers/${encodeURIComponent(serverId)}`, { query: { days } });
}

const noRetryOnClientError = (failureCount: number, error: unknown) =>
  !isUnauthorized(error) && !isForbidden(error) && !(error instanceof ApiError && error.status === 404) && failureCount < 2;

/** Expediente de un usuario. Sin id no pide nada. */
export function useUserCaseFile(userId: string | null, days: number = CASE_DEFAULT_DAYS) {
  return useQuery({
    queryKey: userCaseQueryKey(userId ?? '', days),
    queryFn: () => getUserCaseFile(userId as string, days),
    enabled: userId !== null && userId !== '',
    retry: noRetryOnClientError,
  });
}

/** Expediente de un servidor. Sin id no pide nada. */
export function useServerCaseFile(serverId: string | null, days: number = CASE_DEFAULT_DAYS) {
  return useQuery({
    queryKey: serverCaseQueryKey(serverId ?? '', days),
    queryFn: () => getServerCaseFile(serverId as string, days),
    enabled: serverId !== null && serverId !== '',
    retry: noRetryOnClientError,
  });
}

/** Mensaje para el staff cuando no se puede abrir un expediente. Siempre dice qué hacer. */
export function caseFileErrorMessage(error: unknown, target: 'user' | 'server'): string {
  if (error instanceof NetworkError || error instanceof TimeoutError) {
    return 'No pudimos conectar con el servidor. Revisá tu conexión y probá de nuevo.';
  }
  if (isUnauthorized(error)) return 'Tu sesión venció, volvé a iniciar sesión.';
  if (error instanceof ApiError && error.type === PROBLEM_TYPES.ACCOUNT_SUSPENDED) {
    return 'Tu propia cuenta está suspendida.';
  }
  if (isForbidden(error)) return 'Tu cuenta no tiene permisos de staff: el servidor rechazó el pedido.';
  if (error instanceof ApiError && error.status === 404) {
    return target === 'user' ? 'Esa cuenta no existe.' : 'Ese servidor no existe (o ya fue eliminado).';
  }
  if (error instanceof ApiError && error.status === 503) {
    return 'El servicio de servidores no responde. Probá de nuevo en un rato.';
  }
  return 'No pudimos abrir el expediente.';
}
