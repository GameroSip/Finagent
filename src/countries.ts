// Países (ISO 3166-1 alfa-2) para la nacionalidad del perfil. El nombre se muestra en el idioma de la app con Intl.DisplayNames;
// la app y el servidor validan contra esta misma lista. Argentina y la región van primero en el selector.
export const COUNTRIES = 'AR,UY,CL,PY,BO,BR,PE,CO,EC,VE,MX,ES,US,AD,AE,AF,AG,AL,AM,AO,AT,AU,AZ,BA,BB,BD,BE,BF,BG,BH,BI,BJ,BN,BS,BT,BW,BY,BZ,CA,CD,CF,CG,CH,CI,CM,CN,CR,CU,CV,CY,CZ,DE,DJ,DK,DM,DO,DZ,EE,EG,ER,ET,FI,FJ,FM,FR,GA,GB,GD,GE,GH,GM,GN,GQ,GR,GT,GW,GY,HK,HN,HR,HT,HU,ID,IE,IL,IN,IQ,IR,IS,IT,JM,JO,JP,KE,KG,KH,KI,KM,KN,KP,KR,KW,KZ,LA,LB,LC,LI,LK,LR,LS,LT,LU,LV,LY,MA,MC,MD,ME,MG,MH,MK,ML,MM,MN,MR,MT,MU,MV,MW,MY,MZ,NA,NE,NG,NI,NL,NO,NP,NR,NZ,OM,PA,PG,PH,PK,PL,PR,PS,PT,PW,QA,RO,RS,RU,RW,SA,SB,SC,SD,SE,SG,SI,SK,SL,SM,SN,SO,SR,SS,ST,SV,SY,SZ,TD,TG,TH,TJ,TL,TM,TN,TO,TR,TT,TV,TW,TZ,UA,UG,UZ,VA,VC,VN,VU,WS,YE,ZA,ZM,ZW'.split(',');
const SET = new Set(COUNTRIES);
export const isCountry = (c: unknown): c is string => typeof c === 'string' && SET.has(c);
/** Bandera con emojis de indicador regional (AR → 🇦🇷). */
export const flag = (c: string): string => isCountry(c) ? String.fromCodePoint(...[...c].map((x) => 0x1f1e6 + x.charCodeAt(0) - 65)) : '';
/** Nombre del país en el idioma dado (cae al código si el teléfono no tiene los datos). */
export function countryName(c: string, lang: string): string {
  try { return new Intl.DisplayNames([lang], { type: 'region' }).of(c) ?? c; } catch { return c; }
}

// ---- reglas del perfil (las mismas en la app y en el servidor)
export const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._]{1,18}[a-z0-9])$/;   // 3 a 20: letras, números, punto y guion bajo; sin empezar ni terminar con símbolo
const RESERVED = new Set(['admin', 'administrador', 'finagent', 'fygen', 'fygenlabs', 'soporte', 'support', 'root', 'system', 'sistema', 'moderador', 'mod', 'api', 'null', 'undefined', 'anthropic', 'gemini', 'google', 'staff', 'equipo', 'oficial']);
export type UsernameIssue = 'length' | 'chars' | 'reserved' | null;
export function usernameIssue(u: string): UsernameIssue {
  if (u.length < 3 || u.length > 20) return 'length';
  if (!USERNAME_RE.test(u) || /[._]{2}/.test(u)) return 'chars';
  return RESERVED.has(u) || /^(finagent|fygen)/.test(u) ? 'reserved' : null;
}
export const normUsername = (u: unknown): string => String(u ?? '').trim().replace(/^@/, '').toLowerCase();
export const normEmail = (e: unknown): string => String(e ?? '').trim().toLowerCase();
export const isEmail = (e: string): boolean => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e);
export const cleanName = (n: unknown): string => String(n ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
const COMMON = new Set(['12345678', '123456789', '1234567890', 'password', 'password1', 'contraseña', 'contrasena', 'qwerty123', '11111111', '00000000', 'abc12345', 'finagent1', 'iloveyou1']);
export type PasswordIssue = 'short' | 'long' | 'weak' | 'common' | null;
export function passwordIssue(p: string): PasswordIssue {
  if (p.length < 8) return 'short';
  if (new TextEncoder().encode(p).length > 128) return 'long';
  if (COMMON.has(p.toLowerCase())) return 'common';
  return /\p{L}/u.test(p) && /\d/.test(p) ? null : 'weak';
}
