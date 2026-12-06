import { Platform } from 'react-native'
import { File, FileMode } from 'expo-file-system'
import { FILE_HEAD_BYTES, readFileHead } from '@discordia/core'

/**
 * Los primeros bytes de un archivo elegido de la galería, para revisar su formato real (detectFileType de core)
 * antes de subirlo: el tipo que da la galería sale de la extensión. En iOS y Android se lee del uri con un
 * FileHandle de expo-file-system (solo esos bytes, no el archivo entero); en la web, del File del selector.
 *
 * null si no se pudo leer: ahí se deja pasar y el backend vuelve a revisar el contenido.
 */
export async function readUriHead(uri: string, webFile?: Blob | null): Promise<Uint8Array | null> {
  try {
    if (Platform.OS === 'web') return webFile ? await readFileHead(webFile) : null
    const handle = new File(uri).open(FileMode.ReadOnly)
    try {
      return await handle.readBytes(FILE_HEAD_BYTES)
    } finally {
      handle.close()
    }
  } catch {
    return null
  }
}
