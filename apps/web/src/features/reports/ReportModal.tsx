import { useId, useState } from 'react';
import { REPORT_REASON_MAX_LENGTH, reportErrorMessage, useCreateReport } from '@discordia/core';
import { ActionLink, BlockButton, Modal, ModalActions, ModalForm } from '../../ui';
import { showToast, type ReportTarget } from '../../app/uiStore';
import styles from './ReportModal.module.css';

interface ReportModalProps {
  target: ReportTarget;
  onClose: () => void;
}

const PREVIEW_MAX = 160;

/**
 * Reportar un mensaje o a un miembro del servidor (historia #62): un motivo de hasta 500 caracteres. Al enviarlo,
 * los moderadores del servidor reciben un aviso (CA 1); si ya había uno pendiente de la misma persona sobre lo
 * mismo, el backend responde 409 y se avisa acá (CA 2).
 */
export function ReportModal({ target, onClose }: ReportModalProps) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const createReport = useCreateReport(target.serverId);
  const reasonId = useId();
  const metaId = `${reasonId}-meta`;
  const trimmed = reason.trim();
  const isMessage = target.targetType === 'message';

  const submit = () => {
    if (!trimmed || createReport.isPending) return;
    setError(null);
    const input =
      target.targetType === 'message'
        ? { targetType: 'message' as const, messageId: target.messageId, reason: trimmed }
        : { targetType: 'user' as const, userId: target.userId, reason: trimmed };
    createReport.mutate(input, {
      onSuccess: () => {
        showToast('Reporte enviado. Los moderadores del servidor lo van a revisar.', 'success');
        onClose();
      },
      onError: (err) => setError(reportErrorMessage(err, target.targetType)),
    });
  };

  const preview =
    target.targetType === 'message' && target.preview
      ? target.preview.length > PREVIEW_MAX
        ? `${target.preview.slice(0, PREVIEW_MAX)}…`
        : target.preview
      : null;

  return (
    <Modal
      title={isMessage ? 'Reportar mensaje' : 'Reportar usuario'}
      description={`Vas a reportar ${target.label}. Solo lo ven los moderadores del servidor.`}
      onClose={onClose}
    >
      <ModalForm onSubmit={submit}>
        {preview && <p className={styles.preview}>{preview}</p>}
        <div className={styles.field}>
          <label htmlFor={reasonId} className={styles.label}>
            Motivo
          </label>
          <textarea
            id={reasonId}
            className={styles.textarea}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={REPORT_REASON_MAX_LENGTH}
            placeholder="Contá qué pasó: spam, acoso, contenido inapropiado…"
            aria-describedby={metaId}
            required
            autoFocus
          />
          <p id={metaId} className={styles.meta}>
            <span>/ Obligatorio.</span>
            <span>
              {reason.length}/{REPORT_REASON_MAX_LENGTH}
            </span>
          </p>
        </div>
        {error && (
          <p role="alert" className={styles.error}>
            / {error}
          </p>
        )}
        <ModalActions>
          <ActionLink onPress={onClose}>cancelar</ActionLink>
          <BlockButton type="submit" disabled={!trimmed} loading={createReport.isPending}>
            Reportar
          </BlockButton>
        </ModalActions>
      </ModalForm>
    </Modal>
  );
}
