import React, { useState } from 'react'
import { View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import {
  normalizeVanityCode,
  useVanityInviteMutation,
  vanityCodeError,
  vanityInviteErrorMessage,
  VANITY_INVITE_LEVEL,
} from '@discordia/core'
import { useUI } from '../../../providers/AppProviders'
import { makeStyles } from '../../../theme'
import { ActionLink, BlockButton, Text, UnderlineInput } from '../../../ui'
import type { Server } from '../../../types'
import { Feedback, SettingsCell } from '../SettingsScreen'

/**
 * Invitación personalizada (beneficio del nivel 3 de mejoras), como en la web: el servidor elige su código, que no
 * vence ni tiene límite de usos, y se entra con él desde "Unirse a un servidor". Solo la cambia quien tiene
 * Gestionar servidor; el resto ve el código. Si el servidor baja del nivel 3, Server-Roles la libera sola.
 */
export function VanityInviteCell({ server, canManage, index }: { server: Server; canManage: boolean; index: number }) {
  const styles = useStyles()
  const { showToast } = useUI()
  const mutation = useVanityInviteMutation(server.id)
  // El código que devolvió la última operación: el servidor de las props llega cuando se recarga la lista
  const [saved, setSaved] = useState<string | undefined>(server.vanityInviteCode)
  const [draft, setDraft] = useState(server.vanityInviteCode ?? '')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: 'default' | 'error'; text: string } | null>(null)

  if (server.boostLevel < VANITY_INVITE_LEVEL) {
    return (
      <SettingsCell title="Invitación personalizada" index={index}>
        <Text variant="meta" tone="muted">
          {`/ Con el nivel ${VANITY_INVITE_LEVEL} de mejoras el servidor puede tener su propio código de invitación (por ejemplo, mi-servidor), sin vencimiento.`}
        </Text>
      </SettingsCell>
    )
  }

  const onSave = () => {
    const next = normalizeVanityCode(draft)
    const error = vanityCodeError(next)
    setFieldError(error)
    setMessage(null)
    if (error) return
    mutation.mutate(next, {
      onSuccess: updated => {
        setSaved(updated.vanityInviteCode)
        setDraft(updated.vanityInviteCode ?? '')
        setMessage({ tone: 'default', text: 'Invitación guardada.' })
      },
      onError: err => setMessage({ tone: 'error', text: vanityInviteErrorMessage(err) }),
    })
  }

  const onRemove = () => {
    setMessage(null)
    mutation.mutate(null, {
      onSuccess: () => {
        setSaved(undefined)
        setDraft('')
        setMessage({ tone: 'default', text: 'Quitaste la invitación personalizada.' })
      },
      onError: err => setMessage({ tone: 'error', text: vanityInviteErrorMessage(err) }),
    })
  }

  const copy = async () => {
    if (!saved) return
    await Clipboard.setStringAsync(saved)
    showToast('Código copiado', 'success')
  }

  return (
    <SettingsCell title="Invitación personalizada" index={index}>
      {saved ? (
        <View style={styles.row}>
          <Text variant="heading" selectable accessibilityLabel={`Código de invitación ${saved}`}>
            {saved}
          </Text>
          <ActionLink onPress={() => void copy()}>copiar</ActionLink>
        </View>
      ) : (
        <Text variant="meta" tone="muted">
          / Todavía no elegiste un código propio.
        </Text>
      )}
      {canManage && (
        <>
          <UnderlineInput
            label="código"
            value={draft}
            maxLength={16}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="mi-servidor"
            hint="De 3 a 16 caracteres: letras minúsculas, números y guiones. No vence ni tiene límite de usos."
            error={fieldError ?? undefined}
            onChangeText={text => {
              setDraft(text)
              setFieldError(null)
            }}
          />
          <View style={styles.row}>
            <BlockButton
              onPress={onSave}
              loading={mutation.isPending}
              disabled={draft.trim() === '' || normalizeVanityCode(draft) === (saved ?? '')}
            >
              Guardar
            </BlockButton>
            {saved && (
              <ActionLink onPress={onRemove} disabled={mutation.isPending}>
                quitar
              </ActionLink>
            )}
          </View>
        </>
      )}
      {message && <Feedback tone={message.tone}>{message.text}</Feedback>}
    </SettingsCell>
  )
}

const useStyles = makeStyles(t => ({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: t.space[4] },
}))
