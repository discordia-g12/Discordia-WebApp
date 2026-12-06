import React, { useMemo, useState } from 'react'
import { Image, Pressable, ScrollView, TextInput, View } from 'react-native'
import {
  customEmojiLabel,
  customEmojisToText,
  emojiQueryAt,
  encodeCustomEmojis,
  rememberCustomEmojis,
  useEmojiSuggestions,
  useUsableServerEmojis,
  type CustomReactionEmoji,
  type EmojiSuggestion,
} from '@discordia/core'
import { makeStyles, useTheme } from '../../theme'
import { Text, noWebOutline } from '../../ui'
import ReplyQuote from './ReplyQuote'
import ServerEmojiPickerModal from './ServerEmojiPickerModal'
import { remoteImage } from '../../utils/remoteImage'

const NO_CUSTOM_EMOJIS: CustomReactionEmoji[] = []

export interface PendingAttachment {
  uri: string
  name: string
  type: string
  size?: number
}

interface ComposerProps {
  channelName: string
  /** Por defecto, "Enviar mensaje a •canal". */
  placeholder?: string
  value: string
  onChangeText: (text: string) => void
  onSend: () => void
  /**
   * Si no se puede escribir (silenciado, sin permiso, fuera del servidor), el motivo: se muestra en lugar
   * de la barra. null o sin definir: se puede escribir.
   */
  blockedMessage?: string | null
  attachment?: PendingAttachment | null
  onAttach?: () => void
  onRemoveAttachment?: () => void
  isUploading?: boolean
  /** Servidor del canal: con él, un botón agrega sus emojis personalizados. Sin él (DM) no hay. */
  serverId?: string
  /** Respondiendo a un mensaje: la cita va arriba de la barra. */
  replyingTo?: { author: string; text: string; onPress?: () => void; onCancel: () => void } | null
}

/** Barra de escritura de una línea, entre líneas finas, con "+" a la izquierda y "ENVIAR /" a la derecha. */
export default function Composer({
  channelName,
  placeholder,
  value,
  onChangeText,
  onSend,
  blockedMessage = null,
  attachment = null,
  onAttach,
  onRemoveAttachment,
  isUploading = false,
  serverId,
  replyingTo = null,
}: ComposerProps) {
  const styles = useStyles()
  const { colors } = useTheme()
  const canSend = (!!value.trim() || !!attachment) && !isUploading
  const [pickerOpen, setPickerOpen] = useState(false)
  // Emojis elegidos del selector. En la barra se ven como :nombre:; quien usa el Composer recibe siempre el texto
  // con el token (`<:nombre:id>`), así envía y edita sin enterarse.
  const [picked, setPicked] = useState<CustomReactionEmoji[]>([])

  // Los emojis que puede usar (los del servidor o, con Premium, los de todos sus servidores): con ellos, un :nombre:
  // escrito a mano se pasa a token, y se sugieren al tipear `:`
  const { usable } = useUsableServerEmojis(blockedMessage === null ? (serverId ?? null) : null)
  const known = useMemo<CustomReactionEmoji[]>(
    () => [...picked, ...usable.map(e => ({ id: e.id, name: e.name, imageUrl: e.imageUrl, animated: e.animated }))],
    [picked, usable],
  )
  const shown = customEmojisToText(value)
  // El `:consulta` que se está escribiendo al final del texto (en el celu casi siempre se escribe al final). Los
  // Unicode se sugieren en todos lados; los personalizados, solo en un canal de servidor
  const emojiAt = emojiQueryAt(shown, shown.length)
  const suggestions = useEmojiSuggestions(serverId ? known : NO_CUSTOM_EMOJIS, emojiAt?.query ?? null)

  const handleChangeText = (text: string) => onChangeText(encodeCustomEmojis(text, known))
  const handlePickEmoji = (emoji: CustomReactionEmoji) => {
    rememberCustomEmojis([emoji])
    setPicked(prev => (prev.some(e => e.id === emoji.id) ? prev : [...prev, emoji]))
    const label = customEmojiLabel(emoji)
    onChangeText(encodeCustomEmojis(`${shown}${label} `, [...known, emoji]))
    setPickerOpen(false)
  }
  // Elegir una sugerencia reemplaza el `:consulta` por `:nombre: ` (personalizado) o por el carácter (Unicode)
  const handlePickSuggestion = (suggestion: EmojiSuggestion) => {
    if (!emojiAt) return
    const before = shown.slice(0, emojiAt.start)
    if (suggestion.kind === 'unicode') {
      onChangeText(encodeCustomEmojis(`${before}${suggestion.emoji.unicode} `, known))
      return
    }
    const emoji = suggestion.emoji
    rememberCustomEmojis([emoji])
    setPicked(prev => (prev.some(e => e.id === emoji.id) ? prev : [...prev, emoji]))
    onChangeText(encodeCustomEmojis(`${before}${customEmojiLabel(emoji)} `, [...known, emoji]))
  }

  // En lugar de la barra, solo el aviso. Vuelve cuando el chat avisa que puede escribir (vence o se levanta el mute)
  if (blockedMessage !== null) {
    return (
      <View style={styles.composer}>
        <Text variant="meta" bold style={styles.blocked} accessibilityLiveRegion="polite">
          {blockedMessage}
        </Text>
      </View>
    )
  }

  return (
    <View>
      {replyingTo && (
        <View style={styles.replyBar}>
          <ReplyQuote
            author={`respondiendo a ${replyingTo.author}`}
            text={replyingTo.text}
            onPress={replyingTo.onPress}
            onCancel={replyingTo.onCancel}
          />
        </View>
      )}
      {suggestions.length > 0 && (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          style={styles.suggestions}
          contentContainerStyle={styles.suggestionsContent}
          accessibilityLabel="Emojis que coinciden"
        >
          {suggestions.map(suggestion => (
            <Pressable
              key={suggestion.key}
              style={styles.suggestion}
              onPress={() => handlePickSuggestion(suggestion)}
              accessibilityRole="button"
              accessibilityLabel={suggestion.kind === 'custom' ? `:${suggestion.emoji.name}:` : suggestion.emoji.label}
            >
              {suggestion.kind === 'custom' ? (
                <>
                  <Image
                    source={remoteImage(suggestion.emoji.imageUrl)}
                    style={styles.suggestionImage}
                    accessibilityIgnoresInvertColors
                  />
                  <Text variant="meta" bold>
                    :{suggestion.emoji.name}:
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.suggestionUnicode}>{suggestion.emoji.unicode}</Text>
                  <Text variant="meta" bold>
                    {suggestion.emoji.label}
                  </Text>
                </>
              )}
            </Pressable>
          ))}
        </ScrollView>
      )}
      {attachment && (
        <View style={styles.attachmentBar}>
          <Text variant="meta" bold numberOfLines={1} style={styles.attachmentName}>
            adjunto: {attachment.name} {attachment.size ? `(${(attachment.size / 1024).toFixed(1)} KB)` : ''}
          </Text>
          <Pressable
            onPress={onRemoveAttachment}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quitar archivo adjunto"
          >
            <Text variant="meta" bold tone="muted">
              [QUITAR]
            </Text>
          </Pressable>
        </View>
      )}
      <View style={styles.composer}>
        {onAttach && (
          <Pressable
            style={styles.attach}
            onPress={onAttach}
            disabled={isUploading}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Adjuntar archivo o imagen"
          >
            <Text variant="bodySmall" bold tone={isUploading ? 'muted' : 'default'}>
              +
            </Text>
          </Pressable>
        )}
        <TextInput
          style={styles.input}
          placeholder={placeholder ?? `Enviar mensaje a •${channelName}`}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.text}
          value={shown}
          onChangeText={handleChangeText}
          maxLength={2500}
          multiline
          accessibilityLabel={`Mensaje para ${channelName}`}
        />
        {serverId && (
          <Pressable
            style={styles.emojiButton}
            onPress={() => setPickerOpen(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Emojis del servidor"
          >
            <Text variant="bodySmall" bold>
              :)
            </Text>
          </Pressable>
        )}
        <Pressable
          style={styles.send}
          onPress={onSend}
          disabled={!canSend}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Enviar"
          accessibilityState={{ disabled: !canSend }}
        >
          <Text variant="bodySmall" bold tone={canSend ? 'default' : 'muted'}>
            {isUploading ? 'SUBIENDO/' : 'ENVIAR /'}
          </Text>
        </Pressable>
      </View>
      {serverId && (
        <ServerEmojiPickerModal
          visible={pickerOpen}
          serverId={serverId}
          onPick={handlePickEmoji}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  replyBar: {
    paddingHorizontal: t.space[4],
    paddingTop: t.space[2],
    backgroundColor: t.colors.background,
    borderTopWidth: t.lines.hairline,
    borderTopColor: t.colors.lineStrong,
  },
  attachmentBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: t.space[2],
    paddingHorizontal: t.space[4],
    backgroundColor: t.colors.background,
    borderTopWidth: t.lines.hairline,
    borderTopColor: t.colors.lineStrong,
  },
  suggestions: {
    backgroundColor: t.colors.background,
    borderTopWidth: t.lines.hairline,
    borderTopColor: t.colors.lineStrong,
    maxHeight: 48,
  },
  suggestionsContent: { alignItems: 'center', paddingHorizontal: t.space[2] },
  suggestion: { flexDirection: 'row', alignItems: 'center', paddingVertical: t.space[2], paddingHorizontal: t.space[2] },
  suggestionImage: { width: 22, height: 22, marginRight: t.space[1] },
  // Del tamaño de la imagen de uno personalizado
  suggestionUnicode: { fontSize: 18, lineHeight: 22, marginRight: t.space[1] },
  attachmentName: {
    flex: 1,
    marginRight: t.space[2],
  },
  attach: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingHorizontal: t.space[3],
    borderRightWidth: t.lines.hairline,
    borderRightColor: t.colors.line,
  },
  // Va adentro de la barra (que ya tiene la línea de arriba), en lugar del input
  blocked: {
    flex: 1,
    paddingVertical: t.space[3],
    paddingHorizontal: t.space[4],
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: t.space[7],
    borderTopWidth: t.lines.hairline,
    borderTopColor: t.colors.lineStrong,
  },
  input: {
    ...t.text.bodySmall,
    flex: 1,
    color: t.colors.text,
    maxHeight: 100,
    paddingVertical: t.space[3],
    paddingHorizontal: t.space[4],
    ...noWebOutline,
  },
  emojiButton: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingHorizontal: t.space[3],
    borderLeftWidth: t.lines.hairline,
    borderLeftColor: t.colors.line,
  },
  send: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingHorizontal: t.space[4],
    borderLeftWidth: t.lines.hairline,
    borderLeftColor: t.colors.line,
  },
}))
