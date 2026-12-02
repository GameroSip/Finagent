import type { ModelManager } from './models';
import type { Overlay } from './views/asset';

export type TabId = 'market' | 'chat' | 'watch' | 'portfolio' | 'settings';

/** Servicios compartidos entre pantallas. */
export interface Ctx {
  models: ModelManager;
  openAsset(symbol: string, name?: string, from?: 'market' | 'search' | 'watchlist' | 'assistant'): void;
  openSearch(): void;
  /** Abre una pantalla superpuesta que participa del botón "atrás". `make` recibe `done`, que debe llamarse al terminar de cerrarse. */
  layer(make: (done: () => void) => Overlay): void;
  /** Inicia una conversación NUEVA con este mensaje (como "Analizar con IA" desde otra pantalla). */
  askAI(prompt: string, label?: string, src?: 'asset' | 'market'): void;
  go(tab: TabId): void;
  logout(): void;
}
export interface View { el: HTMLElement; onShow?(): void; /** Botón atrás de Android: true si la pantalla lo usó (p. ej. volver de una sección de Ajustes). */ back?(): boolean }
