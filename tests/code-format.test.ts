import { describe, expect, it } from 'vitest';
import { formatCode, isCodeShape, normalizeCode } from '../src/server';
import { joinAnswers } from '../src/profile';

describe('el código se acomoda solo mientras se escribe', () => {
  it('pone los guiones, pasa a mayúsculas y descarta lo que no sirve', () => {
    expect(formatCode('f')).toBe('F'); expect(formatCode('fa')).toBe('FA'); expect(formatCode('fa7')).toBe('FA-7');
    expect(formatCode('fa7kq2')).toBe('FA-7KQ2'); expect(formatCode('fa7kq2m')).toBe('FA-7KQ2-M');
    expect(formatCode('fa 7kq2 - m9x3')).toBe('FA-7KQ2-M9X3'); expect(formatCode('FA-7KQ2-M9X3EXTRA')).toBe('FA-7KQ2-M9X3');
  });
  it('si falta el FA lo agrega, y el resultado completo es un código válido', () => {
    expect(formatCode('7kq2m9x3')).toBe('FA-7KQ2-M9X3');
    expect(isCodeShape(formatCode('7kq2m9x3'))).toBe(true); expect(normalizeCode(formatCode('7kq2m9x3'))).toBe('FA-7KQ2-M9X3');
  });
});
describe('cuestionario con varias respuestas', () => {
  it('junta las opciones elegidas y la escrita', () => {
    expect(joinAnswers(['Largo plazo', 'Dividendos'], '  cripto ')).toBe('Largo plazo, Dividendos, cripto');
    expect(joinAnswers([], '')).toBe('');
  });
});
