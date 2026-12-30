/**
 * home.i18n.ts — the home page's own words, Spanish first (the owner streams in Spanish), with English behind the
 * button in the top bar. Lazy: only the home chunk loads it. The app pages (`/apps/<id>`) stay in English.
 */
export type HomeLang = 'es' | 'en';

const ES = {
  other: 'EN', otherLabel: 'Switch to English',
  nav: 'Secciones', videos: 'Vídeos', apps: 'Apps y juegos', follow: 'Sígueme',
  title: '¿Otra ronda?',
  lead: 'Hacemos directos de Valorant, League of Legends y RuneScape en Twitch. Y entre directo y directo, salen juegos y apps.',
  live: 'En directo ahora', liveText: 'Entra, el chat está abierto.', liveCta: 'Ver en Twitch',
  off: 'Ahora no estoy en directo', unknown: 'Directo casi cada día', offText: 'Sígueme y Twitch te avisa cuando empiece.', offCta: 'Seguir en Twitch',
  duo: 'Quiénes somos', himText: 'Juega, se pica y construye las apps.', her: 'La M', herText: 'Siempre en el directo. Siempre tramando algo.',
  him: 'Personaje calvo con barba, cuernos y auriculares morados', herAlt: 'Personaje con gafas, melena oscura, cuernos y auriculares rosas',
  videosTitle: 'Recién salido del directo', videosSub: 'El último resumen y los mejores clips. YouTube solo se carga cuando le das al play.',
  recap: 'Resumen', clip: 'Clip', play: 'Ver', close: 'Cerrar vídeo',
  appsTitle: 'Apps y juegos que hago',
  followTitle: 'Vente al próximo directo',
  twitch: 'Los directos, con chat en español.', youtube: 'Resúmenes y clips del día.', tiktok: 'Los momentos más cortos.',
  newTab: '(se abre en otra pestaña)',
};

const EN: typeof ES = {
  other: 'ES', otherLabel: 'Cambiar a español',
  nav: 'Sections', videos: 'Videos', apps: 'Apps and games', follow: 'Follow',
  title: 'One more round?',
  lead: 'We stream Valorant, League of Legends and RuneScape on Twitch. Between streams, games and apps get made.',
  live: 'Live now', liveText: 'Come in, the chat is open.', liveCta: 'Watch on Twitch',
  off: 'Not live right now', unknown: 'Live almost every day', offText: 'Follow me and Twitch will tell you when I start.', offCta: 'Follow on Twitch',
  duo: 'Who we are', himText: 'Plays, tilts and builds the apps.', her: 'La M', herText: 'Always on stream. Always plotting something.',
  him: 'Bald, bearded character with horns and purple headphones', herAlt: 'Character with glasses, long dark hair, horns and pink headphones',
  videosTitle: 'Fresh from the stream', videosSub: 'The latest recap and the best clips. YouTube only loads when you press play.',
  recap: 'Recap', clip: 'Clip', play: 'Watch', close: 'Close video',
  appsTitle: 'Apps and games I make',
  followTitle: 'Come to the next stream',
  twitch: 'The live streams, chat in Spanish.', youtube: 'Daily recaps and clips.', tiktok: 'The shortest moments.',
  newTab: '(opens in a new tab)',
};

export const HOME_TEXT: Record<HomeLang, typeof ES> = { es: ES, en: EN };

/** Spanish pitch and button per project. A project without an entry shows its English copy from projects.data.ts. */
export const PROJECTS_ES: Record<string, { pitch: string; cta: string }> = {
  'eclipse-realms': { pitch: 'Un RPG online en pixel art con mazmorras oscuras y botín.', cta: 'Jugar gratis' },
  warfare: { pitch: 'Zona de guerra con incursiones, noches de zombis y tu propia base.', cta: 'Jugar gratis' },
  decanter: { pitch: 'Juegos de Windows en tu Mac, desde una biblioteca tipo tienda.', cta: 'Descargar para Mac' },
  cronta: { pitch: 'Control horario para tiendas pequeñas: fichar, turnos y nóminas.', cta: 'Abrir Cronta' },
  carnet: { pitch: 'Aprueba el teórico del permiso B. Gratis y sin anuncios.', cta: 'Abrir la app' },
};
