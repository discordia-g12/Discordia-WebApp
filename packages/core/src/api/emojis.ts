import { api } from './client';
import { ApiError, PROBLEM_TYPES, errorMessageFor } from './errors';
import { IMAGE_UPLOAD_MAX_BYTES, UPLOAD_TIMEOUT_MS, appendFile, type UploadableFile } from './images';
import type { ServerEmoji, ServerEmojiBackendResponse, ServerEmojiList } from '../types';

/** Largo del nombre de un emoji (igual que en Server-Roles-Core-Service): letras, números y guiones bajos. */
export const EMOJI_NAME_MIN_LENGTH = 2;
export const EMOJI_NAME_MAX_LENGTH = 32;
const EMOJI_NAME_PATTERN = new RegExp(`^[A-Za-z0-9_]{${EMOJI_NAME_MIN_LENGTH},${EMOJI_NAME_MAX_LENGTH}}$`);

/** Formatos de un emoji (CONSIGNA: PNG, WebP o GIF de hasta 5 MB). A diferencia del ícono, JPEG no. */
export const EMOJI_UPLOAD_ACCEPT = 'image/png,image/webp,image/gif';
const EMOJI_ALLOWED_TYPES = new Set(EMOJI_UPLOAD_ACCEPT.split(','));

/** El nombre sin espacios ni los `:` de `:nombre:`, o null si no es válido. */
export function cleanEmojiName(name: string): string | null {
  const cleaned = name.trim().replace(/^:+|:+$/g, '');
  return EMOJI_NAME_PATTERN.test(cleaned) ? cleaned : null;
}

/** Nombre sugerido a partir del nombre del archivo (`Mi Pelota.png` → `Mi_Pelota`), recortado al máximo. */
export function suggestEmojiName(fileName: string): string {
  const base = fileName.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  return base.slice(0, EMOJI_NAME_MAX_LENGTH);
}

/** Mensaje si el archivo no sirve como emoji, o null si está bien (el backend vuelve a validar el contenido). */
export function emojiFileError(file: { type?: string; size: number }): string | null {
  if (!file.type || !EMOJI_ALLOWED_TYPES.has(file.type)) return 'Formato no permitido: usá PNG, WebP o GIF.';
  if (file.size > IMAGE_UPLOAD_MAX_BYTES) return 'La imagen pesa más de 5 MB.';
  return null;
}

/** Adaptador: del emoji del backend (snake_case) al modelo de dominio. */
export function mapServerEmojiFromBackend(raw: ServerEmojiBackendResponse): ServerEmoji {
  return {
    id: raw.id,
    serverId: raw.server_id,
    name: raw.name,
    imageUrl: raw.image_url,
    animated: raw.animated,
    createdBy: raw.created_by,
    createdAt: raw.created_at,
  };
}

/** Los emojis del servidor y su límite. Los puede ver cualquier miembro. */
export async function getServerEmojis(serverId: string): Promise<ServerEmojiList> {
  const raw = await api.get<{ emojis?: ServerEmojiBackendResponse[]; limit: number }>(`/api/v1/servers/${serverId}/emojis`);
  return { emojis: (raw.emojis ?? []).map(mapServerEmojiFromBackend), limit: raw.limit };
}

/**
 * Sube un emoji (POST multipart, campos "name" e "image"). Hace falta ser el dueño o tener Gestionar servidor.
 * Server-Roles lo guarda como WebP de 128×128 y conserva la animación.
 */
export async function uploadServerEmoji(serverId: string, name: string, image: UploadableFile): Promise<ServerEmoji> {
  const formData = new FormData();
  formData.append('name', name.trim());
  appendFile(formData, 'image', image, 'emoji');
  const raw = await api.post<ServerEmojiBackendResponse>(`/api/v1/servers/${serverId}/emojis`, formData, {
    timeoutMs: UPLOAD_TIMEOUT_MS,
  });
  return mapServerEmojiFromBackend(raw);
}

/** Elimina un emoji: deja de poder usarse en mensajes nuevos, los que ya lo usan no cambian. */
export async function deleteServerEmoji(serverId: string, emojiId: string): Promise<void> {
  await api.delete(`/api/v1/servers/${serverId}/emojis/${encodeURIComponent(emojiId)}`);
}

/** Mensaje para el usuario cuando falla la carga de un emoji (los `detail` del backend vienen en inglés). */
export function uploadEmojiErrorMessage(err: unknown): string {
  // Los dos 409 se distinguen por el `type`: nombre repetido o sin lugares
  if (err instanceof ApiError && err.status === 409) {
    return err.type === PROBLEM_TYPES.EMOJI_SLOTS_FULL
      ? 'No quedan lugares para emojis en este servidor. Eliminá alguno o subí el nivel de mejoras.'
      : 'Ya hay un emoji con ese nombre en este servidor.';
  }
  return errorMessageFor(
    err,
    {
      400: 'La imagen no es válida: usá PNG, WebP o GIF de hasta 5 MB.',
      403: 'Necesitás el permiso "Gestionar servidor" para cargar emojis.',
      404: 'El servidor no existe.',
      413: 'La imagen pesa más de 5 MB.',
      422: `El nombre tiene que tener entre ${EMOJI_NAME_MIN_LENGTH} y ${EMOJI_NAME_MAX_LENGTH} letras, números o guiones bajos.`,
      503: 'No se pudo guardar la imagen. Probá de nuevo en un rato.',
    },
    'No se pudo cargar el emoji.'
  );
}

/** Mensaje para el usuario cuando falla la eliminación de un emoji. */
export function deleteEmojiErrorMessage(err: unknown): string {
  return errorMessageFor(
    err,
    {
      403: 'Necesitás el permiso "Gestionar servidor" para eliminar emojis.',
      404: 'Ese emoji ya no existe.',
    },
    'No se pudo eliminar el emoji.'
  );
}
