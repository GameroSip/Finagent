// Cuentas: crear cuenta con correo desde la introducción, verificar el código, perfil en Ajustes, saludo por el nombre,
// nombre enviado al asistente, cerrar sesión, volver a entrar y recuperar la contraseña.
//   cd e2e && node run-accounts.mjs ../dist-server ../e2e-shots
import * as M from './mocks.mjs';
import { browser, check, checks, log, newPage, say, server, shot, sleep, tab, waitAnswer } from './run.mjs';
M.resetApi();
const text = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
const click = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
const type = async (p, sel, v) => { await p.$eval(sel, (e) => { e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); }); await p.type(sel, v, { delay: 8 }); };
const secGo = async (p, s) => { await p.evaluate(() => document.querySelector('#s-back')?.click()); await sleep(350); await p.evaluate((x) => document.querySelector(`[data-sec="${x}"]`)?.click(), s); await sleep(450); };

let p = await newPage({ key: '', intro: true, lang: 'es', analytics: null });
await p.waitForSelector('#a-email', { timeout: 30000 }); await sleep(900);
check('la pantalla de entrada ya ofrece "Continuar con correo" (antes decía Próximamente) e "Iniciá sesión"', !(await p.$eval('#a-email', (b) => b.disabled)) && !!(await p.$('#a-login')));
await click(p, '#a-email'); await p.waitForSelector('.auth-flow #f-name', { timeout: 5000 }); await sleep(500);
await shot(p, 'AC1-registro');
const full = await p.$eval('.sheet-full', (e) => { const r = e.getBoundingClientRect(); return r.width >= innerWidth - 1 && r.height >= innerHeight - 1; });
check('el registro se abre a pantalla completa', full);
await type(p, '#f-name', 'Matías Gamero'); await type(p, '#f-user', 'tomado'); await sleep(900);
check('el usuario avisa en vivo si ya está en uso', /Ya está en uso/.test(await text(p, '#f-user-hint')), await text(p, '#f-user-hint'));
await type(p, '#f-user', 'Mati.Inversor'); await sleep(900);
check('…y si está disponible (y lo pasa a minúsculas)', /Disponible/.test(await text(p, '#f-user-hint')) && (await p.$eval('#f-user', (e) => e.value)) === 'mati.inversor');
check('la nacionalidad viene elegida y muestra banderas', (await p.$eval('#f-country', (e) => e.value)).length === 2 && /🇦🇷/.test(await p.$eval('#f-country', (e) => e.innerText)));
await type(p, '#f-email', 'matias@ejemplo.com'); await type(p, '#f-pass', 'abcdefgh'); await sleep(200);
check('la contraseña débil se marca al escribir', /letras y números/.test(await text(p, '#f-pass-hint')), await text(p, '#f-pass-hint'));
await click(p, '#af-go'); await sleep(500);
check('y no deja crear la cuenta con una contraseña débil', /combinar letras y números/.test(await text(p, '#af-err')) && M.apiState.accounts.length === 0, await text(p, '#af-err'));
await type(p, '#f-pass', 'Clave-segura-24'); await sleep(200);
check('el medidor marca una contraseña fuerte', (await p.$eval('#f-pass-bar', (e) => e.dataset.s)) === '3');
await shot(p, 'AC2-registro-lleno');
await click(p, '#af-go');
await p.waitForSelector('#rc-code', { timeout: 6000 }); await sleep(500);
check('al crear la cuenta muestra el código de recuperación una sola vez, sin poder volver atrás', (await text(p, '#rc-code')) === 'K7QM-2X9P-4RTW-8ZNB' && (await p.$eval('[data-back]', (b) => getComputedStyle(b).visibility)) === 'hidden');
check('"Continuar" se habilita recién al confirmar que lo guardó', await p.$eval('#af-go', (b) => b.disabled));
await shot(p, 'AC2b-codigo-recuperacion');
await click(p, '#rc-ok'); await p.$eval('#rc-ok', (e) => e.dispatchEvent(new Event('change'))); await sleep(200); await click(p, '#af-go');
await p.waitForSelector('#f-code', { timeout: 6000 }); await sleep(500);
check('crea la cuenta y pide el código de 6 dígitos mandado a su correo', M.apiState.accounts.length === 1 && /matias@ejemplo.com/.test(await text(p, '.af-sub')) && M.apiState.mails === 1);
await shot(p, 'AC3-codigo');
await p.type('#f-code', '000000'); await sleep(700);
check('un código incorrecto muestra el error y cuántos intentos quedan', /no es correcto/.test(await text(p, '#af-err')) && /4 intentos/.test(await text(p, '#af-err')), await text(p, '#af-err'));
await p.$eval('#f-code', (e) => { e.value = ''; }); await p.type('#f-code', M.apiState.lastCode); await sleep(900);
check('con el código correcto verifica el correo, cierra y sigue con la introducción', M.apiState.accounts[0].verified && !!(await p.$('.lang-card')) && !(await p.$('.auth-flow')));
// idioma → estadísticas → recorrido (el primer paso saluda por el nombre)
await click(p, '#l-next'); await p.waitForSelector('#c-no', { timeout: 5000 }); await sleep(300); await click(p, '#c-no');
await p.waitForSelector('.slide.active', { timeout: 5000 }); await sleep(600);
check('el recorrido saluda por el nombre', /Hola, Matías/.test(await text(p, '.slide.active')), await text(p, '.slide.active .slide-hello'));
await shot(p, 'AC4-recorrido');
await click(p, '#t-skip'); await p.waitForSelector('.tabbar', { timeout: 10000 }); await sleep(1500);
await p.evaluate(() => document.querySelector('.tour-skip, [data-tour-skip]')?.click()); await sleep(500);
await tab(p, 'market'); await sleep(700);
check('Mercados saluda por el nombre', /, Matías ·/.test(await text(p, '.eyebrow')), await text(p, '.eyebrow'));
await tab(p, 'chat'); await sleep(600);
check('el chat vacío dice "Hola, Matías"', /Hola, Matías/.test(await p.evaluate(() => [...document.querySelectorAll('.ce-eyebrow')].map((e) => e.textContent).join('|'))), await p.evaluate(() => [...document.querySelectorAll('.ce-eyebrow')].map((e) => e.textContent).join('|')));
await say(p, '¿A cuánto cotiza Apple?'); await waitAnswer(p, 1).catch(() => {}); await sleep(500);
const sent = JSON.stringify(M.apiState.lastGenerate?.contents ?? []);
check('el asistente recibe el nombre para tratar a la persona por su nombre (sin guardarlo en el historial)', /se llama Matías/.test(sent), sent.slice(-200));
await tab(p, 'settings'); await sleep(600);
check('la portada de Ajustes muestra nombre y usuario', /Matías Gamero/.test(await text(p, '.set-hero')) && /@mati.inversor/.test(await text(p, '.set-hero')));
await secGo(p, 'account'); await sleep(400);
const card = await text(p, '.acct-card');
check('Cuenta y plan muestra el perfil: nombre, usuario, correo y "Correo verificado"', /Matías Gamero/.test(card) && /@mati.inversor/.test(card) && /matias@ejemplo.com/.test(card) && /Correo verificado/.test(card), card);
await shot(p, 'AC5-cuenta');
// editar perfil
await click(p, '#s-acc-edit'); await p.waitForSelector('.auth-flow #f-name', { timeout: 5000 }); await sleep(400);
check('editar perfil trae los datos actuales', (await p.$eval('#f-name', (e) => e.value)) === 'Matías Gamero' && (await p.$eval('#f-user', (e) => e.value)) === 'mati.inversor');
await type(p, '#f-name', 'Mati'); await click(p, '#af-go'); await sleep(900);
check('guardar actualiza el nombre en Ajustes', /Mati\b/.test(await text(p, '.acct-card')) && M.apiState.accounts[0].name === 'Mati');
// cerrar sesión y volver a entrar
await click(p, '#s-acc-logout'); await p.waitForSelector('.sheet .btn-primary', { timeout: 3000 }); await sleep(300); await click(p, '.sheet [data-r="1"]'); await sleep(1500);
check('al cerrar sesión queda como invitado, con botones para crear cuenta o iniciar sesión', /Invitado/.test(await text(p, '.acct-card')) && !!(await p.$('#s-acc-login')));
await click(p, '#s-acc-login'); await p.waitForSelector('#f-login', { timeout: 5000 }); await sleep(300);
await shot(p, 'AC6-login');
await type(p, '#f-login', '@mati.inversor'); await type(p, '#f-pass', 'otra-clave-1'); await click(p, '#af-go'); await sleep(700);
check('con la contraseña equivocada no entra y lo dice sin revelar si existe la cuenta', /no coinciden/.test(await text(p, '#af-err')), await text(p, '#af-err'));
await type(p, '#f-pass', 'Clave-segura-24'); await click(p, '#af-go'); await sleep(1200);
check('con usuario y contraseña vuelve a su cuenta', /@mati.inversor/.test(await text(p, '.acct-card')) && !(await p.$('.auth-flow')));
// recuperar la contraseña
await click(p, '#s-acc-logout'); await p.waitForSelector('.sheet [data-r="1"]', { timeout: 3000 }); await sleep(300); await click(p, '.sheet [data-r="1"]'); await sleep(1200);
await click(p, '#s-acc-login'); await p.waitForSelector('#f-login', { timeout: 5000 }); await sleep(300);
await click(p, '.af-forgot'); await p.waitForSelector('.auth-flow #f-email', { timeout: 4000 }); await sleep(300);
await type(p, '#f-email', 'matias@ejemplo.com'); await click(p, '#af-go'); await p.waitForSelector('#f-code', { timeout: 5000 }); await sleep(400);
await shot(p, 'AC7-recuperar');
await p.type('#f-code', M.apiState.lastCode); await type(p, '#f-pass', 'Nueva-clave-77'); await click(p, '#af-go'); await sleep(1300);
check('recupera la cuenta con el código del correo y una contraseña nueva', M.apiState.accounts[0].password === 'Nueva-clave-77' && /@mati.inversor/.test(await text(p, '.acct-card')));
// entrar con el código de recuperación (sin correo)
await click(p, '#s-acc-logout'); await p.waitForSelector('.sheet [data-r="1"]', { timeout: 3000 }); await sleep(300); await click(p, '.sheet [data-r="1"]'); await sleep(1200);
await click(p, '#s-acc-login'); await p.waitForSelector('#f-login', { timeout: 5000 }); await sleep(300);
await click(p, '.af-forgot'); await p.waitForSelector('[data-go="recover"]', { timeout: 4000 }); await sleep(300);
await click(p, '[data-go="recover"]'); await p.waitForSelector('#f-rc', { timeout: 4000 }); await sleep(300);
await type(p, '#f-login', 'mati.inversor'); await p.type('#f-rc', 'k7qm2x9p4rtw8znb'); await sleep(100);
check('el código de recuperación se acomoda solo en grupos de 4 y en mayúsculas', (await p.$eval('#f-rc', (e) => e.value)) === 'K7QM-2X9P-4RTW-8ZNB', await p.$eval('#f-rc', (e) => e.value));
await type(p, '#f-pass', 'Desde-codigo-9'); await shot(p, 'AC8-entrar-con-codigo'); await click(p, '#af-go');
await p.waitForSelector('#rc-code', { timeout: 6000 }); await sleep(400);
check('con el código entra, cambia la contraseña y le da un código nuevo para guardar', M.apiState.accounts[0].password === 'Desde-codigo-9' && (await text(p, '#rc-code')) === 'N3WC-0D3X-2R4Y-6T8U');
await click(p, '#rc-ok'); await p.$eval('#rc-ok', (e) => e.dispatchEvent(new Event('change'))); await sleep(200); await click(p, '#af-go'); await sleep(1000);
check('…y vuelve a su cuenta', /@mati.inversor/.test(await text(p, '.acct-card')) && !(await p.$('.auth-flow')));
const over = await p.evaluate(() => [...document.querySelectorAll('.view.active *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 0.5; }).length);
check('nada se sale de la pantalla en la sección de cuenta', over === 0, String(over));

const bad = checks.filter((c) => !c.ok);
console.log(`\nRESULTADO (cuentas): ${checks.length - bad.length}/${checks.length} verificaciones OK`);
console.log('ERRORES DE PÁGINA:', JSON.stringify(log.errors, null, 1));
await browser.close(); server.close();
process.exit(bad.length || log.errors.length ? 1 : 0);
