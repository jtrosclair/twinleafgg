import { TranslateService } from '@ngx-translate/core';
import { GameMessage, SpecialCondition } from 'ptcg-server';

type Translations = Pick<TranslateService, 'instant'>;
const legacyOptionKeys = new Map([
  ['Rock', GameMessage.ROCK],
  ['Paper', GameMessage.PAPER],
  ['Scissors', GameMessage.SCISSORS]
]);

export function gameOptionLabel(translate: Translations, value: string, message?: string): string {
  const key = value.startsWith('GAME_MESSAGES.') ? value : 'GAME_MESSAGES.' + (legacyOptionKeys.get(value) ?? value);
  const label = translate.instant(key);
  if (label !== key) return label;

  // Some older card scripts supply a status name or its numeric enum value.
  const condition = /^\d+$/.test(value) && message === GameMessage.CHOOSE_SPECIAL_CONDITION
    ? SpecialCondition[Number(value)] : value.toUpperCase();
  const conditionKey = 'GAME_MESSAGES.SPECIAL_CONDITION_' + condition;
  const conditionLabel = translate.instant(conditionKey);
  if (conditionLabel !== conditionKey) return conditionLabel;

  const draw = /^Draw (\d+) card\(s\)$/.exec(value);
  if (draw) {
    const count = Number(draw[1]);
    return translate.instant(count === 1 ? 'PROMPT_DRAW_ONE_OPTION' : 'PROMPT_DRAW_CARDS_OPTION', { count });
  }
  const prizes = /^Flip (\d+) prize card\(s\)$/.exec(value);
  if (prizes) {
    const count = Number(prizes[1]);
    return translate.instant(count === 1 ? 'PROMPT_FLIP_PRIZE_OPTION' : 'PROMPT_FLIP_PRIZES_OPTION', { count });
  }

  // These labels combine a printed card or Ability name with a board location.
  if (message === GameMessage.CHOOSE_ENERGY_ATTACHMENT_EFFECT) {
    return value.replace(/ · (Opponent's )?(Active|Bench (\d+))(?= · |$)/, (_, opponent, slot, number) => {
      const token = 'PROMPT_' + (opponent ? 'OPPONENT_' : '') + (slot === 'Active' ? 'ACTIVE_SLOT' : 'BENCH_SLOT');
      return ' · ' + translate.instant(token, { number });
    });
  }

  const phrases = translate.instant('GAME_OPTIONS');
  if (message === GameMessage.CHOOSE_KNOCK_OUT_EFFECT) {
    return value.replace(/^(.+?)( \(.+\))?$/, (_, name, location = '') => {
      const localized = typeof phrases?.[name] === 'string' ? phrases[name] : name;
      return localized + location.replace(/, Active\)$/, ', ' + translate.instant('PROMPT_ACTIVE_SLOT') + ')');
    });
  }

  return typeof phrases?.[value] === 'string' ? phrases[value] : translate.instant(value);
}

export function gameActionError(translate: Translations, message: string): string {
  const key = 'GAME_MESSAGES.' + message;
  const label = translate.instant(key);
  return label === key ? translate.instant('ERROR_UNKNOWN') : label;
}
