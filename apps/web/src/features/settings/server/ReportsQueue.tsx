import { useState } from 'react';
import {
  ApiError,
  REPORT_STATUS_FILTER_OPTIONS,
  REPORT_STATUS_LABEL,
  reportQueueErrorMessage,
  useReviewReport,
  useServerReports,
  useUserProfiles,
  type ReportStatusFilter,
  type ServerReport,
} from '@discordia/core';
import { ActionLink, BlockButton, Choice, EmptyState, Skeleton, UnderlineInput } from '../../../ui';
import { showToast } from '../../../app/uiStore';
import { Feedback } from '../SettingsScreen';
import styles from './ReportsQueue.module.css';

const NOTE_MAX = 500;

export interface ReportsQueueProps {
  serverId: string;
  /** Nombre del canal por id, para mostrar dónde estaba el mensaje reportado. */
  channelName?: (channelId: string) => string | undefined;
}

type Decision = 'resolved' | 'dismissed';

const DECISION_LABEL: Record<Decision, string> = { resolved: 'Resolver', dismissed: 'Descartar' };

/**
 * Cola de reportes del servidor (historia #62, CA 1): lo que reportaron los miembros, para que los moderadores lo
 * revisen. Cada reporte muestra quién reportó, a quién, el motivo y la copia del mensaje tomada al reportarlo (se
 * ve aunque después lo hayan borrado). Revisarlo es marcarlo resuelto o descartado, con una nota opcional.
 */
export function ReportsQueue({ serverId, channelName }: ReportsQueueProps) {
  const [status, setStatus] = useState<ReportStatusFilter>('pending');
  const query = useServerReports(serverId, status);
  const items = query.data?.items ?? [];
  const profiles = useUserProfiles(items.flatMap((r) => [r.reporterId, r.targetUserId, r.reviewedBy ?? '']));
  const nameOf = (id: string) => profiles[id]?.displayName || profiles[id]?.username || id;
  const forbidden = query.error instanceof ApiError && query.error.status === 403;

  return (
    <div className={styles.queue}>
      <Choice label="Estado de los reportes" options={REPORT_STATUS_FILTER_OPTIONS} value={status} onChange={setStatus} />
      {query.data && (
        <p className={styles.meta} role="status">
          / {query.data.pendingCount === 1 ? '1 reporte pendiente' : `${query.data.pendingCount} reportes pendientes`}
        </p>
      )}
      {query.isLoading && <Skeleton lines={3} label="Cargando reportes" />}
      {query.isError &&
        !query.data &&
        (forbidden ? (
          <EmptyState title="sin permiso" hint="solo los moderadores del servidor ven los reportes" />
        ) : (
          <Feedback tone="error">
            / {reportQueueErrorMessage(query.error, 'list')} <ActionLink onPress={() => query.refetch()}>reintentar</ActionLink>
          </Feedback>
        ))}
      {query.data && items.length === 0 && (
        <EmptyState
          title={status === 'pending' ? 'no hay reportes pendientes' : 'no hay reportes'}
          hint="los reportes que hagan los miembros aparecerán aquí"
        />
      )}
      {items.length > 0 && (
        <ul className={styles.list} aria-label="Reportes">
          {items.map((report) => (
            <ReportItem key={report.id} serverId={serverId} report={report} nameOf={nameOf} channelName={channelName} />
          ))}
        </ul>
      )}
      {query.data?.nextCursor && (
        <p className={styles.meta}>/ Se muestran los más recientes. Revisá estos para ver los que siguen.</p>
      )}
    </div>
  );
}

/** El texto del mensaje reportado, con cuántos adjuntos tenía. */
function messageCopy(content: string, attachmentCount: number): string {
  const attachments = attachmentCount === 1 ? '1 adjunto' : `${attachmentCount} adjuntos`;
  if (content) return attachmentCount > 0 ? `${content} (+${attachments})` : content;
  return attachmentCount > 0 ? `/ ${attachments}` : '/ sin texto';
}

function ReportItem({
  serverId,
  report,
  nameOf,
  channelName,
}: {
  serverId: string;
  report: ServerReport;
  nameOf: (id: string) => string;
  channelName?: (channelId: string) => string | undefined;
}) {
  const review = useReviewReport(serverId);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const target = nameOf(report.targetUserId);
  const when = new Date(report.createdAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
  const message = report.message;
  const channel = message ? channelName?.(message.channelId) : undefined;

  const submit = () => {
    if (!decision) return;
    setError(null);
    review.mutate(
      { reportId: report.id, status: decision, note },
      {
        onSuccess: () => {
          showToast(decision === 'resolved' ? 'Reporte resuelto.' : 'Reporte descartado.', 'success');
          setDecision(null);
          setNote('');
        },
        onError: (err) => setError(reportQueueErrorMessage(err, 'review')),
      }
    );
  };

  return (
    <li className={styles.item}>
      <p className={styles.head}>
        <strong>{nameOf(report.reporterId)}</strong>{' '}
        {report.targetType === 'message' ? (
          <>
            reportó un mensaje de <strong>{target}</strong>
            {channel ? ` en #${channel}` : ''}
          </>
        ) : (
          <>
            reportó a <strong>{target}</strong>
          </>
        )}
      </p>
      <p className={styles.meta}>
        {when} · {REPORT_STATUS_LABEL[report.status]}
        {report.reviewedBy && ` por ${nameOf(report.reviewedBy)}`}
      </p>
      {message && (
        <blockquote className={styles.quote} aria-label="Mensaje reportado">
          {messageCopy(message.content, message.attachmentCount)}
        </blockquote>
      )}
      <p className={styles.reason}>
        <span className={styles.meta}>motivo: </span>
        {report.reason}
      </p>
      {report.reviewNote && <p className={styles.meta}>nota: {report.reviewNote}</p>}
      {report.status === 'pending' &&
        (decision ? (
          <form
            className={styles.actions}
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <UnderlineInput
              className={styles.note}
              label="nota (opcional)"
              value={note}
              maxLength={NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              placeholder={decision === 'resolved' ? 'qué se hizo' : 'por qué se descarta'}
              autoFocus
            />
            <ActionLink onPress={() => setDecision(null)}>cancelar</ActionLink>
            <BlockButton type="submit" loading={review.isPending}>
              {DECISION_LABEL[decision]}
            </BlockButton>
          </form>
        ) : (
          <span className={styles.actions}>
            <ActionLink onPress={() => setDecision('resolved')} aria-label={`Resolver el reporte de ${nameOf(report.reporterId)}`}>
              resolver
            </ActionLink>
            <ActionLink onPress={() => setDecision('dismissed')} aria-label={`Descartar el reporte de ${nameOf(report.reporterId)}`}>
              descartar
            </ActionLink>
          </span>
        ))}
      {error && <Feedback tone="error">/ {error}</Feedback>}
    </li>
  );
}
