import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { ApiError, NetworkError, TimeoutError } from './errors';

/**
 * "Reportar mensaje o usuario" (historia #62). Los reportes viven en Notification-Audit-Metrics (ADR-010):
 * cualquier miembro reporta un mensaje que ve o a otro miembro con un motivo, y los moderadores del servidor (el
 * dueño y quienes tienen permisos de moderación) reciben un aviso y lo revisan en la cola. El backend decide quién
 * puede qué; acá solo se muestra lo que responde.
 */

export const REPORT_REASON_MAX_LENGTH = 500;

export type ReportTargetType = 'message' | 'user';
export type ReportStatus = 'pending' | 'resolved' | 'dismissed';
export type ReportStatusFilter = ReportStatus | 'all';

export type NewReportInput =
  | { targetType: 'message'; messageId: string; reason: string }
  | { targetType: 'user'; userId: string; reason: string };

/** Lo que recibe quien reportó. */
export interface CreatedReport {
  id: string;
  serverId: string;
  targetType: ReportTargetType;
  targetUserId: string;
  messageId: string | null;
  reason: string;
  status: ReportStatus;
  createdAt: string;
}

/** Copia del mensaje tomada al reportarlo: se ve aunque el autor lo haya borrado después. */
export interface ReportedMessage {
  id: string;
  channelId: string;
  threadId: string | null;
  content: string;
  attachmentCount: number;
  createdAt: string | null;
}

/** Un reporte como lo ven los moderadores (y el staff en el expediente). */
export interface ServerReport {
  id: string;
  serverId: string;
  reporterId: string;
  targetType: ReportTargetType;
  /** El autor del mensaje o el usuario reportado. */
  targetUserId: string;
  message: ReportedMessage | null;
  reason: string;
  status: ReportStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
}

export interface ServerReportPage {
  items: ServerReport[];
  /** Pendientes del servidor, sin importar el filtro. */
  pendingCount: number;
  nextCursor: string | null;
}

export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  pending: 'pendiente',
  resolved: 'resuelto',
  dismissed: 'descartado',
};

export const REPORT_STATUS_FILTER_OPTIONS: { value: ReportStatusFilter; label: string }[] = [
  { value: 'pending', label: 'pendientes' },
  { value: 'resolved', label: 'resueltos' },
  { value: 'dismissed', label: 'descartados' },
  { value: 'all', label: 'todos' },
];

const reportsPath = (serverId: string) => `/api/v1/servers/${encodeURIComponent(serverId)}/reports`;

export function createReport(serverId: string, input: NewReportInput): Promise<CreatedReport> {
  return api.post<CreatedReport>(reportsPath(serverId), { ...input, reason: input.reason.trim() });
}

export function listServerReports(serverId: string, status: ReportStatusFilter = 'pending'): Promise<ServerReportPage> {
  return api.get<ServerReportPage>(reportsPath(serverId), { query: { status } });
}

export function reviewReport(
  serverId: string,
  reportId: string,
  review: { status: 'resolved' | 'dismissed'; note?: string },
): Promise<ServerReport> {
  const note = review.note?.trim();
  return api.patch<ServerReport>(`${reportsPath(serverId)}/${encodeURIComponent(reportId)}`, {
    status: review.status,
    ...(note ? { note } : {}),
  });
}

export const serverReportsQueryKey = (serverId: string) => ['reports', serverId] as const;

const noRetryOnClientError = (failureCount: number, error: unknown) =>
  !(error instanceof ApiError && error.status < 500) && failureCount < 2;

/** La cola de reportes del servidor (moderadores). */
export function useServerReports(serverId: string | null, status: ReportStatusFilter = 'pending') {
  return useQuery({
    queryKey: [...serverReportsQueryKey(serverId ?? ''), status] as const,
    queryFn: () => listServerReports(serverId as string, status),
    enabled: !!serverId,
    placeholderData: keepPreviousData,
    retry: noRetryOnClientError,
  });
}

export function useCreateReport(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewReportInput) => createReport(serverId, input),
    // Si quien reporta también modera, su cola lo muestra enseguida
    onSuccess: () => queryClient.invalidateQueries({ queryKey: serverReportsQueryKey(serverId) }),
  });
}

export function useReviewReport(serverId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ reportId, ...review }: { reportId: string; status: 'resolved' | 'dismissed'; note?: string }) =>
      reviewReport(serverId, reportId, review),
    onSettled: () => queryClient.invalidateQueries({ queryKey: serverReportsQueryKey(serverId) }),
  });
}

/** Qué decirle a quien reporta si no se pudo. El 409 es el CA 2: ya tiene uno pendiente sobre lo mismo. */
export function reportErrorMessage(error: unknown, targetType: ReportTargetType): string {
  if (error instanceof NetworkError || error instanceof TimeoutError) {
    return 'No pudimos conectar con el servidor. Revisá tu conexión y probá de nuevo.';
  }
  if (error instanceof ApiError) {
    switch (error.status) {
      case 409:
        return targetType === 'message'
          ? 'Ya tenés un reporte pendiente sobre este mensaje.'
          : 'Ya tenés un reporte pendiente sobre este usuario.';
      case 400: {
        // Notification dice qué campo falló (`errors`, que llega como invalidParams), p. ej. "No podés reportar tu propio mensaje"
        const first = error.invalidParams?.[0]?.msg;
        return first ? `${first}.` : 'Revisá el motivo del reporte.';
      }
      case 403:
        return 'Solo los miembros del servidor pueden reportar.';
      case 429:
        return 'Hiciste muchos reportes seguidos. Probá de nuevo en unos minutos.';
      case 404:
        return targetType === 'message' ? 'Ese mensaje ya no existe.' : 'Ese usuario ya no es miembro del servidor.';
    }
  }
  return 'No se pudo enviar el reporte. Probá de nuevo en un rato.';
}

/** Qué decirle a un moderador si no carga la cola o no se pudo revisar un reporte. */
export function reportQueueErrorMessage(error: unknown, action: 'list' | 'review'): string {
  if (error instanceof NetworkError || error instanceof TimeoutError) {
    return 'No pudimos conectar con el servidor. Revisá tu conexión y probá de nuevo.';
  }
  if (error instanceof ApiError) {
    if (error.status === 403) return 'No tenés permisos de moderación en este servidor.';
    if (action === 'review' && error.status === 409) return 'Otro moderador ya revisó este reporte.';
    if (action === 'review' && error.status === 404) return 'Ese reporte ya no existe.';
  }
  return action === 'list' ? 'No pudimos traer los reportes.' : 'No se pudo guardar la revisión.';
}
