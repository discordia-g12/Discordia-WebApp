import { useState } from 'react';
import { useDeleteServerEmojiMutation, useServerEmojisQuery, useUploadServerEmojiMutation } from '../hooks/useApi';
import {
  cleanEmojiName,
  deleteEmojiErrorMessage,
  emojiFileError,
  suggestEmojiName,
  uploadEmojiErrorMessage,
  EMOJI_NAME_MAX_LENGTH,
  EMOJI_NAME_MIN_LENGTH,
} from '../api/emojis';
import { ApiError } from '../api/errors';
import { emojiContentError } from '../api/fileSignature';
import type { UploadableFile } from '../api/images';
import type { ServerEmoji } from '../types';

/** Imagen elegida para subir como emoji: lo que hace falta para validarla, mostrarla y mandarla. */
export interface EmojiCandidate {
  file: UploadableFile;
  fileName: string;
  type?: string;
  size: number;
  /** URL local para la vista previa (object URL en la web, uri en mobile). */
  previewUri?: string;
  /**
   * Los primeros bytes del archivo (readFileHead en la web, readUriHead en mobile), para revisar que el contenido
   * sea de verdad PNG, WebP o GIF y no solo la extensión. Sin esto se revisa solo el tipo declarado.
   */
  head?: Uint8Array;
}

/**
 * Emojis personalizados del servidor para los ajustes (web y mobile): lista con cupo, elegir imagen y nombre,
 * subir y eliminar. Cargar y eliminar requiere Gestionar servidor; el backend valida el permiso. Los emojis
 * eliminados dejan de poder usarse en mensajes nuevos, pero no cambian los que ya los usan.
 */
export function useServerEmojisAdmin(serverId: string) {
  const emojisQuery = useServerEmojisQuery(serverId);
  const uploadMutation = useUploadServerEmojiMutation(serverId);
  const deleteMutation = useDeleteServerEmojiMutation(serverId);

  const [candidate, setCandidate] = useState<EmojiCandidate | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const emojis: ServerEmoji[] = emojisQuery.data?.emojis ?? [];
  const limit = emojisQuery.data?.limit ?? 0;
  const isFull = emojisQuery.isSuccess && emojis.length >= limit;
  const isForbidden = emojisQuery.error instanceof ApiError && emojisQuery.error.status === 403;
  const cleanName = cleanEmojiName(name);
  const nameError =
    name.trim() && !cleanName
      ? `El nombre tiene que tener entre ${EMOJI_NAME_MIN_LENGTH} y ${EMOJI_NAME_MAX_LENGTH} letras, números o guiones bajos.`
      : null;

  /**
   * Valida la imagen elegida y, si sirve, la deja lista. Sugiere el nombre del archivo (sin pisar uno ya escrito)
   * salvo con `suggestName: false`: los archivos de la galería del celular tienen nombres sin sentido.
   * Devuelve false si no sirve.
   */
  const chooseImage = (picked: EmojiCandidate, { suggestName = true }: { suggestName?: boolean } = {}): boolean => {
    const problem = emojiFileError(picked) ?? (picked.head ? emojiContentError(picked.head) : null);
    if (problem) {
      setError(problem);
      return false;
    }
    setError(null);
    setCandidate(picked);
    // No pisa un nombre que la persona ya escribió
    if (suggestName && !name.trim()) setName(suggestEmojiName(picked.fileName));
    return true;
  };

  const reset = () => {
    setCandidate(null);
    setName('');
  };

  const handleUpload = async (): Promise<boolean> => {
    if (!candidate || !cleanName) return false;
    setError(null);
    try {
      await uploadMutation.mutateAsync({ name: cleanName, image: candidate.file });
      reset();
      return true;
    } catch (err) {
      setError(uploadEmojiErrorMessage(err));
      // Con otro admin cargando a la vez, la lista y el cupo pueden estar desactualizados
      if (err instanceof ApiError && err.status === 409) emojisQuery.refetch();
      return false;
    }
  };

  const handleDelete = async (emoji: ServerEmoji): Promise<boolean> => {
    setError(null);
    try {
      await deleteMutation.mutateAsync(emoji.id);
      return true;
    } catch (err) {
      setError(deleteEmojiErrorMessage(err));
      if (err instanceof ApiError && err.status === 404) emojisQuery.refetch();
      return false;
    }
  };

  return {
    emojisQuery,
    uploadMutation,
    deleteMutation,
    emojis,
    limit,
    isFull,
    isForbidden,
    candidate,
    name,
    setName,
    nameError,
    canUpload: Boolean(candidate && cleanName) && !isFull,
    error,
    setError,
    chooseImage,
    clearCandidate: reset,
    handleUpload,
    handleDelete,
  };
}

export type ServerEmojisAdminState = ReturnType<typeof useServerEmojisAdmin>;
