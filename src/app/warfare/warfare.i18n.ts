/**
 * XsantcastX Warfare: player-facing strings, EN + ES. Lazy: registered by the Warfare route only.
 */
export const WARFARE_I18N: Readonly<Record<string, { en: string; es: string }>> = {
  'warfare.title': { en: 'XsantcastX Warfare', es: 'XsantcastX Warfare' },
  'warfare.loading': { en: 'Dropping into Ashfall…', es: 'Entrando en Ashfall…' },
  'warfare.canvasLabel': { en: 'The Ashfall war zone', es: 'La zona de guerra de Ashfall' },
  'warfare.you': { en: 'You', es: 'Tú' },

  'warfare.zone.haven': { en: 'Haven · safe zone', es: 'Haven · zona segura' },
  'warfare.zone.outpost': { en: 'Outpost {{name}} · safe zone', es: 'Puesto {{name}} · zona segura' },
  'warfare.zone.heat': { en: 'War zone · Heat {{n}}', es: 'Zona de guerra · Calor {{n}}' },
  'warfare.outpost.north': { en: 'North', es: 'Norte' },
  'warfare.outpost.east': { en: 'East', es: 'Este' },
  'warfare.outpost.west': { en: 'West', es: 'Oeste' },
  'warfare.outpost.closing': { en: 'Outpost {{name}} stops being safe in {{time}}. Next safe outpost: {{next}}', es: 'El puesto {{name}} deja de ser seguro en {{time}}. Próximo puesto seguro: {{next}}' },
  'warfare.outpost.safeNow': { en: 'Safe outpost: {{name}} · rotates in {{time}}', es: 'Puesto seguro: {{name}} · rota en {{time}}' },
  'warfare.tagged': { en: 'In combat: safe zones are closed to you for {{s}} s', es: 'En combate: las zonas seguras están cerradas para ti {{s}} s' },
  'warfare.shield': { en: 'Spawn shield', es: 'Escudo de salida' },
  'warfare.noFire': { en: 'No firing in safe zones', es: 'No se dispara en zonas seguras' },

  'warfare.kills.life': { en: 'Kills this life: {{n}}', es: 'Bajas en esta vida: {{n}}' },
  'warfare.kills.today': { en: 'Today: {{p}} players · {{z}} zombies', es: 'Hoy: {{p}} jugadores · {{z}} zombis' },
  'warfare.reloading': { en: 'Reloading…', es: 'Recargando…' },
  'warfare.gun.ridgeback': { en: 'Ridgeback rifle', es: 'Rifle Ridgeback' },
  'warfare.gun.warden': { en: 'Warden pistol', es: 'Pistola Warden' },
  'warfare.gunRecord': { en: '{{tier}} · {{kp}} KP · {{k}} kills · {{o}} owners', es: '{{tier}} · {{kp}} PB · {{k}} bajas · {{o}} dueños' },
  'warfare.gunTier.fresh': { en: 'Fresh', es: 'Nueva' },
  'warfare.gunTier.blooded': { en: 'Blooded', es: 'Ensangrentada' },
  'warfare.gunTier.veteran': { en: 'Veteran', es: 'Veterana' },
  'warfare.gunTier.elite': { en: 'Elite', es: 'Élite' },
  'warfare.gunTier.champion': { en: 'Champion', es: 'Campeona' },
  'warfare.gunTier.legend': { en: 'Legend', es: 'Leyenda' },

  'warfare.dead.by': { en: 'Killed by {{name}}', es: 'Te ha matado {{name}}' },
  'warfare.dead.zombie': { en: 'The dead got you', es: 'Te atraparon los muertos' },
  'warfare.dead.respawn': { en: 'Back in Haven in {{s}}', es: 'De vuelta en Haven en {{s}}' },

  'warfare.btn.menu': { en: 'Menu', es: 'Menú' },
  'warfare.btn.reload': { en: 'Reload', es: 'Recargar' },
  'warfare.btn.swap': { en: 'Swap gun', es: 'Cambiar arma' },

  'warfare.menu.title': { en: 'XsantcastX Warfare', es: 'XsantcastX Warfare' },
  'warfare.menu.resume': { en: 'Back to the fight', es: 'Volver al combate' },
  'warfare.menu.library': { en: 'Games library', es: 'Biblioteca de juegos' },
  'warfare.menu.controls': { en: 'Controls', es: 'Controles' },
  'warfare.menu.keys': { en: 'WASD move · mouse aim · click fire · R reload · 1/2 or Q swap gun · Esc menu', es: 'WASD moverse · ratón apuntar · clic disparar · R recargar · 1/2 o Q cambiar arma · Esc menú' },
  'warfare.menu.touch': { en: 'Left thumb moves. Right thumb aims and fires while held.', es: 'El pulgar izquierdo mueve. El derecho apunta y dispara mientras lo mantienes.' },
  'warfare.menu.running': { en: 'The fight keeps going while this is open, so open it in a safe zone.', es: 'El combate sigue mientras esto está abierto, así que ábrelo en una zona segura.' },
  'warfare.menu.rules': { en: 'Haven, in the centre, is always safe. One of the three outer Outposts is safe too, and which one rotates every hour. Shoot or get shot and safe zones close to you for 10 seconds.', es: 'Haven, en el centro, siempre es seguro. Uno de los tres puestos exteriores también lo es, y cuál rota cada hora. Si disparas o te disparan, las zonas seguras se te cierran 10 segundos.' },
  'warfare.menu.early': { en: 'Early build: this front runs on your device with stand-in soldiers until the live servers open. Locker, skins and Scrap come next.', es: 'Versión temprana: este frente se ejecuta en tu dispositivo con soldados de relleno hasta que abran los servidores. Taquilla, aspectos y Chatarra llegan después.' },
};
