import { Component, HostBinding, Input, OnChanges, OnDestroy } from '@angular/core';
import { DndService, DragSource } from '@ng-dnd/core';
import {
  CardTarget, DamageMap, DiscardEnergyPrompt, DiscardEnergyResultType, EnergyCard, PlayerType,
  PokemonCardList, PutDamagePrompt, RemoveDamagePrompt, SlotType
} from 'ptcg-server';

import { GameService } from '../../../api/services/game.service';
import { LocalGameState } from '../../../shared/session/session.interface';
import {
  BoardEffectPrompt, BoardEffectTarget, DamageCounterDrag, DamageCounterType, damageCounterBank, getBoardEffectPrompt, sameTarget, spendDamageCounter
} from './board-effect-prompt';

interface BoardPokemon {
  target: CardTarget;
  list: PokemonCardList;
  name: string;
  energies: { card: EnergyCard; index: number }[];
  drop?: Pick<BoardEffectTarget, 'dropTarget' | 'over'>;
}

interface CounterPlacement extends DamageMap {
  previousBank: number[];
}

interface EnergyGroup {
  key: string;
  source: BoardPokemon;
  card: EnergyCard;
  indices: number[];
}

@Component({
  selector: 'ptcg-board-effect-prompt',
  templateUrl: './board-effect-prompt.component.html',
  styleUrls: ['./board-effect-prompt.component.scss']
})
export class BoardEffectPromptComponent implements OnChanges, OnDestroy {
  @Input() gameState: LocalGameState;
  @Input() clientId: number;

  public source?: BoardPokemon;
  public destination?: BoardPokemon;
  public counterBank: number[] = [];
  public selectedCounter = -1;
  public attackingPokemon?: PokemonCardList;
  public readonly counterType = DamageCounterType;
  public readonly counters: { slot: number; source: DragSource<DamageCounterDrag> }[];
  public draggingCounter?: number;
  public energyChoices: EnergyGroup[] = [];
  public discardTray: EnergyGroup[] = [];
  public energyPicks: DiscardEnergyResultType = [];

  private prompt?: BoardEffectPrompt;
  private localId?: number;
  private pokemon: BoardPokemon[] = [];
  private placements: CounterPlacement[] = [];
  private submitting = false;
  private ignoreTapUntil = 0;

  constructor(private gameService: GameService, private dnd: DndService) {
    this.counters = [0, 1, 2].map(slot => ({
      slot,
      source: this.dnd.dragSource<DamageCounterDrag>(DamageCounterType, {
        canDrag: () => this.active && !this.submitting && this.counterBank[slot] > 0,
        beginDrag: () => {
          this.draggingCounter = slot;
          return { slot, amount: this.counterBank[slot], prompt: this.prompt as PutDamagePrompt | RemoveDamagePrompt };
        },
        endDrag: () => {
          this.draggingCounter = undefined;
          this.ignoreTapUntil = Date.now() + 250;
        }
      })
    }));
  }

  get pending(): boolean { return !!this.prompt; }
  @HostBinding('class.is-active') get active(): boolean { return this.pending && !this.gameState.promptMinimized; }
  get moving(): boolean { return this.prompt instanceof RemoveDamagePrompt; }
  @HostBinding('class.is-distributing') get distributing(): boolean { return this.prompt instanceof PutDamagePrompt; }
  get discarding(): boolean { return this.prompt instanceof DiscardEnergyPrompt; }
  get remaining(): number { return this.counterBank.reduce((total, amount) => total + amount, 0); }
  get focusedCard(): PokemonCardList | undefined {
    return this.moving ? this.source?.list : this.attackingPokemon;
  }
  get focusAdjustment(): number { return this.moving ? -this.placedDamage : 0; }
  get canUndoPlacement(): boolean { return this.placements.length > 0; }
  private get placedDamage(): number {
    return this.placements.reduce((total, item) => total + item.damage, 0);
  }
  get canAddEnergy(): boolean {
    return this.prompt instanceof DiscardEnergyPrompt && this.energyPicks.length < (this.prompt.options.max ?? Infinity);
  }

  ngOnChanges(): void {
    const game = this.gameState;
    const prompt = !game || game.boardReadOnly || game.deleted ? undefined : getBoardEffectPrompt(
      game.state.prompts.find(item => item.playerId === this.clientId && item.result === undefined)
    );
    if (prompt === this.prompt && game?.localId === this.localId) { return; }

    this.releaseTargets();
    this.localId = game?.localId;
    this.prompt = prompt;
    this.source = this.destination = undefined;
    this.setCounterBank([]);
    this.attackingPokemon = undefined;
    this.draggingCounter = undefined;
    this.ignoreTapUntil = 0;
    this.pokemon = [];
    this.placements = [];
    this.energyChoices = [];
    this.discardTray = [];
    this.energyPicks = [];
    if (!prompt) { return; }

    if (prompt instanceof PutDamagePrompt) {
      this.setCounterBank(damageCounterBank(prompt.damage));
      this.attackingPokemon = game.state.players.find(player => player.id === this.clientId)?.active;
    }
    for (const player of game.state.players) {
      const side = player.id === this.clientId ? PlayerType.BOTTOM_PLAYER : PlayerType.TOP_PLAYER;
      player.forEachPokemon(side, (list, card, target) => {
        if (!prompt.slots.includes(target.slot) || (prompt.playerType !== PlayerType.ANY && prompt.playerType !== side)) { return; }
        const energies = prompt instanceof DiscardEnergyPrompt ? this.eligibleEnergy(prompt, target, list) : [];
        const pokemon: BoardPokemon = { target, list, name: card.name, energies };
        if (side === PlayerType.TOP_PLAYER && !(prompt instanceof DiscardEnergyPrompt)) {
          pokemon.drop = this.createCounterTarget(pokemon, prompt);
        }
        this.pokemon.push(pokemon);
      });
    }
  }

  ngOnDestroy(): void {
    this.releaseTargets();
    this.counters.forEach(counter => counter.source.unsubscribe());
  }

  private releaseTargets(): void {
    this.pokemon.forEach(pokemon => pokemon.drop?.dropTarget.unsubscribe());
  }

  private createCounterTarget(pokemon: BoardPokemon, prompt: DamageCounterDrag['prompt']) {
    const canDrop = (item: DamageCounterDrag) => this.active && !this.submitting && item?.prompt === prompt
      && this.prompt === prompt && this.counterBank[item.slot] === item.amount
      && this.canPlaceDamage(pokemon, item.amount);
    const dropTarget = this.dnd.dropTarget<DamageCounterDrag>(DamageCounterType, {
      canDrop: monitor => canDrop(monitor.getItem()),
      drop: monitor => {
        const item = monitor.getItem();
        if (canDrop(item)) { this.placeDamage(pokemon, item.slot); }
      }
    });
    return { dropTarget, over: dropTarget.listen(monitor => monitor.isOver() && monitor.canDrop()) };
  }

  private eligibleEnergy(prompt: DiscardEnergyPrompt, target: CardTarget, list: PokemonCardList) {
    if (prompt.options.blockedFrom.some(blocked => sameTarget(blocked, target))) { return []; }
    const blocked = prompt.options.blockedMap.find(entry => sameTarget(entry.source, target))?.blocked ?? [];
    // The prompt's blocked map indexes the Energy row. The wire payload indexes the full card list.
    const energies: BoardPokemon['energies'] = [];
    let energyIndex = 0;
    list.cards.forEach((card, index) => {
      if (!(card instanceof EnergyCard)) { return; }
      if (!blocked.includes(energyIndex++) && Object.entries(prompt.filter).every(([key, value]) => card[key] === value)) {
        energies.push({ card, index });
      }
    });
    return energies;
  }

  private capacity(pokemon: BoardPokemon): number {
    if (!(this.prompt instanceof PutDamagePrompt || this.prompt instanceof RemoveDamagePrompt)) { return 0; }
    const limit = this.prompt.maxAllowedDamage.find(entry => sameTarget(entry.target, pokemon.target))?.damage ?? Infinity;
    return limit - pokemon.list.damage;
  }

  private allocated(target: CardTarget): number {
    return this.placements.filter(item => sameTarget(item.target, target)).reduce((total, item) => total + item.damage, 0);
  }

  private canPlaceDamage(pokemon: BoardPokemon, amount: number): boolean {
    const { target } = pokemon;
    if (!(amount > 0) || target.player !== PlayerType.TOP_PLAYER || this.remaining < amount
      || this.capacity(pokemon) - this.allocated(target) < amount) { return false; }
    if (this.prompt instanceof RemoveDamagePrompt) {
      return !!this.source && (!this.destination || this.destination === pokemon)
        && !this.prompt.options.blockedTo.some(blocked => sameTarget(blocked, target));
    }
    return this.prompt instanceof PutDamagePrompt
      && !this.prompt.options.blocked.some(blocked => sameTarget(blocked, target));
  }

  private targetState(pokemon: BoardPokemon): BoardEffectTarget {
    const { target, list, drop } = pokemon;
    const isSource = this.source === pokemon;
    const amount = this.counterBank[this.draggingCounter ?? this.selectedCounter];
    if (this.prompt instanceof RemoveDamagePrompt) {
      const selectable = this.source ? this.canPlaceDamage(pokemon, amount)
        : target.player === PlayerType.BOTTOM_PLAYER && list.damage >= 10
          && !this.prompt.options.blockedFrom.some(blocked => sameTarget(blocked, target));
      const delta = isSource ? -this.placedDamage : this.allocated(target);
      return { selectable, selected: isSource || this.destination === pokemon, delta, ...drop };
    }
    if (this.prompt instanceof PutDamagePrompt) {
      const delta = this.allocated(target);
      return { selectable: this.canPlaceDamage(pokemon, amount), selected: delta > 0, delta, ...drop };
    }
    return { selectable: pokemon.energies.length > 0, selected: isSource, delta: 0 };
  }

  private findPokemon(owner: boolean, slot: SlotType, index: number): BoardPokemon | undefined {
    const player = owner ? PlayerType.BOTTOM_PLAYER : PlayerType.TOP_PLAYER;
    const target = { player, slot, index };
    return this.pokemon.find(item => sameTarget(item.target, target));
  }

  public targetAt(owner: boolean, slot: SlotType, index: number): BoardEffectTarget | undefined {
    if (!this.active) { return undefined; }
    const pokemon = this.findPokemon(owner, slot, index);
    return pokemon && this.targetState(pokemon);
  }

  public choose(owner: boolean, slot: SlotType, index: number): void {
    if (!this.active || this.submitting || this.draggingCounter !== undefined) { return; }
    const pokemon = this.findPokemon(owner, slot, index);
    if (!pokemon || !this.targetState(pokemon).selectable) { return; }
    if (this.distributing || this.moving && this.source) {
      this.placeDamage(pokemon, this.selectedCounter);
    } else {
      this.source = pokemon;
      if (this.moving && this.prompt instanceof RemoveDamagePrompt) {
        const available = Math.min(this.prompt.options.max, Math.floor(pokemon.list.damage / 10));
        this.setCounterBank(damageCounterBank(available * 10));
      }
      if (this.discarding) { this.refreshEnergyChoices(); }
    }
  }

  private setCounterBank(bank: number[]): void {
    this.counterBank = bank;
    if (!bank[this.selectedCounter]) { this.selectedCounter = bank.findIndex(amount => amount > 0); }
  }

  private placeDamage(pokemon: BoardPokemon, slot: number): void {
    if (this.moving) { this.destination = pokemon; }
    this.placements.push({ target: pokemon.target, damage: this.counterBank[slot], previousBank: this.counterBank });
    this.setCounterBank(spendDamageCounter(this.counterBank, slot));
    if (this.distributing && this.remaining === 0) {
      this.submit(this.pokemon.flatMap(({ target }) => {
        const damage = this.allocated(target);
        return damage > 0 ? [{ target, damage }] : [];
      }));
    }
  }

  public changeSource(): void {
    this.source = this.destination = undefined;
    this.setCounterBank([]);
    this.placements = [];
    if (this.discarding) { this.refreshEnergyChoices(); }
  }

  public selectCounter(slot: number): void {
    if (this.draggingCounter === undefined && Date.now() >= this.ignoreTapUntil) { this.selectedCounter = slot; }
  }

  public undoPlacement(): void {
    const placement = this.placements.pop();
    if (placement) { this.setCounterBank(placement.previousBank); }
    if (!this.placements.length) { this.destination = undefined; }
  }

  private groupEnergy(pokemon: BoardPokemon, staged: boolean): EnergyGroup[] {
    const groups = new Map<string, EnergyGroup>();
    for (const { card, index } of pokemon.energies) {
      const picked = this.energyPicks.some(pick => pick.index === index && sameTarget(pick.from, pokemon.target));
      if (staged && !picked) { continue; }
      let group = groups.get(card.name);
      if (!group) {
        const { slot, index: slotIndex } = pokemon.target;
        group = { key: JSON.stringify([slot, slotIndex, card.name]), source: pokemon, card, indices: [] };
        groups.set(card.name, group);
      }
      if (picked === staged) { group.indices.push(index); }
    }
    return [...groups.values()];
  }

  private refreshEnergyChoices(): void {
    this.energyChoices = this.source ? this.groupEnergy(this.source, false) : [];
    this.discardTray = this.pokemon.flatMap(pokemon => this.groupEnergy(pokemon, true));
  }

  public trackEnergyGroup(_: number, group: EnergyGroup): string { return group.key; }

  public addEnergy(group: EnergyGroup): void {
    if (!this.canAddEnergy || !group.indices.length) { return; }
    this.energyPicks.push({ from: group.source.target, index: group.indices[0] });
    this.refreshEnergyChoices();
  }

  public removeEnergy(group: EnergyGroup): void {
    const index = group.indices[group.indices.length - 1];
    this.energyPicks = this.energyPicks.filter(pick => pick.index !== index || !sameTarget(pick.from, group.source.target));
    this.refreshEnergyChoices();
  }

  public confirm(): void {
    if (this.discarding) { this.submit(this.energyPicks); }
    if (this.moving && this.source && this.destination) {
      const from = this.source.target;
      const to = this.destination.target;
      this.submit(Array.from({ length: this.placedDamage / 10 }, () => ({ from, to })));
    }
  }

  public setInspecting(value: boolean): void {
    this.gameService.setPromptMinimized(this.gameState.localId, value);
  }

  private submit(result: unknown): void {
    if (!this.active || this.submitting) { return; }
    this.submitting = true;
    try {
      this.gameService.resolvePrompt(this.gameState.gameId, this.prompt.id, result);
    } finally {
      this.submitting = false;
    }
  }
}
