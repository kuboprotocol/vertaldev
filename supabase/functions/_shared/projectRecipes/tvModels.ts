/**
 * Smart TVs que a receita "Tela inicial limpa para Smart TV" (PROJECT_RECIPES, inspirada no Aerial, nº 20 do vídeo)
 * conhece: 100 linhas de modelos de fabricantes, cada uma com o sistema e o caminho que funciona nela.
 *
 * O sistema de uma mesma marca muda por país e por ano (ex.: Hisense vende VIDAA, Google TV, Roku e Fire TV). Por isso
 * cada linha traz o sistema mais comum e `varies` quando muda muito; o agente sempre pede para o cliente conferir em
 * Configurações > Sobre antes do passo a passo. Nada aqui pede root nem apaga app de sistema.
 *
 * Puro: testado em src/test/project-recipes.test.ts (100 linhas, sem repetição).
 */

export type TvOs = 'google_tv' | 'android_tv' | 'fire_os' | 'tizen' | 'webos' | 'vidaa' | 'roku' | 'titan' | 'other';

export interface TvModel {
  brand: string;
  /** Linha/série como o fabricante chama (sem número de modelo exato, que muda todo ano). */
  line: string;
  os: TvOs;
  /** true = a mesma linha sai com outro sistema em alguns países ou anos. */
  varies?: boolean;
  /** Palavras extras que identificam a marca no texto do cliente (sem acento, minúsculas). */
  alias?: string[];
}

const m = (brand: string, line: string, os: TvOs, varies = false, alias?: string[]): TvModel => ({ brand, line, os, ...(varies ? { varies } : {}), ...(alias ? { alias } : {}) });

export const TV_MODELS: TvModel[] = [
  // Xiaomi / Redmi
  m('Xiaomi', 'TV A (2025)', 'google_tv', false, ['mi tv']),
  m('Xiaomi', 'TV A Pro', 'google_tv'),
  m('Xiaomi', 'TV S Mini LED', 'google_tv'),
  m('Xiaomi', 'TV Q2', 'google_tv'),
  m('Xiaomi', 'Mi TV P1', 'android_tv'),
  m('Xiaomi', 'Mi TV Q1', 'android_tv'),
  m('Xiaomi', 'Mi TV 4S', 'android_tv'),
  m('Xiaomi', 'TV Box S (2ª geração)', 'google_tv', false, ['mi box']),
  m('Xiaomi', 'TV Stick 4K', 'android_tv'),
  m('Redmi', 'Smart TV (PatchWall)', 'android_tv', true),
  // TCL / Semp TCL / iFFALCON
  m('TCL', 'linha C (QLED/Mini LED)', 'google_tv'),
  m('TCL', 'linha P (4K)', 'google_tv'),
  m('TCL', 'linha Q (QLED, EUA)', 'google_tv'),
  m('TCL', 'linha P antiga (2019–2021)', 'android_tv'),
  m('TCL', 'Roku TV (linha S, EUA)', 'roku'),
  m('TCL', 'Fire TV (linha S, EUA)', 'fire_os'),
  m('Semp TCL', 'Smart TV (Brasil)', 'google_tv', true, ['semp']),
  m('iFFALCON', 'Google TV', 'google_tv'),
  // Hisense
  m('Hisense', 'VIDAA (A/U, Brasil e Europa)', 'vidaa', true),
  m('Hisense', 'Google TV (A/U em alguns países)', 'google_tv', true),
  m('Hisense', 'Android TV (2019–2021)', 'android_tv'),
  m('Hisense', 'Roku TV (EUA)', 'roku'),
  m('Hisense', 'Fire TV', 'fire_os'),
  // Sony
  m('Sony', 'Bravia 2021 em diante', 'google_tv', false, ['bravia']),
  m('Sony', 'Bravia 2015–2020', 'android_tv', false, ['bravia']),
  // Philips
  m('Philips', 'Ambilight Google TV', 'google_tv'),
  m('Philips', 'Ambilight Android TV (até 2022)', 'android_tv'),
  m('Philips', 'Titan OS', 'titan'),
  m('Philips', 'Roku TV (EUA)', 'roku'),
  m('Philips', 'Saphi', 'other'),
  // Samsung
  m('Samsung', 'Crystal UHD', 'tizen'),
  m('Samsung', 'QLED', 'tizen'),
  m('Samsung', 'Neo QLED', 'tizen'),
  m('Samsung', 'OLED', 'tizen'),
  m('Samsung', 'The Frame', 'tizen'),
  // LG
  m('LG', 'UHD', 'webos'),
  m('LG', 'NanoCell', 'webos'),
  m('LG', 'QNED', 'webos'),
  m('LG', 'OLED evo', 'webos'),
  // Panasonic
  m('Panasonic', 'Fire TV (2024 em diante)', 'fire_os'),
  m('Panasonic', 'My Home Screen (2016–2023)', 'other'),
  m('Panasonic', 'Android TV (alguns 2021–2022)', 'android_tv', true),
  // Sharp
  m('Sharp', 'Aquos Google TV', 'google_tv', false, ['aquos']),
  m('Sharp', 'Aquos Android TV', 'android_tv', false, ['aquos']),
  m('Sharp', 'Roku TV (EUA)', 'roku'),
  // Toshiba
  m('Toshiba', 'Fire TV Edition', 'fire_os'),
  m('Toshiba', 'VIDAA', 'vidaa'),
  m('Toshiba', 'Android TV (Semp Toshiba)', 'android_tv', true),
  m('Toshiba', 'Google TV', 'google_tv', true),
  // Outras marcas com Android TV / Google TV
  m('Motorola', 'Smart TV', 'android_tv', true),
  m('Nokia', 'Smart TV', 'android_tv'),
  m('OnePlus', 'TV Y / U', 'android_tv'),
  m('Realme', 'Smart TV', 'android_tv', true),
  m('Vu', 'Google TV', 'google_tv'),
  m('Skyworth', 'Google TV', 'google_tv'),
  m('Skyworth', 'Android TV', 'android_tv'),
  m('Haier', 'Google TV', 'google_tv'),
  m('Haier', 'Android TV', 'android_tv'),
  m('Thomson', 'Google TV', 'google_tv'),
  m('Kivi', 'Google TV', 'google_tv'),
  m('Grundig', 'Google TV', 'google_tv', true),
  m('Metz', 'Android TV', 'android_tv', true),
  m('Konka', 'Smart TV', 'android_tv', true),
  m('Telefunken', 'Smart TV', 'android_tv', true),
  m('JVC', 'Smart TV', 'android_tv', true),
  m('Blaupunkt', 'Smart TV', 'android_tv', true),
  m('Polaroid', 'Smart TV', 'android_tv', true),
  m('Infinix', 'Smart TV', 'android_tv', true),
  m('Lenovo', 'Smart TV', 'android_tv', true),
  m('Medion', 'Smart TV', 'android_tv', true),
  m('Funai', 'Smart TV (Japão)', 'android_tv', true),
  m('Hitachi', 'Smart TV', 'android_tv', true),
  m('Akai', 'Smart TV', 'android_tv', true),
  m('Sansui', 'Smart TV', 'android_tv', true),
  m('Daewoo', 'Smart TV', 'android_tv', true),
  m('Vestel', 'Smart TV', 'android_tv', true),
  // Brasil
  m('Philco', 'Android TV', 'android_tv'),
  m('Philco', 'Roku TV', 'roku'),
  m('AOC', 'Roku TV', 'roku'),
  m('AOC', 'Google TV', 'google_tv', true),
  m('Multilaser', 'Smart TV', 'android_tv', true),
  m('Britânia', 'Smart TV', 'android_tv', true, ['britania']),
  m('HQ', 'Smart TV', 'android_tv', true),
  m('Panavox', 'Smart TV', 'android_tv', true),
  m('Aiwa', 'Smart TV', 'google_tv', true),
  // EUA
  m('Vizio', 'SmartCast', 'other'),
  m('Insignia', 'Fire TV', 'fire_os'),
  m('Insignia', 'Roku TV', 'roku'),
  m('Westinghouse', 'Smart TV', 'roku', true),
  m('onn.', 'Roku TV', 'roku', false, ['onn']),
  m('onn.', 'Google TV 4K (aparelho)', 'google_tv', false, ['onn']),
  // Aparelhos que transformam qualquer TV
  m('Amazon', 'Fire TV Omni', 'fire_os', false, ['fire tv']),
  m('Amazon', 'Fire TV Stick 4K', 'fire_os', false, ['fire stick', 'fire tv stick']),
  m('Roku', 'Roku Pro Series (TV)', 'roku'),
  m('Roku', 'Streaming Stick', 'roku'),
  m('Google', 'Chromecast com Google TV', 'google_tv', false, ['chromecast']),
  m('Google', 'Google TV Streamer', 'google_tv'),
  m('Nvidia', 'Shield TV', 'android_tv', false, ['shield']),
  // Premium
  m('Loewe', 'Smart TV (os7)', 'other'),
  m('Bang & Olufsen', 'Beovision', 'other', true, ['b&o', 'bang olufsen']),
];

/** Sistemas em que dá para instalar a tela limpa como app (APK). */
export const LAUNCHER_OS: ReadonlySet<TvOs> = new Set<TvOs>(['google_tv', 'android_tv']);

export const TV_OS_LABEL: Record<TvOs, string> = {
  google_tv: 'Google TV',
  android_tv: 'Android TV',
  fire_os: 'Fire OS',
  tizen: 'Tizen',
  webos: 'webOS',
  vidaa: 'VIDAA',
  roku: 'Roku OS',
  titan: 'Titan OS',
  other: 'sistema próprio da marca',
};

/** Caminho curto por sistema (o agente transforma em passo a passo no idioma do cliente). */
export const TV_OS_STEPS: Record<TvOs, string> = {
  google_tv: 'confira em Configurações > Sobre; instale o APK da tela limpa (por um app instalador de APK ou ADB pela rede, com "fontes desconhecidas" só para esse app); se a TV não oferecer trocar a tela inicial, a tela limpa abre por um atalho do controle; desfazer: Configurações > Apps > desinstalar',
  android_tv: 'confira em Configurações > Sobre; instale o APK da tela limpa (app instalador de APK ou ADB pela rede); ao apertar Home, escolha a tela limpa como padrão; desfazer: Configurações > Apps > desinstalar ou limpar o padrão',
  fire_os: 'o Fire OS não deixa trocar a tela inicial; dá para instalar a tela limpa como app (ativar apps de fontes desconhecidas só para o instalador) e abrir pelo menu',
  tizen: 'não aceita trocar a tela inicial nem APK; ofereça a tela limpa como página web aberta no navegador da TV (salva como favorita)',
  webos: 'não aceita trocar a tela inicial nem APK; ofereça a tela limpa como página web no navegador da TV (fixar na barra de apps quando a TV deixar)',
  vidaa: 'não aceita trocar a tela inicial nem APK; ofereça a tela limpa como página web no navegador da TV',
  roku: 'não aceita trocar a tela inicial nem APK e quase não tem navegador; diga com honestidade que não dá e ofereça um aparelho Google TV ligado na TV',
  titan: 'não aceita trocar a tela inicial nem APK; ofereça a tela limpa como página web no navegador da TV',
  other: 'sistema fechado: a tela inicial não troca; ofereça a tela limpa como página web no navegador da TV, se houver',
};
