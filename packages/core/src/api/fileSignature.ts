/**
 * Formato real de un archivo según sus primeros bytes (la "firma"), antes de subirlo. El tipo que da el navegador
 * o la galería sale de la extensión: un .exe renombrado a foto.png llega como image/png. Esto lo detecta antes de
 * mandarlo; los servicios vuelven a revisar el contenido (Auth y Server-Roles con Pillow, Chat con la misma firma
 * que acá: Chat-Engine-Service/src/helpers/fileSignature.ts).
 */

export type DetectedFileType =
  | 'image/jpeg'
  | 'image/png'
  | 'image/gif'
  | 'image/webp'
  | 'application/pdf'
  | 'application/zip'
  | 'text/plain';

/** Cuántos bytes del principio se leen: alcanzan para la firma y para ver si un texto es texto. */
export const FILE_HEAD_BYTES = 8 * 1024;

function startsWith(data: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (data.length < offset + signature.length) return false;
  return signature.every((byte, i) => data[offset + i] === byte);
}

const ascii = (text: string): number[] => Array.from(text, (ch) => ch.charCodeAt(0));

/** Texto plano: sin bytes de control salvo tabulación, saltos de línea, form feed y escape. */
function looksLikeText(data: Uint8Array): boolean {
  for (const byte of data) {
    const allowedControl = byte === 0x09 || byte === 0x0a || byte === 0x0c || byte === 0x0d || byte === 0x1b;
    if ((byte < 0x20 && !allowedControl) || byte === 0x7f) return false;
  }
  return true;
}

/** El tipo real a partir de los primeros bytes, o null si no es ninguno de los que acepta Discordia. */
export function detectFileType(head: Uint8Array): DetectedFileType | null {
  if (head.length === 0) return null;
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(head, ascii('GIF87a')) || startsWith(head, ascii('GIF89a'))) return 'image/gif';
  if (startsWith(head, ascii('RIFF')) && startsWith(head, ascii('WEBP'), 8)) return 'image/webp';
  if (startsWith(head, ascii('%PDF-'))) return 'application/pdf';
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04]) || startsWith(head, [0x50, 0x4b, 0x05, 0x06])) return 'application/zip';
  if (looksLikeText(head)) return 'text/plain';
  return null;
}

/** Los primeros bytes de un archivo de la web (File o Blob). */
export async function readFileHead(file: Blob, length = FILE_HEAD_BYTES): Promise<Uint8Array> {
  const slice = file.slice(0, length);
  if (typeof slice.arrayBuffer === 'function') return new Uint8Array(await slice.arrayBuffer());
  // Entornos sin Blob.arrayBuffer (jsdom de los tests, navegadores viejos)
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(slice);
  });
}

const STATIC_IMAGE_TYPES: ReadonlySet<DetectedFileType> = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ANIMATED_IMAGE_TYPES: ReadonlySet<DetectedFileType> = new Set([...STATIC_IMAGE_TYPES, 'image/gif']);
const EMOJI_TYPES: ReadonlySet<DetectedFileType> = new Set(['image/png', 'image/webp', 'image/gif']);

/**
 * Avatar, ícono o banner: el contenido tiene que ser JPEG, PNG o WebP (y GIF si el ícono puede ser animado).
 * Mensaje para mostrar, o null si está bien. Va después de imageFileError (tipo declarado y tamaño).
 */
export function imageContentError(head: Uint8Array, options: { allowAnimated?: boolean } = {}): string | null {
  const detected = detectFileType(head);
  const allowed = options.allowAnimated ? ANIMATED_IMAGE_TYPES : STATIC_IMAGE_TYPES;
  if (detected && allowed.has(detected)) return null;
  return options.allowAnimated
    ? 'El archivo no es una imagen JPEG, PNG, WebP o GIF.'
    : 'El archivo no es una imagen JPEG, PNG o WebP.';
}

/** Emoji: el contenido tiene que ser PNG, WebP o GIF. Va después de emojiFileError. */
export function emojiContentError(head: Uint8Array): string | null {
  const detected = detectFileType(head);
  return detected && EMOJI_TYPES.has(detected) ? null : 'El archivo no es una imagen PNG, WebP o GIF.';
}

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
const DOCUMENT_EXTENSION: Partial<Record<DetectedFileType, string>> = {
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'text/plain': '.txt',
};

export const ATTACHMENT_CONTENT_ERROR =
  'El contenido del archivo no corresponde a su formato. Usá imágenes (JPG, PNG, WebP, GIF) o documentos (PDF, TXT, ZIP).';

/**
 * Adjunto del chat: el contenido tiene que ser uno de los formatos permitidos y corresponder a la extensión del
 * nombre, con las mismas reglas que Chat-Engine. Entre imágenes no se exige que coincidan (un PNG guardado como
 * .jpg es común); un ZIP llamado .pdf o un ejecutable llamado .png, sí se rechazan. Va después de
 * validateAttachmentFile.
 */
export function attachmentContentError(head: Uint8Array, fileName: string): string | null {
  const detected = detectFileType(head);
  if (!detected) return ATTACHMENT_CONTENT_ERROR;
  const dot = fileName.lastIndexOf('.');
  const ext = dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
  const matches = detected.startsWith('image/') ? IMAGE_EXTENSIONS.includes(ext) : DOCUMENT_EXTENSION[detected] === ext;
  return matches ? null : ATTACHMENT_CONTENT_ERROR;
}

/**
 * Web: lee el principio del archivo y revisa que sea una imagen permitida (imageContentError). Si no se puede
 * leer, deja pasar: el backend vuelve a revisar el contenido.
 */
export async function imageBlobContentError(file: Blob, options: { allowAnimated?: boolean } = {}): Promise<string | null> {
  try {
    return imageContentError(await readFileHead(file), options);
  } catch {
    return null;
  }
}

/** Web: lo mismo para un adjunto del chat (attachmentContentError). */
export async function attachmentBlobContentError(file: Blob, fileName: string): Promise<string | null> {
  try {
    return attachmentContentError(await readFileHead(file), fileName);
  } catch {
    return null;
  }
}
