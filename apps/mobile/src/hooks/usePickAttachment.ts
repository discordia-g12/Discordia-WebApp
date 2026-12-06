import { useCallback } from 'react'
import * as ImagePicker from 'expo-image-picker'
import {
  ATTACHMENT_MAX_BYTES,
  attachmentContentError,
  detectFileType,
  validateAttachmentFile,
} from '@discordia/core'
import { readUriHead } from '../utils/fileHead'
import type { PendingAttachment } from '../components/chat/Composer'
import { useUI } from '../providers/AppProviders'

const EXTENSION_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
}

/**
 * Abre la galería y valida la imagen elegida: formato, tamaño y contenido real (sus primeros bytes), con las
 * mismas reglas que Chat-Engine. `maxBytes` es el límite del servidor del canal (attachmentLimitFor de core: 25 MB
 * con nivel 2 de mejoras); por defecto 10 MB, el de los DMs. Resuelve en null si se canceló o no sirve (ya avisó
 * con un toast).
 */
export function usePickAttachment(): (maxBytes?: number) => Promise<PendingAttachment | null> {
  const { showToast } = useUI()

  return useCallback(async (maxBytes: number = ATTACHMENT_MAX_BYTES) => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
      })

      if (result.canceled || !result.assets || !result.assets[0]) return null

      const asset = result.assets[0]
      // Sin nombre o sin tipo (según la plataforma), salen del contenido: un PNG no se manda como .jpg
      const head = await readUriHead(asset.uri, asset.file)
      const detected = head ? detectFileType(head) : null
      const type = asset.mimeType || detected || 'image/jpeg'
      const name = asset.fileName || `imagen-${Date.now()}.${EXTENSION_BY_TYPE[type] ?? 'jpg'}`
      const size = asset.fileSize

      const error =
        validateAttachmentFile({ name, type, size }, maxBytes) ?? (head ? attachmentContentError(head, name) : null)
      if (error) {
        showToast(error, 'error')
        return null
      }

      return { uri: asset.uri, name, type, size }
    } catch {
      showToast('No se pudo seleccionar la imagen', 'error')
      return null
    }
  }, [showToast])
}
