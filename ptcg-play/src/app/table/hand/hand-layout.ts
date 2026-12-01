import { Card, SuperType, TrainerCard, TrainerType } from 'ptcg-server';
import { cardCopyKey } from '../../shared/cards/card-copy-key';
import { HandItem } from './hand-item.interface';

export interface HandStack extends HandItem {
  key: string;
  copies: HandItem[];
  backingCards: HandItem[];
  playable: boolean;
}

const trainerOrder = [TrainerType.SUPPORTER, TrainerType.ITEM, TrainerType.TOOL, TrainerType.STADIUM];

function compareCards(a: Card, b: Card): number {
  if (a.superType !== b.superType) { return a.superType - b.superType; }
  if (a.superType === SuperType.TRAINER) {
    const order = trainerOrder.indexOf((a as TrainerCard).trainerType)
      - trainerOrder.indexOf((b as TrainerCard).trainerType);
    if (order) { return order; }
  }
  if (a.superType === SuperType.ENERGY && a.energyType !== b.energyType) {
    return a.energyType - b.energyType;
  }
  return a.name.localeCompare(b.name);
}

/** Presentation order never changes the engine's hand indices. */
export function buildHandStacks(items: HandItem[], playableIds: number[], faceDown: boolean): HandStack[] {
  const groups = new Map<string, HandItem[]>();
  const playable = new Set(playableIds);
  items.forEach(item => {
    // Hidden hands must not reveal duplicate counts or category ordering.
    const key = faceDown ? `hidden-${item.index}` : cardCopyKey(item.card);
    if (!groups.has(key)) { groups.set(key, []); }
    groups.get(key).push(item);
  });
  const stacks = Array.from(groups, ([key, copies]) => {
    const front = copies.find(item => playable.has(item.card.id)) || copies[0];
    return {
      ...front, key, copies,
      backingCards: copies.filter(item => item !== front).slice(0, 2).reverse(),
      playable: !faceDown && playable.has(front.card.id)
    };
  });
  return faceDown ? stacks : stacks.sort((a, b) => compareCards(a.card, b.card) || a.index - b.index);
}
