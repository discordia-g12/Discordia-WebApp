import { api, getClientConfig } from './client';
import { appendFile, UploadableFile } from './images';
import type { MessageAttachment } from '../types';

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
/** Servidores con nivel 2 de mejoras o más: adjuntos de hasta 25 MB (igual que Chat-Engine). */
export const BOOSTED_ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024;
export const BOOSTED_ATTACHMENT_LEVEL = 2;
/** Autor con Premium: adjuntos propios de hasta 50 MB, en cualquier canal o DM (igual que Chat-Engine). */
export const PREMIUM_ATTACHMENT_MAX_BYTES = 50 * 1024 * 1024;

/**
 * Límite de un adjunto: el mayor entre el del servidor (nivel de mejoras; los DMs no tienen servidor) y el del
 * autor (Premium). Chat-Engine aplica el mismo y responde 413 si no coincide.
 */
export function attachmentLimitFor(boostLevel = 0, premium = false): number {
  if (premium) return PREMIUM_ATTACHMENT_MAX_BYTES;
  return boostLevel >= BOOSTED_ATTACHMENT_LEVEL ? BOOSTED_ATTACHMENT_MAX_BYTES : ATTACHMENT_MAX_BYTES;
}

export const ATTACHMENT_ALLOWED_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.pdf',
  '.txt',
  '.zip',
];

export const ATTACHMENT_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
];

export const ATTACHMENT_ACCEPT =
  'image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,.zip';

/**
 * Convierte URLs relativas de adjuntos (ej. /api/v1/chat/uploads/...) a URLs absolutas
 * usando baseUrl del cliente configurado, asegurando que tanto web como mobile puedan resolverlas.
 */
export function resolveAttachmentUrl(url?: string): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  const baseUrl = getClientConfig().baseUrl.replace(/\/$/, '');
  const path = url.startsWith('/') ? url : `/${url}`;
  return `${baseUrl}${path}`;
}

/**
 * Da formato legible al tamaño en bytes de un archivo (B, KB, MB).
 */
export function formatAttachmentSize(bytes?: number | string): string {
  if (bytes === undefined || bytes === null) return '';
  const num = typeof bytes === 'number' ? bytes : Number(bytes);
  if (Number.isNaN(num)) return typeof bytes === 'string' ? bytes : '';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Valida formato y tamaño del archivo antes de subirlo, con las mismas reglas que Chat-Engine: la extensión
 * tiene que ser una de las permitidas y, si el archivo trae tipo, también el tipo. `maxBytes` es el límite del
 * servidor del canal y del autor (attachmentLimitFor); por defecto, 10 MB. El contenido real se revisa aparte
 * (attachmentContentError), porque leerlo es asincrónico.
 * Devuelve el mensaje de error o null si es válido.
 */
export function validateAttachmentFile(
  file: {
    name?: string;
    type?: string;
    size?: number;
  },
  maxBytes: number = ATTACHMENT_MAX_BYTES
): string | null {
  if (file.size !== undefined && file.size > maxBytes) {
    return `El archivo supera el tamaño máximo permitido de ${Math.round(maxBytes / (1024 * 1024))} MB.`;
  }

  const name = file.name || '';
  const ext = name.includes('.') ? name.substring(name.lastIndexOf('.')).toLowerCase() : '';
  const isExtAllowed = ATTACHMENT_ALLOWED_EXTENSIONS.includes(ext);
  // Sin tipo (algunos sistemas no lo dan para .zip) decide la extensión; el contenido se revisa después
  const isMimeAllowed = !file.type || ATTACHMENT_ALLOWED_MIME_TYPES.includes(file.type.toLowerCase());

  if (!isExtAllowed || !isMimeAllowed) {
    return 'Formato de archivo no permitido. Usá imágenes (JPG, PNG, WebP, GIF) o documentos (PDF, TXT, ZIP).';
  }

  return null;
}

/**
 * Sube un archivo adjunto a un canal.
 */
export async function uploadAttachment(
  channelId: string,
  file: UploadableFile,
  fallbackName = 'archivo'
): Promise<MessageAttachment> {
  const form = new FormData();
  appendFile(form, 'file', file, fallbackName);

  const response = await api.post<MessageAttachment>(
    `/api/v1/chat/channels/${channelId}/attachments`,
    form,
    { timeoutMs: 45_000 }
  );

  return {
    ...response,
    url: resolveAttachmentUrl(response.url),
    type: response.type ?? response.contentType,
    contentType: response.contentType ?? response.type,
  };
}

