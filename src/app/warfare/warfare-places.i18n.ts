/** The words for the places of the one world (sim/places.ts): the gates in Haven, the way there and the way home. */
export const WARFARE_PLACES_I18N: Readonly<Record<string, { en: string; es: string }>> = {
  'warfare.place.war': { en: 'Haven', es: 'Haven' },
  'warfare.place.raid': { en: 'The Raid', es: 'La Incursión' },
  'warfare.place.siege': { en: 'The Long Night', es: 'La noche larga' },
  'warfare.place.battle': { en: 'The Front', es: 'El Frente' },
  'warfare.place.base': { en: 'Your Base', es: 'Tu base' },
  'warfare.place.raid.does': { en: 'Fill your bag and get out in 5 minutes', es: 'Llena la mochila y sal en 5 minutos' },
  'warfare.place.siege.does': { en: 'Hold out against the zombies until dawn', es: 'Aguanta contra los zombis hasta el amanecer' },
  'warfare.place.battle.does': { en: 'Take the zones: humans, hive and robots', es: 'Toma las zonas: humanos, colmena y robots' },
  'warfare.place.base.does': { en: 'Build it up and raid your neighbours', es: 'Constrúyela y ataca a tus vecinos' },
  // The guide's one line about each gate you have never been through (client/guide.ts); `n` is the most it pays (sim/trip.ts).
  'warfare.next.raid': { en: 'Go on the Raid: loot to sell for Scrap. With the free kit you lose nothing', es: 'Ve a la Incursión: botín para vender. Con el equipo gratis no pierdes nada' },
  'warfare.next.base': { en: 'Go to Your Base: build it, and it makes salvage even while you are away', es: 'Ve a tu base: constrúyela y da chatarra aunque no estés' },
  'warfare.next.siege': { en: 'Go to the Long Night: live until dawn for up to {{n}} Scrap. You lose nothing', es: 'Ve a la noche larga: aguanta hasta el amanecer y gana hasta {{n}} de chatarra. No pierdes nada' },
  'warfare.next.battle': { en: 'Go to the Front: take zones with your team for up to {{n}} Scrap. You lose nothing', es: 'Ve al Frente: toma zonas con tu equipo y gana hasta {{n}} de chatarra. No pierdes nada' },
  'warfare.place.go': { en: 'Go to {{place}}', es: 'Ir a {{place}}' },
  'warfare.place.going': { en: 'On the way to {{place}}…', es: 'De camino a {{place}}…' },
  'warfare.place.home': { en: 'Back to Haven', es: 'Volver a Haven' },
};
