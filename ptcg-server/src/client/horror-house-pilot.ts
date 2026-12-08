import { Action } from '../game/store/actions/action';
import { AttackAction, PassTurnAction, RetreatAction } from '../game/store/actions/game-actions';
import { PlayerType, PlayCardAction, SlotType } from '../game/store/actions/play-card-action';
import { EnergyCard } from '../game/store/card/energy-card';
import { CheckProvidedEnergyEffect } from '../game/store/effects/check-effects';
import { StateUtils } from '../game/store/state-utils';
import { Store } from '../game/store/store';
import { SimpleTactic } from '../simple-bot/simple-tactics/simple-tactics';

export interface HorrorHousePilot {
  openingTurn: number;
  lockedReply: 'retreat' | 'hold';
}

/** Reevaluate after each real action and resolved prompt, including opponent promotions. */
export function horrorHouseReply(store: Store, pilot: HorrorHousePilot, tactics: SimpleTactic[]): Action {
  const state = store.state;
  const rival = state.players[1];
  const active = rival.active.getPokemonCard()!;
  const activeTarget = { player: PlayerType.BOTTOM_PLAYER, slot: SlotType.ACTIVE, index: 0 };
  const attacks = store.getPokemonActions(rival.id, activeTarget, active.attacks.map(a => a.name), []).attacks;
  if (attacks.length) {
    return new AttackAction(rival.id, attacks.includes('Flying Flip') ? 'Flying Flip' : attacks[0]);
  }

  const benchIndex = (name: string) => rival.bench.findIndex(slot => slot.getPokemonCard()?.name === name);
  const locked = rival.marker.hasMarker('CANT_PLAY_CARDS_FROM_HAND_MARKER');
  const kokoIndex = benchIndex('Tapu Koko');
  const koko = active.name === 'Tapu Koko' ? rival.active : rival.bench[kokoIndex];
  if (koko) {
    const energy = new CheckProvidedEnergyEffect(rival, koko);
    store.reduceEffect(state, energy);
    const flip = koko.getPokemonCard()!.attacks.find(a => a.name === 'Flying Flip')!;
    if (!StateUtils.checkEnoughEnergy(energy.energyMap, flip.cost) && !locked) {
      // The rival knows its own hand. Check the attachment using the same rules as a human play.
      for (const [index, card] of rival.hand.cards.entries()) {
        if (!(card instanceof EnergyCard)) continue;
        const target = store.getHandPlayTargets(rival.id, index).find(t => koko === rival.active
          ? t.slot === SlotType.ACTIVE : t.slot === SlotType.BENCH && t.index === kokoIndex);
        if (target) return new PlayCardAction(rival.id, index, target);
      }
    } else if (koko !== rival.active && StateUtils.checkEnoughEnergy(energy.energyMap, flip.cost)
        && store.canStartRetreat(rival.id)) {
      return new RetreatAction(rival.id, kokoIndex);
    }
  }

  if (locked) {
    const lele = benchIndex('Tapu Lele');
    if (pilot.lockedReply === 'retreat' && active.name === 'Tapu Koko' && lele >= 0 && store.canStartRetreat(rival.id)) {
      return new RetreatAction(rival.id, lele);
    }
    // Preserving Lele Active is the defensive line. Under Horror House no hand play is allowed.
    return new PassTurnAction(rival.id);
  }

  // A missed retreat does not suppress the rival's normal play when its hand is unlocked.
  for (const tactic of tactics) {
    const action = tactic.useTactic(state, rival);
    if (!action) continue;
    if (action instanceof PlayCardAction && !store.getHandPlayTargets(rival.id, action.handIndex)
      .some(t => t.player === action.target.player && t.slot === action.target.slot && t.index === action.target.index)) continue;
    return action;
  }
  return new PassTurnAction(rival.id);
}
