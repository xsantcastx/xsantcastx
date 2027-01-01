import { DELVE_MISSIONS } from '../npc/delve-missions.model';
import { ALL_QUESTS } from './quest.model';
import { QUEST_NAMES_I18N } from './quest-names.i18n';

describe('quest names', () => {
  it('has every quest and Delve mission in both languages, and its English is the model\'s own line', () => {
    const rows = [
      ...ALL_QUESTS.map(q => [`quests.q.${q.id}`, q.title, q.description]),
      ...DELVE_MISSIONS.map(m => [`quests.m.${m.id}`, m.title, m.brief]),
    ];
    for (const [key, title, line] of rows) {
      expect(QUEST_NAMES_I18N[`${key}.t`]?.en).withContext(key).toBe(title);
      expect(QUEST_NAMES_I18N[`${key}.d`]?.en).withContext(key).toBe(line);
      expect(QUEST_NAMES_I18N[`${key}.t`]?.es).withContext(key).toBeTruthy();
      expect(QUEST_NAMES_I18N[`${key}.d`]?.es).withContext(key).toBeTruthy();
    }
    expect(Object.keys(QUEST_NAMES_I18N).length).toBe(rows.length * 2);
  });
});
