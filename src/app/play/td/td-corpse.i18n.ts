/**
 * td-corpse.i18n.ts: the corpse window's words (td-corpse.ts), EN + ES. Lazy: registered by the play view.
 */
export const CORPSE_I18N: Readonly<Record<string, { en: string; es: string }>> = {
  'corpse.title': { en: 'Remains of {{name}}', es: 'Restos de {{name}}' },
  'corpse.fresh': { en: 'Fresh', es: 'Reciente' },
  'corpse.rotting': { en: 'Rotting', es: 'Podrido' },
  'corpse.bones': { en: 'Bones', es: 'Huesos' },
  'corpse.take': { en: 'Take', es: 'Tomar' },
  'corpse.takeAll': { en: 'Take all', es: 'Tomar todo' },
  'corpse.empty': { en: 'Nothing left to take.', es: 'No queda nada que tomar.' },
  'corpse.close': { en: 'Close', es: 'Cerrar' },
  'corpse.full': { en: 'Your inventory is full.', es: 'Tu inventario esta lleno.' },
};
