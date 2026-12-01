import { Card, EnergyCard, PokemonCard, TrainerCard } from 'ptcg-server';

const effects = new WeakMap<Function, number>();
let nextEffectId = 0;

function effectId(effect: Function | undefined): number | undefined {
  if (!effect) { return undefined; }
  if (!effects.has(effect)) { effects.set(effect, ++nextEffectId); }
  return effects.get(effect);
}

/** Ignore print and artwork metadata while preserving differences in rules and effects. */
export function cardCopyKey(card: Card): string {
  const pokemon = card as PokemonCard;
  const trainer = card as TrainerCard;
  const energy = card as EnergyCard;
  return JSON.stringify([
    card.superType, card.name, card.tags.filter(tag => tag !== 'Holo'),
    pokemon.cardType, pokemon.additionalCardTypes, pokemon.pokemonType, pokemon.stage, pokemon.hp,
    pokemon.evolvesFrom, pokemon.evolvesTo, pokemon.evolvesFromBase, pokemon.evolvesToStage,
    card.retreat, pokemon.weakness, pokemon.resistance, card.attacks, card.powers,
    trainer.trainerType, trainer.text, trainer.firstTurn, trainer.putIntoPlay,
    energy.energyType, energy.provides, energy.blendedEnergies, energy.blendedEnergyCount,
    effectId(card.reduceEffect), effectId(card.canPlay)
  ], (_key, value) => typeof value === 'function' ? value.toString() : value);
}
