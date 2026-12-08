import React, { useState } from 'react'
import { Image, Modal, Pressable, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from 'lucide-react-native'
import { makeStyles } from '../../theme'
import { remoteImage } from '../../utils/remoteImage'

const MAX_WIDTH = 260
const MAX_HEIGHT = 360

/**
 * Imagen adjunta de un mensaje: entera y con su proporción (nunca recortada). Al tocarla se ve a pantalla
 * completa dentro de la app.
 */
export default function AttachmentImage({ url, name }: { url: string; name: string }) {
  const styles = useStyles()
  const insets = useSafeAreaInsets()
  // 4:3 hasta que carga y se conoce el tamaño real; al cambiar el alto, la lista se reacomoda sola
  const [ratio, setRatio] = useState(4 / 3)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        // El tope de alto se aplica achicando el ancho, así la proporción se mantiene
        style={[styles.thumb, { maxWidth: Math.min(MAX_WIDTH, MAX_HEIGHT * ratio), aspectRatio: ratio }]}
        accessibilityRole="button"
        accessibilityLabel={`Ver imagen ${name}`}
      >
        <Image
          source={remoteImage(url)}
          style={styles.fill}
          resizeMode="contain"
          onLoad={({ nativeEvent: { source } }) => {
            if (source?.width && source?.height) setRatio(source.width / source.height)
          }}
          accessibilityLabel={name}
        />
      </Pressable>
      {open && (
        <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
          <Pressable style={styles.viewer} onPress={close} accessibilityRole="button" accessibilityLabel="Cerrar imagen">
            <Image source={remoteImage(url)} style={styles.fill} resizeMode="contain" />
            <X color="#fff" size={26} strokeWidth={1.5} style={[styles.close, { top: insets.top + 12 }]} />
          </Pressable>
        </Modal>
      )}
    </>
  )
}

const useStyles = makeStyles(t => ({
  thumb: { width: '100%', marginTop: t.space[2], borderWidth: t.lines.hairline, borderColor: t.colors.line },
  fill: { width: '100%', height: '100%' },
  viewer: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  close: { position: 'absolute', right: t.space[5] },
}))
