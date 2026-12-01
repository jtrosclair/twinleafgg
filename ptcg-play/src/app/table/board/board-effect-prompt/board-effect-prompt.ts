import { DropTarget } from '@ng-dnd/core';
import { Observable } from 'rxjs';
import {
  CardTarget, DiscardEnergyPrompt, EnergyType, PlayerType, Prompt, PutDamagePrompt, RemoveDamagePrompt, SlotType
} from 'ptcg-server';

export type BoardEffectPrompt = RemoveDamagePrompt | PutDamagePrompt | DiscardEnergyPrompt;

export const DamageCounterType = 'BOARD_DAMAGE_COUNTER';

export interface DamageCounterDrag {
  slot: number;
  amount: number;
  prompt: PutDamagePrompt | RemoveDamagePrompt;
}

export interface BoardEffectTarget {
  selectable: boolean;
  selected: boolean;
  delta: number;
  dropTarget?: DropTarget<DamageCounterDrag>;
  over?: Observable<boolean>;
}

export function sameTarget(a: CardTarget | undefined, b: CardTarget): boolean {
  return a?.player === b.player && a.slot === b.slot && a.index === b.index;
}

export function getBoardEffectPrompt(prompt?: Prompt<unknown>): BoardEffectPrompt | undefined {
  if (prompt instanceof RemoveDamagePrompt
    && prompt.playerType === PlayerType.ANY && !prompt.options.allowCancel
    && prompt.options.min === 1 && prompt.options.max === 3
    && prompt.options.singleSourceTarget && prompt.options.sameTarget
    && prompt.options.blockedFrom.some(target => target.player === PlayerType.TOP_PLAYER)
    && prompt.options.blockedTo.some(target => target.player === PlayerType.BOTTOM_PLAYER)) {
    return prompt;
  }
  if (prompt instanceof PutDamagePrompt
    && prompt.playerType === PlayerType.TOP_PLAYER && prompt.slots.length === 1 && prompt.slots[0] === SlotType.BENCH
    && prompt.damage === 60 && !prompt.options.allowCancel && !prompt.options.allowPlacePartialDamage
    && prompt.options.damageMultiple === 10) {
    return prompt;
  }
  if (prompt instanceof DiscardEnergyPrompt
    && prompt.playerType === PlayerType.BOTTOM_PLAYER && prompt.slots.includes(SlotType.ACTIVE)
    && prompt.slots.includes(SlotType.BENCH) && prompt.options.min === 0 && !prompt.options.allowCancel
    && 'energyType' in prompt.filter && prompt.filter.energyType === EnergyType.BASIC) {
    return prompt;
  }
  return undefined;
}

// Keep a 10-point token available by splitting the largest remaining group.
export function spendDamageCounter(bank: readonly number[], slot: number): number[] {
  const remaining = [...bank];
  remaining[slot] = 0;
  const largest = Math.max(...remaining);
  if (!remaining.includes(10) && largest >= 20) {
    remaining[remaining.indexOf(largest)] -= 10;
    remaining[slot] = 10;
  }
  return remaining;
}

export function damageCounterBank(damage: number): number[] {
  const first = Math.min(10, damage);
  const second = Math.min(20, damage - first);
  return [first, second, damage - first - second];
}
