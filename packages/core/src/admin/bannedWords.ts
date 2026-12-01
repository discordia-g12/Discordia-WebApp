import { useState } from 'react';
import { useAddBannedWordMutation, useBannedWordsQuery, useRemoveBannedWordMutation } from '../hooks/useApi';
import { addBannedWordErrorMessage, removeBannedWordErrorMessage } from '../api/moderation';
import { ApiError } from '../api/errors';
import type { BannedWord } from '../types';

/**
 * Palabras prohibidas del servidor para los ajustes (web y mobile): lista, búsqueda, agregar y quitar.
 * Requiere MANAGE_MESSAGES o MANAGE_SERVER; el backend valida el permiso (403: isForbidden). Los cambios
 * rigen para los mensajes que se envíen desde ese momento.
 */
export function useBannedWordsAdmin(serverId: string) {
  const wordsQuery = useBannedWordsQuery(serverId);
  const addMutation = useAddBannedWordMutation(serverId);
  const removeMutation = useRemoveBannedWordMutation(serverId);

  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const words: BannedWord[] = wordsQuery.data ?? [];
  const query = search.trim().toLowerCase();
  const filteredWords = words.filter((item) => item.word.toLowerCase().includes(query));

  const isForbidden = wordsQuery.error instanceof ApiError && wordsQuery.error.status === 403;

  const handleAdd = async () => {
    const word = draft.trim();
    if (!word) return;
    setError(null);
    try {
      await addMutation.mutateAsync(word);
      setDraft('');
    } catch (err) {
      setError(addBannedWordErrorMessage(err));
      // Si otro moderador ya la agregó, la lista quedó desactualizada
      if (err instanceof ApiError && err.status === 409) wordsQuery.refetch();
    }
  };

  const handleRemove = async (item: BannedWord) => {
    setError(null);
    try {
      await removeMutation.mutateAsync(item.id);
    } catch (err) {
      setError(removeBannedWordErrorMessage(err));
      if (err instanceof ApiError && err.status === 404) wordsQuery.refetch();
    }
  };

  return {
    wordsQuery,
    addMutation,
    removeMutation,
    draft,
    setDraft,
    search,
    setSearch,
    error,
    words,
    filteredWords,
    isForbidden,
    handleAdd,
    handleRemove,
  };
}

export type BannedWordsAdminState = ReturnType<typeof useBannedWordsAdmin>;
