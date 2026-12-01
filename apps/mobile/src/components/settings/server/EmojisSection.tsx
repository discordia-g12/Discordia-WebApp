import React from 'react'
import { Image, View } from 'react-native'
import { EMOJI_NAME_MAX_LENGTH, type ServerEmoji, type ServerEmojisAdminState } from '@discordia/core'
import { makeStyles } from '../../../theme'
import { ActionLink, BlockButton, EmptyState, Skeleton, Text, UnderlineInput } from '../../../ui'
import { pickEmojiImage, toUploadFile } from '../../../utils/images'
import { remoteImage } from '../../../utils/remoteImage'
import { Feedback, SettingsCell } from '../SettingsScreen'

type ConfirmCopy = { title: string; message: string; confirmLabel: string; tone: 'default' | 'danger' }

/**
 * EMOJIS: los emojis personalizados del servidor. Se elige una imagen de la galería (PNG, WebP o GIF de hasta
 * 5 MB), se le pone nombre y se sube; se eliminan con confirmación. Hay un cupo según el nivel de mejoras.
 * Al eliminar, el emoji deja de poder usarse en mensajes nuevos y los que ya lo usan no cambian (Server-Roles).
 */
export function EmojisSection({
  emojis: e,
  onConfirm,
}: {
  emojis: ServerEmojisAdminState
  onConfirm: (copy: ConfirmCopy, action: () => Promise<void>) => void
}) {
  const styles = useStyles()
  const busy = e.uploadMutation.isPending || e.deleteMutation.isPending
  const counter = e.emojisQuery.isSuccess ? ` — ${e.emojis.length} / ${e.limit}` : ''

  const pick = async () => {
    const picked = await pickEmojiImage('emoji')
    if (!picked) return
    if ('error' in picked) {
      e.setError(picked.error)
      return
    }
    const { image } = picked
    e.chooseImage(
      {
        file: await toUploadFile(image),
        fileName: image.fileName,
        type: image.mimeType,
        // El selector ya revisó formato y tamaño (el tamaño no llega en PickedImage)
        size: 0,
        previewUri: image.uri,
      },
      // Los archivos de la galería tienen nombres como "22.png": el nombre lo escribe la persona
      { suggestName: false }
    )
  }

  const askDelete = (emoji: ServerEmoji) =>
    onConfirm(
      {
        title: '¿Eliminar emoji?',
        message: `:${emoji.name}: deja de poder usarse en mensajes y reacciones nuevos. Los que ya lo usan no cambian.`,
        confirmLabel: 'Eliminar',
        tone: 'danger',
      },
      async () => {
        await e.handleDelete(emoji)
      }
    )

  return (
    <SettingsCell title={`Emojis del servidor${counter}`}>
      <Text variant="meta" tone="muted">
        / {e.isFull ? 'No quedan lugares: eliminá un emoji o subí el nivel de mejoras del servidor.' : 'PNG, WebP o GIF de hasta 5 MB. Se guarda a 128×128 px; el GIF conserva su animación.'}
      </Text>

      {e.emojisQuery.isLoading ? (
        <Skeleton lines={3} label="Cargando emojis" />
      ) : e.isForbidden ? (
        <EmptyState title="no podés ver los emojis" hint="solo los miembros del servidor pueden verlos" />
      ) : e.emojisQuery.isError ? (
        <View style={styles.links}>
          <Feedback tone="error">No se pudieron cargar los emojis.</Feedback>
          <ActionLink onPress={() => e.emojisQuery.refetch()}>reintentar</ActionLink>
        </View>
      ) : (
        <>
          <View style={styles.links}>
            {e.candidate?.previewUri ? <Image source={remoteImage(e.candidate.previewUri)} style={styles.preview} accessibilityLabel="Vista previa del emoji" /> : null}
            <ActionLink onPress={() => void pick()} disabled={busy || e.isFull}>
              {e.candidate ? 'cambiar imagen' : 'elegir imagen'}
            </ActionLink>
            {e.candidate && (
              <ActionLink onPress={e.clearCandidate} disabled={busy}>
                cancelar
              </ActionLink>
            )}
          </View>

          {e.candidate && (
            <>
              <UnderlineInput
                label="nombre del emoji"
                value={e.name}
                onChangeText={e.setName}
                maxLength={EMOJI_NAME_MAX_LENGTH}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={() => void e.handleUpload()}
                editable={!e.uploadMutation.isPending}
              />
              <Text variant="meta" tone={e.nameError ? 'default' : 'muted'} bold={!!e.nameError}>
                / {e.nameError ?? 'Letras, números y guiones bajos; se usa así: :nombre:'}
              </Text>
              <View style={styles.addRow}>
                <BlockButton onPress={() => void e.handleUpload()} loading={e.uploadMutation.isPending} disabled={!e.canUpload || busy}>
                  Subir emoji
                </BlockButton>
              </View>
            </>
          )}
          {e.error && <Feedback tone="error">{e.error}</Feedback>}

          {e.emojis.length === 0 ? (
            <EmptyState title="sin emojis" hint="elegí una imagen para crear el primero" />
          ) : (
            <View style={styles.list} accessibilityLabel="Emojis del servidor">
              {e.emojis.map(emoji => (
                <View key={emoji.id} style={styles.row}>
                  <Image source={remoteImage(emoji.imageUrl)} style={styles.emoji} accessibilityLabel={`Emoji ${emoji.name}`} />
                  <View style={styles.name}>
                    <Text variant="meta" numberOfLines={1}>
                      :{emoji.name}:
                    </Text>
                    {emoji.animated && (
                      <Text variant="meta" tone="muted">
                        animado
                      </Text>
                    )}
                  </View>
                  <ActionLink onPress={() => askDelete(emoji)} disabled={busy}>
                    eliminar
                  </ActionLink>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </SettingsCell>
  )
}

const useStyles = makeStyles(t => ({
  addRow: { flexDirection: 'row' },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: t.space[5], rowGap: t.space[2] },
  list: { gap: t.space[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[1], borderBottomWidth: t.lines.hairline, borderColor: t.colors.line },
  name: { flex: 1 },
  emoji: { width: 40, height: 40, resizeMode: 'contain' },
  preview: { width: 64, height: 64, resizeMode: 'contain', borderWidth: t.lines.hairline, borderColor: t.colors.line },
}))
