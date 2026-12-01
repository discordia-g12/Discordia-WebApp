import { describe, expect, it } from 'vitest';
import {
  customEmojiToken,
  customEmojisToText,
  encodeCustomEmojis,
  rememberCustomEmojis,
  splitCustomEmojis,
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
