import React from 'react'
import { Image } from 'react-native'
import { mentionsToText, splitCustomEmojis, type MessageEmoji } from '@discordia/core'
import { makeStyles } from '../../theme'
import { remoteImage } from '../../utils/remoteImage'

interface MessageTextProps {
  content: string
  /** Copia de los emojis personalizados que trae el mensaje. */
  emojis?: MessageEmoji[]
  names: { user: (id: string) => string; role: (id: string) => string }
}

/**
 * El texto del mensaje con las menciones como `@nombre` y los emojis personalizados (`<:nombre:id>`) como imagen
 * dentro de la línea. Va adentro de un `<Text>`. Sin copia del emoji, queda `:nombre:`.
 */
export default function MessageText({ content, emojis, names }: MessageTextProps) {
  const styles = useStyles()
  return (
    <>
      {splitCustomEmojis(content, emojis).map((segment, index) => {
        if (segment.type === 'text') return mentionsToText(segment.text, names)
        if (!segment.emoji) return `:${segment.name}:`
        return (
          <Image
            key={index}
            source={remoteImage(segment.emoji.imageUrl)}
            style={styles.emoji}
            accessibilityLabel={`:${segment.name}:`}
            accessibilityIgnoresInvertColors
          />
        )
      })}
    </>
  )
}

const useStyles = makeStyles(() => ({
  emoji: { width: 22, height: 22 },
}))
