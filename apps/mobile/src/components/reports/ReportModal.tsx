import React, { useState } from 'react'
import { View } from 'react-native'
import { REPORT_REASON_MAX_LENGTH, reportErrorMessage, useCreateReport } from '@discordia/core'
import { makeStyles } from '../../theme'
import { Modal, ModalActions, ModalForm, Text, UnderlineInput } from '../../ui'
import { useUI } from '../../providers/AppProviders'

/**
 * Qué se está por reportar: un mensaje o un miembro del servidor. `label` es cómo se nombra en la bajada ("el
 * mensaje de Ana", "a Ana"); `preview`, el comienzo del mensaje.
 */
export type ReportTarget =
  | { serverId: string; targetType: 'message'; messageId: string; label: string; preview?: string }
  | { serverId: string; targetType: 'user'; userId: string; label: string }

interface ReportModalProps {
  /** null: cerrado. */
  target: ReportTarget | null
  onClose: () => void
}

/**
 * Reportar un mensaje o a un miembro (historia #62), igual que en la web: un motivo de hasta 500 caracteres. Los
 * moderadores del servidor reciben un aviso (CA 1); si ya había uno pendiente sobre lo mismo, se dice acá (CA 2).
 */
export default function ReportModal({ target, onClose }: ReportModalProps) {
  // El último abierto: mientras la cortina baja, el contenido sigue ahí
  const [shown, setShown] = useState(target)
  if (target && target !== shown) setShown(target)

  return (
    <Modal
      visible={!!target}
      title={shown?.targetType === 'user' ? 'Reportar usuario' : 'Reportar mensaje'}
      description={shown ? `Vas a reportar ${shown.label}. Solo lo ven los moderadores del servidor.` : undefined}
      onClose={onClose}
    >
      {shown && <ReportForm key={reportKey(shown)} target={shown} onClose={onClose} />}
    </Modal>
  )
}

const reportKey = (target: ReportTarget) =>
  `${target.serverId}:${target.targetType === 'message' ? target.messageId : target.userId}`

function ReportForm({ target, onClose }: { target: ReportTarget; onClose: () => void }) {
  const styles = useStyles()
  const { showToast } = useUI()
  const createReport = useCreateReport(target.serverId)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | undefined>()
  const trimmed = reason.trim()

  const submit = () => {
    if (!trimmed || createReport.isPending) return
    setError(undefined)
    const input =
      target.targetType === 'message'
        ? { targetType: 'message' as const, messageId: target.messageId, reason: trimmed }
        : { targetType: 'user' as const, userId: target.userId, reason: trimmed }
    createReport.mutate(input, {
      onSuccess: () => {
        showToast('Reporte enviado. Los moderadores del servidor lo van a revisar.', 'success')
        onClose()
      },
      onError: err => setError(reportErrorMessage(err, target.targetType)),
    })
  }

  return (
    <ModalForm>
      {target.targetType === 'message' && !!target.preview && (
        <View style={styles.preview}>
          <Text variant="bodySmall" tone="muted" numberOfLines={3}>
            “{target.preview}”
          </Text>
        </View>
      )}
      <UnderlineInput
        label="motivo"
        required
        value={reason}
        onChangeText={setReason}
        placeholder="contá qué pasó: spam, acoso, contenido inapropiado…"
        maxLength={REPORT_REASON_MAX_LENGTH}
        multiline
        hint={`${reason.length}/${REPORT_REASON_MAX_LENGTH}`}
        error={error}
        disabled={createReport.isPending}
      />
      <ModalActions
        submitLabel="Reportar"
        onSubmit={submit}
        onCancel={onClose}
        loading={createReport.isPending}
        disabled={!trimmed}
      />
    </ModalForm>
  )
}

const useStyles = makeStyles(t => ({
  preview: {
    paddingLeft: t.space[3],
    borderLeftWidth: t.lines.hairline,
    borderLeftColor: t.colors.lineStrong,
  },
}))
