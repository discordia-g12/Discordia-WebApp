import React from 'react'
import { Image, Pressable, View } from 'react-native'
import { useServerEmojisQuery, type CustomReactionEmoji } from '@discordia/core'
import { makeStyles } from '../../theme'
import { Modal, ModalForm, Text } from '../../ui'
import { remoteImage } from '../../utils/remoteImage'

interface ServerEmojiPickerModalProps {
  visible: boolean
  serverId: string
  onPick: (emoji: CustomReactionEmoji) => void
  onClose: () => void
}

/** Emojis personalizados del servidor para agregar al mensaje (los comunes salen del teclado del teléfono). */
export default function ServerEmojiPickerModal({ visible, serverId, onPick, onClose }: ServerEmojiPickerModalProps) {
  const styles = useStyles()
  const emojis = useServerEmojisQuery(visible ? serverId : null).data?.emojis ?? []

  return (
    <Modal visible={visible} title="Emojis del servidor" onClose={onClose}>
      <ModalForm>
        {emojis.length === 0 ? (
          <Text variant="meta" tone="muted">
            Este servidor todavía no tiene emojis personalizados.
          </Text>
        ) : (
          <View style={styles.grid}>
            {emojis.map(emoji => (
              <Pressable
                key={emoji.id}
                style={styles.cell}
                onPress={() =>
                  onPick({ id: emoji.id, name: emoji.name, imageUrl: emoji.imageUrl, animated: emoji.animated })
                }
                accessibilityRole="button"
                accessibilityLabel={`:${emoji.name}:`}
              >
                <Image source={remoteImage(emoji.imageUrl)} style={styles.image} accessibilityIgnoresInvertColors />
              </Pressable>
            ))}
          </View>
        )}
      </ModalForm>
    </Modal>
  )
}

const useStyles = makeStyles(() => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '20%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  image: { width: 36, height: 36 },
}))
