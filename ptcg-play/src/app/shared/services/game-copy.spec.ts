import * as fs from 'fs';
import * as path from 'path';
import { GameLog, GameMessage } from 'ptcg-server';

import { gameActionError, gameOptionLabel } from './game-copy';

const root = path.resolve(__dirname, '../../../assets/i18n');
const locales = ['en', 'fr', 'jp'];
const read = (locale: string) => JSON.parse(fs.readFileSync(path.join(root, locale + '.json'), 'utf8'));
const placeholders = (copy: string): string[] =>
  Array.from(copy.matchAll(/{{\s*([\w.]+)\s*}}/g), match => match[1]).sort();

describe('Simulator game copy', () => {
  const en = read('en');
  for (const locale of locales) {
    for (const [namespace, keys] of [
      ['GAME_MESSAGES', Object.values(GameMessage)],
      ['GAME_LOGS', Object.values(GameLog)],
    ] as const) {
      it('defines every ' + namespace + ' entry in ' + locale, () => {
        const translations = read(locale)[namespace];
        for (const key of new Set(keys)) {
          expect(typeof translations?.[key]).withContext(key).toBe('string');
          expect(translations?.[key]?.trim()).withContext(key).toBeTruthy();
          if (translations?.[key]) {
            expect(placeholders(translations[key])).withContext(key).toEqual(placeholders(en[namespace][key]));
          }
        }
      });
    }
  }

  it('resolves game IDs and qualified keys while retaining literal card options', () => {
    const labels = { 'GAME_MESSAGES.HEADS': 'Face', 'GAME_MESSAGES.ROCK': 'Pierre' };
    const translate = { instant: (key: string) => labels[key] ?? key };
    expect(gameOptionLabel(translate, GameMessage.ROCK)).toBe('Pierre');
    expect(gameOptionLabel(translate, 'GAME_MESSAGES.HEADS')).toBe('Face');
    expect(gameOptionLabel(translate, 'Discard a card.')).toBe('Discard a card.');
  });

  it('defines all printed choices in each shipped language', () => {
    for (const locale of locales) {
      const choices = read(locale).GAME_OPTIONS;
      expect(Object.keys(choices).sort()).toEqual(Object.keys(en.GAME_OPTIONS).sort());
      expect(Object.values(choices).every(value => typeof value === 'string' && value.trim())).toBeTrue();
    }
  });

  it('localizes legacy choice text, numerical statuses and counts', () => {
    const fr = read('fr');
    const translate = {
      instant(key: string, params: { count?: number } = {}) {
        const value = key.startsWith('GAME_MESSAGES.') ? fr.GAME_MESSAGES[key.split('.')[1]] : fr[key];
        return typeof value === 'string' ? value.replace('{{count}}', String(params.count)) : value ?? key;
      }
    };
    expect(gameOptionLabel(translate, 'Scissors')).toBe('Ciseaux');
    expect(gameOptionLabel(translate, 'Discard Pile')).toBe('Pile de défausse');
    expect(gameOptionLabel(translate, '2', GameMessage.CHOOSE_SPECIAL_CONDITION)).toBe('Endormi');
    expect(gameOptionLabel(translate, 'Draw 1 card(s)')).toBe('Piocher 1 carte');
    expect(gameOptionLabel(translate, 'Draw 3 card(s)')).toBe('Piocher 3 cartes');
    expect(gameOptionLabel(translate, 'Thunder Fang (Luxray, Active)', GameMessage.CHOOSE_KNOCK_OUT_EFFECT)).toBe('Thunder Fang (Luxray, Actif)');
  });

  it('does not display an untranslated action error', () => {
    const labels = { 'GAME_MESSAGES.NOT_ENOUGH_ENERGY': 'Attach more Energy.', ERROR_UNKNOWN: 'Try again.' };
    const translate = { instant: (key: string) => labels[key] ?? key };
    expect(gameActionError(translate, GameMessage.NOT_ENOUGH_ENERGY)).toBe('Attach more Energy.');
    expect(gameActionError(translate, 'internal exception')).toBe('Try again.');
  });
});
