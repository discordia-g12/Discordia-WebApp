import React, { useState } from 'react'
import { View } from 'react-native'
import {
  ApiError,
  REPORT_STATUS_FILTER_OPTIONS,
  REPORT_STATUS_LABEL,
  reportQueueErrorMessage,
  useReviewReport,
  useServerReports,
  type ReportStatusFilter,
  type ServerReport,
} from '@discordia/core'
import { makeStyles } from '../../../theme'
import { ActionLink, BlockButton, Choice, EmptyState, Skeleton, Text, UnderlineInput } from '../../../ui'
import { useUI } from '../../../providers/AppProviders'
import { useUserDisplay } from '../../../hooks/useUserProfiles'
import type { Channel } from '../../../types'
import { Feedback, SettingsCell } from '../SettingsScreen'

const NOTE_MAX = 500

type Decision = 'resolved' | 'dismissed'

interface ReportsSectionProps {
  serverId: string
  channels: Channel[]
}

/**
 * Cola de reportes del servidor (historia #62, CA 1), igual que en la web: quién reportó, a quién, el motivo y la
 * copia del mensaje. Los moderadores lo marcan resuelto o descartado, con una nota opcional.
 */
export function ReportsSection({ serverId, channels }: ReportsSectionProps) {
  const styles = useStyles()
  const [status, setStatus] = useState<ReportStatusFilter>('pending')
  const query = useServerReports(serverId || null, status)
  const items = query.data?.items ?? []
  const describeUser = useUserDisplay(items.flatMap(r => [r.reporterId, r.targetUserId, ...(r.reviewedBy ? [r.reviewedBy] : [])]))
  const nameOf = (id: string) => describeUser(id).name
  const channelName = (id: string) => channels.find(c => c.id === id)?.name
  const forbidden = query.error instanceof ApiError && query.error.status === 403

  return (
    <SettingsCell title="Reportes">
      <Choice label="Estado de los reportes" options={REPORT_STATUS_FILTER_OPTIONS} value={status} onChange={setStatus} />
      {query.data && (
        <Text variant="meta" tone="muted">
          / {query.data.pendingCount === 1 ? '1 reporte pendiente' : `${query.data.pendingCount} reportes pendientes`}
        </Text>
      )}
      {query.isLoading && <Skeleton lines={3} label="Cargando reportes" />}
      {query.isError && !query.data && (
        forbidden ? (
          <EmptyState title="sin permiso" hint="solo los moderadores del servidor ven los reportes" />
        ) : (
          <View style={styles.row}>
            <Feedback tone="error">{reportQueueErrorMessage(query.error, 'list')}</Feedback>
            <ActionLink size="bodySmall" onPress={() => query.refetch()}>
              reintentar
            </ActionLink>
          </View>
        )
      )}
      {query.data && items.length === 0 && (
        <EmptyState
          title={status === 'pending' ? 'no hay reportes pendientes' : 'no hay reportes'}
          hint="los reportes que hagan los miembros aparecerán aquí"
        />
      )}
      {items.map(report => (
        <ReportItem key={report.id} serverId={serverId} report={report} nameOf={nameOf} channelName={channelName} />
      ))}
      {!!query.data?.nextCursor && (
        <Text variant="meta" tone="muted">
          / Se muestran los más recientes. Revisá estos para ver los que siguen.
        </Text>
      )}
    </SettingsCell>
  )
}

function messageCopy(content: string, attachmentCount: number): string {
  const attachments = attachmentCount === 1 ? '1 adjunto' : `${attachmentCount} adjuntos`
  if (content) return attachmentCount > 0 ? `${content} (+${attachments})` : content
  return attachmentCount > 0 ? `/ ${attachments}` : '/ sin texto'
}

function ReportItem({
  serverId,
  report,
  nameOf,
  channelName,
}: {
  serverId: string
  report: ServerReport
  nameOf: (id: string) => string
  channelName: (id: string) => string | undefined
}) {
  const styles = useStyles()
  const { showToast } = useUI()
  const review = useReviewReport(serverId)
  const [decision, setDecision] = useState<Decision | null>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const reporter = nameOf(report.reporterId)
  const target = nameOf(report.targetUserId)
  const channel = report.message ? channelName(report.message.channelId) : undefined
  const when = new Date(report.createdAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })

  const submit = () => {
    if (!decision) return
    setError(null)
    review.mutate(
      { reportId: report.id, status: decision, note },
      {
        onSuccess: () => {
          showToast(decision === 'resolved' ? 'Reporte resuelto' : 'Reporte descartado', 'success')
          setDecision(null)
          setNote('')
        },
        onError: err => setError(reportQueueErrorMessage(err, 'review')),
      },
    )
  }

  return (
    <View style={styles.item}>
      <Text variant="bodySmall">
        <Text variant="bodySmall" bold>
          {reporter}
        </Text>
        {report.targetType === 'message' ? ' reportó un mensaje de ' : ' reportó a '}
        <Text variant="bodySmall" bold>
          {target}
        </Text>
        {channel ? ` en #${channel}` : ''}
      </Text>
      <Text variant="meta" tone="muted">
        {when} · {REPORT_STATUS_LABEL[report.status]}
        {report.reviewedBy ? ` por ${nameOf(report.reviewedBy)}` : ''}
      </Text>
      {report.message && (
        <View style={styles.quote}>
          <Text variant="bodySmall" tone="muted">
            {messageCopy(report.message.content, report.message.attachmentCount)}
          </Text>
        </View>
      )}
      <Text variant="bodySmall">motivo: {report.reason}</Text>
      {!!report.reviewNote && (
        <Text variant="meta" tone="muted">
          nota: {report.reviewNote}
        </Text>
      )}
      {report.status === 'pending' &&
        (decision ? (
          <View style={styles.form}>
            <UnderlineInput
              label="nota (opcional)"
              value={note}
              onChangeText={setNote}
              maxLength={NOTE_MAX}
              placeholder={decision === 'resolved' ? 'qué se hizo' : 'por qué se descarta'}
              disabled={review.isPending}
            />
            <View style={styles.row}>
              <ActionLink size="bodySmall" onPress={() => setDecision(null)} disabled={review.isPending}>
                cancelar
              </ActionLink>
              <BlockButton loading={review.isPending} onPress={submit}>
                {decision === 'resolved' ? 'Resolver' : 'Descartar'}
              </BlockButton>
            </View>
          </View>
        ) : (
          <View style={styles.row}>
            <ActionLink size="bodySmall" onPress={() => setDecision('resolved')} accessibilityLabel={`Resolver el reporte de ${reporter}`}>
              resolver
            </ActionLink>
            <ActionLink size="bodySmall" onPress={() => setDecision('dismissed')} accessibilityLabel={`Descartar el reporte de ${reporter}`}>
              descartar
            </ActionLink>
          </View>
        ))}
      {error && <Feedback tone="error">{error}</Feedback>}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  item: {
    gap: t.space[2],
    paddingVertical: t.space[3],
    borderTopWidth: t.lines.hairline,
    borderColor: t.colors.line,
  },
  quote: {
    paddingLeft: t.space[3],
    borderLeftWidth: t.lines.hairline,
    borderLeftColor: t.colors.lineStrong,
  },
  form: { gap: t.space[3] },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space[4] },
}))
