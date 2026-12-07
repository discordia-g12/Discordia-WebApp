import React from 'react'
import { Image, Pressable, View } from 'react-native'
import { isEmojiLocked, useUsableServerEmojis, type CustomReactionEmoji, type ServerEmojiGroup } from '@discordia/core'
import { makeStyles } from '../../theme'
import { Modal, ModalForm, Text } from '../../ui'
import { remoteImage } from '../../utils/remoteImage'

interface ServerEmojiPickerModalProps {
  visible: boolean
  serverId: string
  onPick: (emoji: CustomReactionEmoji) => void
  onClose: () => void
}

/**
 * Emojis personalizados para agregar al mensaje (los comunes salen del teclado del teléfono). Sin Premium, los del
 * servidor con los animados bloqueados; con Premium, también los de los otros servidores del usuario.
 */
export default function ServerEmojiPickerModal({ visible, serverId, onPick, onClose }: ServerEmojiPickerModalProps) {
  const { premium, groups } = useUsableServerEmojis(visible ? serverId : null)

  return (
    <Modal visible={visible} title="Emojis" onClose={onClose}>
      <ModalForm>
        <ServerEmojiGroups groups={groups} premium={premium} onPick={onPick} />
      </ModalForm>
    </Modal>
  )
}

/** Los grupos de emojis por servidor, con el nombre del servidor si hay más de uno. También lo usa el selector de reacciones. */
export function ServerEmojiGroups({
  groups,
  premium,
  onPick,
}: {
  groups: ServerEmojiGroup[]
  premium: boolean
  onPick: (emoji: CustomReactionEmoji) => void
}) {
  const styles = useStyles()
  // El primero es el servidor del canal; los demás (solo con Premium) se titulan con su nombre
  return (
    <>
      {!groups[0]?.emojis.length && (
        <Text variant="meta" tone="muted">
          Este servidor todavía no tiene emojis personalizados.
        </Text>
      )}
      {groups.filter(group => group.emojis.length > 0).map(group => (
        <View key={group.serverId} style={styles.group}>
          {groups.length > 1 && group.serverName ? (
            <Text variant="meta" tone="muted">
              {group.serverName}
            </Text>
          ) : null}
          <View style={styles.grid}>
            {group.emojis.map(emoji => {
              const locked = isEmojiLocked(emoji, premium)
              return (
                <Pressable
                  key={emoji.id}
                  style={[styles.cell, locked && styles.locked]}
                  onPress={() => onPick({ id: emoji.id, name: emoji.name, imageUrl: emoji.imageUrl, animated: emoji.animated })}
                  disabled={locked}
                  accessibilityRole="button"
                  accessibilityLabel={locked ? `:${emoji.name}: (animado, con Premium)` : `:${emoji.name}:`}
                  accessibilityState={{ disabled: locked }}
                >
                  <Image source={remoteImage(emoji.imageUrl)} style={styles.image} accessibilityIgnoresInvertColors />
                </Pressable>
              )
            })}
          </View>
        </View>
      ))}
      {!premium && (
        <Text variant="meta" tone="muted">
          / Con Premium, también los animados y los de tus otros servidores.
        </Text>
      )}
    </>
  )
}

const useStyles = makeStyles(t => ({
  group: { gap: t.space[1] },
  locked: { opacity: 0.35 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '20%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  image: { width: 36, height: 36 },
}))
