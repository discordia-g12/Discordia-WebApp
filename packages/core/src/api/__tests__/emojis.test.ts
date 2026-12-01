import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { configureClient } from '../client';
import { ApiError, PROBLEM_TYPES } from '../errors';
import {
  EMOJI_UPLOAD_ACCEPT,
  cleanEmojiName,
  deleteEmojiErrorMessage,
  deleteServerEmoji,
  emojiFileError,
  getServerEmojis,
  suggestEmojiName,
  uploadEmojiErrorMessage,
  uploadServerEmoji,
} from '../emojis';
import { IMAGE_UPLOAD_MAX_BYTES } from '../images';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const backendEmoji = {
  id: 'e-1',
  server_id: 'srv-1',
  name: 'pelota',
  image_url: 'https://cdn.example/e-1.webp',
  animated: false,
  created_by: 'owner',
  created_at: '2026-01-01T00:00:00Z',
};

describe('emojis personalizados', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    configureClient({
      baseUrl: 'http://localhost:8000',
      getToken: vi.fn().mockResolvedValue('jwt-token'),
      onAuthFailure: vi.fn(),
      timeoutMs: 500,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('reglas de la imagen y el nombre', () => {
    it('acepta PNG, WebP y GIF de hasta 5 MB', () => {
      for (const type of ['image/png', 'image/webp', 'image/gif']) {
        expect(emojiFileError({ type, size: IMAGE_UPLOAD_MAX_BYTES })).toBeNull();
      }
      expect(EMOJI_UPLOAD_ACCEPT).toBe('image/png,image/webp,image/gif');
    });

    it('rechaza JPEG, otros formatos y archivos pesados', () => {
      expect(emojiFileError({ type: 'image/jpeg', size: 10 })).toBe('Formato no permitido: usá PNG, WebP o GIF.');
      expect(emojiFileError({ type: '', size: 10 })).toBe('Formato no permitido: usá PNG, WebP o GIF.');
      expect(emojiFileError({ type: 'image/png', size: IMAGE_UPLOAD_MAX_BYTES + 1 })).toBe('La imagen pesa más de 5 MB.');
    });

    it('valida el nombre: 2 a 32 letras, números o guiones bajos, sin espacios ni :', () => {
      expect(cleanEmojiName('  :Pelota_1:  ')).toBe('Pelota_1');
      expect(cleanEmojiName('ab')).toBe('ab');
      expect(cleanEmojiName('a')).toBeNull();
      expect(cleanEmojiName('x'.repeat(33))).toBeNull();
      expect(cleanEmojiName('con espacio')).toBeNull();
      expect(cleanEmojiName('ñandú')).toBeNull();
      expect(cleanEmojiName('  ')).toBeNull();
    });

    it('sugiere un nombre a partir del archivo', () => {
      expect(suggestEmojiName('Mi Pelota (1).png')).toBe('Mi_Pelota_1');
      expect(suggestEmojiName('baile.tar.gif')).toBe('baile_tar');
      expect(suggestEmojiName('x'.repeat(50) + '.png')).toHaveLength(32);
      expect(suggestEmojiName('.png')).toBe('');
    });
  });

  describe('API', () => {
    it('lista los emojis en camelCase con el límite', async () => {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ emojis: [backendEmoji], limit: 70 }));
      globalThis.fetch = fetchMock;

      const list = await getServerEmojis('srv-1');

      expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:8000/api/v1/servers/srv-1/emojis');
      expect(list.limit).toBe(70);
      expect(list.emojis).toEqual([
        {
          id: 'e-1',
          serverId: 'srv-1',
          name: 'pelota',
          imageUrl: 'https://cdn.example/e-1.webp',
          animated: false,
          createdBy: 'owner',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ]);
    });

    it('sube un emoji con POST multipart (name e image)', async () => {
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(backendEmoji, 201));
      globalThis.fetch = fetchMock;
      const image = new File([new Uint8Array([1, 2, 3])], 'pelota.png', { type: 'image/png' });

      const created = await uploadServerEmoji('srv-1', '  pelota ', image);

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('http://localhost:8000/api/v1/servers/srv-1/emojis');
      expect(init.method).toBe('POST');
      const form = init.body as FormData;
      expect(form.get('name')).toBe('pelota');
      expect((form.get('image') as File).name).toBe('pelota.png');
      expect(created.name).toBe('pelota');
    });

    it('elimina un emoji con DELETE por id', async () => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
      globalThis.fetch = fetchMock;

      await deleteServerEmoji('srv-1', 'e-1');

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('http://localhost:8000/api/v1/servers/srv-1/emojis/e-1');
      expect(init.method).toBe('DELETE');
    });
  });

  describe('mensajes de error', () => {
    it('distingue los dos 409 por el type del problema', () => {
      const duplicated = new ApiError({ status: 409, title: 'Conflict' });
      const full = new ApiError({ status: 409, type: PROBLEM_TYPES.EMOJI_SLOTS_FULL, title: 'Conflict' });
      expect(uploadEmojiErrorMessage(duplicated)).toBe('Ya hay un emoji con ese nombre en este servidor.');
      expect(uploadEmojiErrorMessage(full)).toContain('No quedan lugares');
    });

    it('traduce el resto por código de estado', () => {
      expect(uploadEmojiErrorMessage(new ApiError({ status: 400 }))).toContain('PNG, WebP o GIF');
      expect(uploadEmojiErrorMessage(new ApiError({ status: 403 }))).toContain('Gestionar servidor');
      expect(uploadEmojiErrorMessage(new ApiError({ status: 422 }))).toContain('entre 2 y 32');
      expect(uploadEmojiErrorMessage(new ApiError({ status: 503 }))).toContain('Probá de nuevo');
      expect(uploadEmojiErrorMessage(new Error('boom'))).toBe('No se pudo cargar el emoji.');
      expect(deleteEmojiErrorMessage(new ApiError({ status: 404 }))).toBe('Ese emoji ya no existe.');
      expect(deleteEmojiErrorMessage(new ApiError({ status: 403 }))).toContain('Gestionar servidor');
      expect(deleteEmojiErrorMessage(new Error('boom'))).toBe('No se pudo eliminar el emoji.');
    });
  });
});
