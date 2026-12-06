import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_CONTENT_ERROR,
  attachmentContentError,
  detectFileType,
  emojiContentError,
  imageContentError,
  readFileHead,
} from '../fileSignature';

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((part) => (typeof part === 'string' ? Array.from(part, (ch) => ch.charCodeAt(0)) : part)));

const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GIF = bytes('GIF89a', [0x01, 0x00, 0x01, 0x00]);
const WEBP = bytes('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 ');
const PDF = bytes('%PDF-1.7\n');
const ZIP = bytes([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
const TEXT = new TextEncoder().encode('hola, ¿cómo va?\r\nsegunda línea\t');
// Ejecutable de Windows: empieza con "MZ"
const EXE = bytes([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);

describe('detectFileType', () => {
  it('reconoce cada formato permitido por sus primeros bytes', () => {
    expect(detectFileType(JPEG)).toBe('image/jpeg');
    expect(detectFileType(PNG)).toBe('image/png');
    expect(detectFileType(GIF)).toBe('image/gif');
    expect(detectFileType(bytes('GIF87a'))).toBe('image/gif');
    expect(detectFileType(WEBP)).toBe('image/webp');
    expect(detectFileType(PDF)).toBe('application/pdf');
    expect(detectFileType(ZIP)).toBe('application/zip');
    expect(detectFileType(bytes([0x50, 0x4b, 0x05, 0x06]))).toBe('application/zip');
    expect(detectFileType(TEXT)).toBe('text/plain');
  });

  it('un binario desconocido o un archivo vacío no son nada', () => {
    expect(detectFileType(EXE)).toBeNull();
    expect(detectFileType(new Uint8Array())).toBeNull();
    // RIFF que no es WebP (un WAV)
    expect(detectFileType(bytes('RIFF', [0, 0, 0, 0], 'WAVEfmt '))).toBeNull();
  });
});

describe('imageContentError', () => {
  it('acepta JPEG, PNG y WebP; GIF solo si el ícono puede ser animado', () => {
    for (const head of [JPEG, PNG, WEBP]) expect(imageContentError(head)).toBeNull();
    expect(imageContentError(GIF)).toBe('El archivo no es una imagen JPEG, PNG o WebP.');
    expect(imageContentError(GIF, { allowAnimated: true })).toBeNull();
  });

  it('rechaza un archivo que no es una imagen aunque se llame .png', () => {
    expect(imageContentError(EXE)).toBe('El archivo no es una imagen JPEG, PNG o WebP.');
    expect(imageContentError(PDF, { allowAnimated: true })).toBe('El archivo no es una imagen JPEG, PNG, WebP o GIF.');
  });
});

describe('emojiContentError', () => {
  it('acepta PNG, WebP y GIF, pero no JPEG', () => {
    for (const head of [PNG, WEBP, GIF]) expect(emojiContentError(head)).toBeNull();
    expect(emojiContentError(JPEG)).toBe('El archivo no es una imagen PNG, WebP o GIF.');
    expect(emojiContentError(EXE)).toBe('El archivo no es una imagen PNG, WebP o GIF.');
  });
});

describe('attachmentContentError', () => {
  it('acepta cada formato con su extensión', () => {
    expect(attachmentContentError(JPEG, 'foto.jpeg')).toBeNull();
    expect(attachmentContentError(PDF, 'doc.PDF')).toBeNull();
    expect(attachmentContentError(ZIP, 'archivo.zip')).toBeNull();
    expect(attachmentContentError(TEXT, 'notas.txt')).toBeNull();
  });

  it('entre imágenes la extensión puede no coincidir (un PNG guardado como .jpg)', () => {
    expect(attachmentContentError(PNG, 'descarga.jpg')).toBeNull();
  });

  it('rechaza un contenido que no corresponde a la extensión', () => {
    expect(attachmentContentError(EXE, 'foto.png')).toBe(ATTACHMENT_CONTENT_ERROR);
    expect(attachmentContentError(ZIP, 'doc.pdf')).toBe(ATTACHMENT_CONTENT_ERROR);
    expect(attachmentContentError(PDF, 'foto.png')).toBe(ATTACHMENT_CONTENT_ERROR);
    expect(attachmentContentError(GIF, 'notas.txt')).toBe(ATTACHMENT_CONTENT_ERROR);
    expect(attachmentContentError(new Uint8Array(), 'vacio.txt')).toBe(ATTACHMENT_CONTENT_ERROR);
  });
});

describe('readFileHead', () => {
  it('lee solo los primeros bytes del archivo', async () => {
    const file = new File([PNG, new Uint8Array(100)], 'icono.png', { type: 'image/png' });
    const head = await readFileHead(file, 8);
    expect(Array.from(head)).toEqual(Array.from(PNG));
  });
});
