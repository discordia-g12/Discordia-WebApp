import { describe, it, expect } from 'vitest';
import { loadUnicodeEmojis, suggestEmojis, toUnicodeEmojis } from '../emojiSearch';

const unicode = toUnicodeEmojis([
  { unicode: '🔥', label: 'fuego', group: 5, tags: ['llama'] },
  { unicode: '❤️', label: 'corazón rojo', group: 6, tags: ['amor'] },
  { unicode: '😂', label: 'cara llorando de risa', group: 0, tags: ['risa', 'lágrima'] },
  { unicode: '🎂', label: 'pastel de cumpleaños', group: 4, tags: ['fiesta'] },
  { unicode: '🍍', label: 'piña', group: 4, tags: ['ananá'] },
  { unicode: '🏻', label: 'tono de piel claro', group: 2 },
  { unicode: '🇦', label: 'indicador regional A' },
]);
const custom = [{ id: 'e1', name: 'fuegote', imageUrl: 'https://cdn/fuegote.webp', animated: false }];
const shown = (query: string) => suggestEmojis(custom, unicode, query).map((s) => (s.kind === 'custom' ? `:${s.emoji.name}:` : s.emoji.unicode));

describe('suggestEmojis', () => {
  it('pone primero los personalizados y después los Unicode que coinciden', () => {
    expect(shown('fue')).toEqual([':fuegote:', '🔥']);
  });

  it('busca por palabra clave y por cualquier palabra del nombre, sin tildes', () => {
    expect(shown('llama')).toEqual(['🔥']);
    expect(shown('risa')).toEqual(['😂']);
    expect(shown('corazon')).toEqual(['❤️']);
    expect(shown('cumple')).toEqual(['🎂']);
  });

  it('el nombre que empieza igual va antes; después una palabra que empieza igual; al final lo que solo lo contiene', () => {
    expect(shown('ca')).toEqual(['😂']);
    expect(shown('am')).toEqual(['❤️', '🔥']);
  });

  it('la ñ y las tildes se buscan sin ellas (la consulta solo admite letras sin tilde)', () => {
    expect(shown('pina')).toEqual(['🍍']);
    expect(shown('anana')).toEqual(['🍍']);
  });

  it('_ vale como espacio', () => {
    expect(shown('corazon_ro')).toEqual(['❤️']);
  });

  it('no sugiere con menos de 2 letras, ni componentes sueltos ni indicadores regionales', () => {
    expect(shown('f')).toEqual([]);
    expect(shown('piel')).toEqual([]);
    expect(shown('regional')).toEqual([]);
  });

  it('el catálogo real en español encuentra 🔥 con "fuego"', async () => {
    const list = await loadUnicodeEmojis();
    expect(suggestEmojis([], list, 'fuego')[0]).toMatchObject({ kind: 'unicode', emoji: { unicode: '🔥' } });
  });
});
