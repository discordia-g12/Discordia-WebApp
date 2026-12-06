import { describe, expect, it } from 'vitest';
import {
  customEmojiToken,
  customEmojisToText,
  emojiQueryAt,
  encodeCustomEmojis,
  mayContainEmojiShortcode,
  rememberCustomEmojis,
  splitCustomEmojis,
  suggestCustomEmojis,
  usableCustomEmojis,
  type MessageEmoji,
} from '../customEmojis';
import { mentionsToText } from '../mentions';

const ID = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const pelota: MessageEmoji = { id: ID, name: 'pelota', imageUrl: 'https://cdn/p.webp', animated: false };
const gol: MessageEmoji = { id: ID2, name: 'gol', imageUrl: 'https://cdn/g.webp', animated: true };

describe('customEmojiToken / encodeCustomEmojis', () => {
  it('arma el token, con `a` si es animado', () => {
    expect(customEmojiToken(pelota)).toBe(`<:pelota:${ID}>`);
    expect(customEmojiToken(gol)).toBe(`<a:gol:${ID2}>`);
  });

  it('pasa a token los :nombre: elegidos y deja el resto', () => {
    expect(encodeCustomEmojis('golazo :pelota: y :gol:!', [pelota, gol])).toBe(
      `golazo <:pelota:${ID}> y <a:gol:${ID2}>!`
    );
    expect(encodeCustomEmojis(':pelota:', [pelota])).toBe(`<:pelota:${ID}>`);
    expect(encodeCustomEmojis('sin elegir :otro:', [pelota])).toBe('sin elegir :otro:');
    expect(encodeCustomEmojis('texto', [])).toBe('texto');
  });

  it('no toca un :nombre: dentro de otra palabra ni dentro de un token ya escrito', () => {
    expect(encodeCustomEmojis('mi:pelota:2 y :pelota:más', [pelota])).toBe('mi:pelota:2 y :pelota:más');
    const token = `<:pelota:${ID}>`;
    expect(encodeCustomEmojis(token, [pelota])).toBe(token);
  });
});

describe('splitCustomEmojis', () => {
  it('parte el texto con la copia que trae el mensaje', () => {
    const text = `hola <:pelota:${ID}> chau <a:gol:${ID2}>`;
    expect(splitCustomEmojis(text, [pelota, gol])).toEqual([
      { type: 'text', text: 'hola ' },
      { type: 'emoji', id: ID, name: 'pelota', emoji: pelota },
      { type: 'text', text: ' chau ' },
      { type: 'emoji', id: ID2, name: 'gol', emoji: gol },
    ]);
  });

  it('sin copia del emoji devuelve null y conserva el nombre del token', () => {
    const [segment] = splitCustomEmojis(`<:fantasma:33333333-3333-4333-8333-333333333333>`);
    expect(segment).toMatchObject({ type: 'emoji', name: 'fantasma', emoji: null });
  });

  it('usa un emoji visto antes si el mensaje todavía no trae la copia (mensaje propio recién enviado)', () => {
    rememberCustomEmojis([pelota]);
    const [segment] = splitCustomEmojis(`<:pelota:${ID}>`);
    expect(segment).toMatchObject({ type: 'emoji', emoji: pelota });
  });

  it('un token mal formado queda como texto', () => {
    expect(splitCustomEmojis('<:pelota:no-es-id> y <@user>')).toEqual([
      { type: 'text', text: '<:pelota:no-es-id> y <@user>' },
    ]);
  });
});

describe('vistas previas', () => {
  it('customEmojisToText y mentionsToText dejan :nombre:', () => {
    expect(customEmojisToText(`a <:pelota:${ID}> b <a:gol:${ID2}>`)).toBe('a :pelota: b :gol:');
    const names = { user: () => 'ana', role: () => 'rol' };
    expect(mentionsToText(`hola <@u1> <:pelota:${ID}>`, names)).toBe('hola @ana :pelota:');
  });
});

describe('escribir :nombre: a mano', () => {
  it('no distingue mayúsculas, y usa el nombre del emoji en el token', () => {
    expect(encodeCustomEmojis('hola :PELOTA:', [pelota])).toBe(`hola <:pelota:${ID}>`);
  });

  it('vuelve a la forma :nombre: y de ahí al token (editar un mensaje)', () => {
    const saved = `hola <:pelota:${ID}> <a:gol:${ID2}>`;
    const shown = customEmojisToText(saved);
    expect(shown).toBe('hola :pelota: :gol:');
    expect(encodeCustomEmojis(shown, [pelota, gol])).toBe(saved);
  });

  it('detecta si el texto puede tener un emoji', () => {
    expect(mayContainEmojiShortcode('hola :pelota:')).toBe(true);
    expect(mayContainEmojiShortcode(`<:pelota:${ID}>`)).toBe(false);
    expect(mayContainEmojiShortcode('las 10:30:45')).toBe(false);
    expect(mayContainEmojiShortcode('sin nada')).toBe(false);
  });
});

describe('autocompletado', () => {
  it('encuentra la consulta justo antes del cursor', () => {
    expect(emojiQueryAt(':pe', 3)).toEqual({ query: 'pe', start: 0 });
    expect(emojiQueryAt('hola :pelo', 10)).toEqual({ query: 'pelo', start: 5 });
    expect(emojiQueryAt('hola :pelo y más', 10)).toEqual({ query: 'pelo', start: 5 });
  });

  it('no sugiere con una letra, dentro de una palabra ni con el emoji ya cerrado', () => {
    expect(emojiQueryAt('hola :p', 7)).toBeNull();
    expect(emojiQueryAt('a:pelo', 6)).toBeNull();
    expect(emojiQueryAt('hola :pelota:', 13)).toBeNull();
    expect(emojiQueryAt('las 10:30', 9)).toBeNull();
  });

  it('ordena primero los que empiezan igual y limita', () => {
    const list = [{ name: 'la_pelota' }, { name: 'pelota' }, { name: 'pelotudo' }, { name: 'gol' }];
    expect(suggestCustomEmojis(list, 'PEL').map((e) => e.name)).toEqual(['pelota', 'pelotudo', 'la_pelota']);
    expect(suggestCustomEmojis(list, 'p')).toEqual([]);
    expect(suggestCustomEmojis(list, 'pel', 2)).toHaveLength(2);
  });
});

describe('usableCustomEmojis', () => {
  const e = (id: string, name: string, animated = false) => ({ id, name, imageUrl: `https://cdn/${name}.webp`, animated });
  const own = { emojis: [e('1', 'pelota'), e('2', 'baile', true)] };
  const other = { emojis: [e('3', 'mate'), e('4', 'pelota')] };

  it('sin Premium deja afuera los animados', () => {
    expect(usableCustomEmojis([own], false).map((x) => x.id)).toEqual(['1']);
  });

  it('con Premium, todos, con los del servidor del canal primero', () => {
    expect(usableCustomEmojis([own, other], true).map((x) => x.id)).toEqual(['1', '2', '3', '4']);
  });
});
