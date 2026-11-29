import { useState } from 'react';
import {
  normalizeVanityCode,
  useVanityInviteMutation,
  vanityCodeError,
  vanityInviteErrorMessage,
  VANITY_INVITE_LEVEL,
} from '@discordia/core';
import { ActionLink, BlockButton, UnderlineInput } from '../../../ui';
import { Feedback, SettingsCell } from '../SettingsScreen';
import styles from './ServerSettingsScreen.module.css';

export interface VanityInviteCellProps {
  serverId: string;
  /** Nivel de mejoras del servidor (el que aplica Server-Roles, que es quien valida). */
  level: number;
  /** El código guardado, si hay. */
  code?: string;
  /** Gestionar servidor (o dueño): solo así se puede cambiar; el resto solo ve el enlace. */
  canManage: boolean;
}

type Message = { tone: 'default' | 'error'; text: string };

/** Enlace completo de un código: el mismo /invite/<código> que las invitaciones comunes. */
export function vanityInviteUrl(code: string): string {
  return `${window.location.origin}/invite/${code}`;
}

/**
 * Invitación personalizada (beneficio del nivel 3 de mejoras): el servidor elige su código, que no vence ni tiene
 * límite de usos. Si el servidor baja del nivel 3, Server-Roles la libera sola.
 */
export function VanityInviteCell({ serverId, level, code, canManage }: VanityInviteCellProps) {
  const mutation = useVanityInviteMutation(serverId);
  // El código que devolvió la última operación: el servidor de las props llega recién cuando se recarga la lista
  const [saved, setSaved] = useState<string | undefined>(code);
  const [draft, setDraft] = useState(code ?? '');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  if (level < VANITY_INVITE_LEVEL) {
    return (
      <SettingsCell title="Invitación personalizada" wide>
        <p className={styles.meta}>
          / Con el nivel {VANITY_INVITE_LEVEL} de mejoras el servidor puede tener su propio enlace de invitación (por
          ejemplo, {vanityInviteUrl('mi-servidor')}).
        </p>
      </SettingsCell>
    );
  }

  const onSave = () => {
    const next = normalizeVanityCode(draft);
    const error = vanityCodeError(next);
    setFieldError(error);
    setMessage(null);
    if (error) return;
    mutation.mutate(next, {
      onSuccess: (server) => {
        setSaved(server.vanityInviteCode);
        setDraft(server.vanityInviteCode ?? '');
        setMessage({ tone: 'default', text: 'Invitación guardada.' });
      },
      onError: (err) => setMessage({ tone: 'error', text: vanityInviteErrorMessage(err) }),
    });
  };

  const onRemove = () => {
    setMessage(null);
    mutation.mutate(null, {
      onSuccess: () => {
        setSaved(undefined);
        setDraft('');
        setMessage({ tone: 'default', text: 'Quitaste la invitación personalizada.' });
      },
      onError: (err) => setMessage({ tone: 'error', text: vanityInviteErrorMessage(err) }),
    });
  };

  const copy = async () => {
    if (!saved) return;
    try {
      await navigator.clipboard.writeText(vanityInviteUrl(saved));
      setMessage({ tone: 'default', text: 'Enlace copiado.' });
    } catch {
      setMessage({ tone: 'error', text: `No se pudo copiar: ${vanityInviteUrl(saved)}` });
    }
  };

  return (
    <SettingsCell title="Invitación personalizada" wide>
      {saved ? (
        <p className={styles.meta}>
          / {vanityInviteUrl(saved)} <ActionLink onPress={() => void copy()}>copiar</ActionLink>
        </p>
      ) : (
        <p className={styles.meta}>/ Todavía no elegiste un enlace propio.</p>
      )}
      {canManage && (
        <>
          <UnderlineInput
            label="código"
            value={draft}
            maxLength={16}
            autoCapitalize="none"
            spellCheck={false}
            placeholder="mi-servidor"
            hint="De 3 a 16 caracteres: letras minúsculas, números y guiones. No vence ni tiene límite de usos."
            error={fieldError ?? undefined}
            onChange={(e) => {
              setDraft(e.target.value);
              setFieldError(null);
            }}
          />
          <span className={styles.links}>
            <BlockButton
              onPress={onSave}
              loading={mutation.isPending}
              disabled={normalizeVanityCode(draft) === (saved ?? '') || draft.trim() === ''}
            >
              Guardar
            </BlockButton>
            {saved && (
              <ActionLink onPress={onRemove} disabled={mutation.isPending}>
                quitar
              </ActionLink>
            )}
          </span>
        </>
      )}
      {message && <Feedback tone={message.tone}>/ {message.text}</Feedback>}
    </SettingsCell>
  );
}
