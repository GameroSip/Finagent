import { beforeEach, describe, expect, it } from 'vitest';
import { countryName, flag, isCountry, isEmail, normUsername, passwordIssue, usernameIssue } from '../src/countries';
import { firstName, personaNote, setAccountProfile } from '../src/persona';

beforeEach(() => { const m = new Map<string, string>(); (globalThis as any).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; });

describe('reglas del perfil (las mismas que usa el servidor)', () => {
  it('usuario: largo, caracteres permitidos y reservados', () => {
    expect(usernameIssue('mati.inversor')).toBeNull(); expect(usernameIssue('ab')).toBe('length'); expect(usernameIssue('a'.repeat(21))).toBe('length');
    expect(usernameIssue('.mati')).toBe('chars'); expect(usernameIssue('mati..x')).toBe('chars'); expect(usernameIssue('mati x')).toBe('chars');
    expect(usernameIssue('admin')).toBe('reserved'); expect(usernameIssue('finagent_oficial')).toBe('reserved');
    expect(normUsername(' @Mati_X ')).toBe('mati_x');
  });
  it('contraseña y correo', () => {
    expect(passwordIssue('abc')).toBe('short'); expect(passwordIssue('abcdefgh')).toBe('weak'); expect(passwordIssue('12345678')).toBe('common'); expect(passwordIssue('clave-segura-1')).toBeNull();
    expect(isEmail('a@b.co')).toBe(true); expect(isEmail('a@b')).toBe(false); expect(isEmail('sin arroba.com')).toBe(false);
  });
  it('países con bandera y nombre en el idioma de la app', () => {
    expect(isCountry('AR')).toBe(true); expect(isCountry('ZZ')).toBe(false); expect(flag('AR')).toBe('🇦🇷');
    expect(countryName('AR', 'es')).toBe('Argentina'); expect(countryName('DE', 'en')).toBe('Germany');
  });
});
describe('trato por el nombre', () => {
  it('usa el nombre de pila del perfil y se lo pasa al asistente', () => {
    expect(firstName()).toBe(''); expect(personaNote()).toBe('');
    setAccountProfile({ username: 'mati', name: 'Matías Gamero', country: 'AR', email: null, emailVerified: false, hasPassword: true, google: false, complete: true });
    expect(firstName()).toBe('Matías'); expect(personaNote()).toMatch(/se llama Matías/); expect(personaNote('en')).toMatch(/name is Matías/);
    setAccountProfile(null); expect(firstName()).toBe('');
  });
});
