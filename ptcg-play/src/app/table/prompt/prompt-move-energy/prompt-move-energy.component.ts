import { Component, Input, OnChanges } from '@angular/core';
import { Card, MoveEnergyPrompt, CardTarget, FilterType, PokemonCardList, StateUtils } from 'ptcg-server';

import { GameService } from '../../../api/services/game.service';
import { LocalGameState } from '../../../shared/session/session.interface';
import { PokemonData, PokemonItem } from '../choose-pokemons-pane/pokemon-data';

interface MoveEnergyResult {
  from: PokemonItem;
  to: PokemonItem;
  card: Card;
}

@Component({
  selector: 'ptcg-prompt-move-energy',
  templateUrl: './prompt-move-energy.component.html',
  styleUrls: ['./prompt-move-energy.component.scss']
})
export class PromptMoveEnergyComponent implements OnChanges {

  @Input() prompt: MoveEnergyPrompt;
  @Input() gameState: LocalGameState;

  public pokemonData: PokemonData;
  public selectedItem: PokemonItem | undefined;
  public sourceEnergy: Card[] = [];
  public allowedCancel: boolean;
  public promptId: number;
  public message: string;
  public filter: FilterType;
  public isInvalid = false;
  public selectedEnergy: Card | undefined;
  public blocked: number[] = [];
  public results: MoveEnergyResult[] = [];

  private min: number;
  private max: number | undefined;

  private blockedFrom: CardTarget[];
  private blockedTo: CardTarget[];
  private blockedCardList: Card[];

  constructor(
    private gameService: GameService
  ) { }

  public minimize() {
    this.gameService.setPromptMinimized(this.gameState.localId, true);
  }

  public cancel() {
    const gameId = this.gameState.gameId;
    const id = this.promptId;
    this.gameService.resolvePrompt(gameId, id, null);
  }

  public confirm() {
    const gameId = this.gameState.gameId;
    const id = this.promptId;
    const results = this.results.map(r => ({
      from: r.from.target,
      to: r.to.target,
      index: this.getOriginalCardIndex(r)
    }));
    this.gameService.resolvePrompt(gameId, id, results);
  }

  private getOriginalCardIndex(result: MoveEnergyResult): number {
    if (!this.prompt.options.validateTransfers) return this.pokemonData.getCardIndex(result.card);
    const state = this.gameState.state;
    const player = state.players.find(owner => owner.id === this.prompt.playerId);
    if (!player) return -1;
    const source = StateUtils.getTarget(state, player, result.from.target);
    return MoveEnergyPrompt.sourceCards(source).indexOf(result.card);
  }

  private getSelectedCards(): Card[] {
    if (!this.selectedItem) {
      return [];
    }
    // PokemonItem.cardList is always PokemonCardList
    const cardList = this.selectedItem.cardList as PokemonCardList;
    if (this.prompt.options.validateTransfers) {
      return MoveEnergyPrompt.sourceCards(cardList).filter(card => MoveEnergyPrompt.isAttachedEnergy(cardList, card));
    }
    return cardList.energies.cards;
  }

  public chooseEnergy(card: Card) {
    this.selectedEnergy = this.selectedEnergy === card ? undefined : card;
  }

  public onCardClick(item: PokemonItem) {
    if (this.gameState.deleted) {
      return;
    }
    if (this.selectedEnergy) {
      if (item === this.selectedItem) {
        this.selectedEnergy = undefined;
      } else {
        this.onCardDrop([item, this.selectedEnergy]);
      }
      return;
    }
    if (this.pokemonData.matchesTarget(item, this.blockedFrom)) {
      return;
    }
    this.pokemonData.unselectAll();
    item.selected = true;
    this.selectedItem = item;
    this.updateSourceEnergy();
  }

  public onCardDrop([item, card]: [PokemonItem, Card]) {
    if (this.gameState.deleted || !this.selectedItem || item === this.selectedItem || this.blockedCardList.includes(card)) {
      return;
    }
    if (this.pokemonData.matchesTarget(item, this.blockedTo)) {
      return;
    }
    // Check energyCards first, then fall back to cards for backwards compatibility
    const pokemonCardList = this.selectedItem.cardList instanceof PokemonCardList
      ? this.selectedItem.cardList
      : null;
    const energyIndex = pokemonCardList ? pokemonCardList.energies.cards.indexOf(card) : -1;
    const index = energyIndex !== -1 ? energyIndex : this.selectedItem.cardList.cards.indexOf(card);
    if (index === -1) {
      return;
    }
    const result: MoveEnergyResult = {
      from: this.selectedItem,
      to: item,
      card
    };
    this.moveCard(result.from, result.to, card);
    this.appendMoveResult(result);
    this.updateSourceEnergy();
    this.selectedEnergy = undefined;
    this.updateIsInvalid(this.results);
  }

  public reset() {
    this.selectedEnergy = undefined;
    this.results.forEach(r => {
      this.moveCard(r.to, r.from, r.card);
    });
    this.results = [];
    this.updateSourceEnergy();
    this.updateIsInvalid(this.results);
  }

  private moveCard(from: PokemonItem, to: PokemonItem, card: Card) {
    const fromIsPokemon = from.cardList instanceof PokemonCardList;
    const toIsPokemon = to.cardList instanceof PokemonCardList;

    from.cardList = Object.assign(new PokemonCardList(), from.cardList) as PokemonCardList;
    from.cardList.cards = [...from.cardList.cards];
    if (fromIsPokemon) {
      const fromPkm = from.cardList as PokemonCardList;
      fromPkm.energies = Object.assign(new (fromPkm.energies.constructor as any)(), fromPkm.energies);
      fromPkm.energies.cards = [...fromPkm.energies.cards];
    }

    to.cardList = Object.assign(new PokemonCardList(), to.cardList) as PokemonCardList;
    to.cardList.cards = [...to.cardList.cards];
    if (toIsPokemon) {
      const toPkm = to.cardList as PokemonCardList;
      toPkm.energies = Object.assign(new (toPkm.energies.constructor as any)(), toPkm.energies);
      toPkm.energies.cards = [...toPkm.energies.cards];
    }

    // Move from energyCards if it's a PokemonCardList, otherwise use cards
    if (fromIsPokemon) {
      const fromPkm = from.cardList as PokemonCardList;
      const energyIndex = fromPkm.energies.cards.indexOf(card);
      if (energyIndex !== -1) {
        fromPkm.energies.cards.splice(energyIndex, 1);
        // Also remove from main cards array
        const cardIndex = fromPkm.cards.indexOf(card);
        if (cardIndex !== -1) {
          fromPkm.cards.splice(cardIndex, 1);
        }
      } else if (this.prompt.options.validateTransfers) {
        const cardIndex = fromPkm.cards.indexOf(card);
        if (cardIndex !== -1) fromPkm.cards.splice(cardIndex, 1);
      }
    } else {
      const index = from.cardList.cards.indexOf(card);
      if (index !== -1) {
        from.cardList.cards.splice(index, 1);
      }
    }

    // Add to energyCards if it's a PokemonCardList, otherwise use cards
    if (toIsPokemon) {
      const toPkm = to.cardList as PokemonCardList;
      toPkm.energies.cards.push(card);
      // Also ensure it's in the main cards array for serialization
      if (!toPkm.cards.includes(card)) {
        toPkm.cards.push(card);
      }
    } else {
      to.cardList.cards.push(card);
    }
  }

  private appendMoveResult(result: MoveEnergyResult) {
    const index = this.results.findIndex(r => r.card === result.card);
    if (index === -1) {
      this.results.push(result);
      return;
    }
    const prevResult = this.results[index];
    if (prevResult.from === result.to) {
      this.results.splice(index, 1);
      return;
    }
    prevResult.to = result.to;
  }

  private updateIsInvalid(results: MoveEnergyResult[]) {
    let isInvalid = false;
    if (this.min > results.length) {
      isInvalid = true;
    }
    if (this.max !== undefined && this.max < results.length) {
      isInvalid = true;
    }
    this.isInvalid = isInvalid;
  }

  private updateSourceEnergy() {
    this.sourceEnergy = this.getSelectedCards();
    this.blocked = this.sourceEnergy.flatMap((card, index) => this.blockedCardList.includes(card) ? [index] : []);
  }

  private buildBlockedCardList(
    pokemonData: PokemonData,
    blockedMap: { source: CardTarget, blocked: number[] }[]
  ): Card[] {
    const cards: Card[] = [];

    const rows = pokemonData.getRows();
    for (const row of rows) {
      for (const item of row.items) {

        const blockedItem = blockedMap.find(bm => {
          return pokemonData.matchesTarget(item, [bm.source]);
        });

        if (blockedItem !== undefined) {
          const list = item.cardList;
          const source = this.prompt.options.validateTransfers ? MoveEnergyPrompt.sourceCards(list) : list.cards;
          blockedItem.blocked.forEach(index => {
            const card = source[index];
            if (card) cards.push(card);
          });
        }

      }
    }

    return cards;
  }

  ngOnChanges() {
    if (this.prompt && this.gameState && !this.promptId) {
      const state = this.gameState.state;
      const prompt = this.prompt;
      const playerId = prompt.playerId;
      const playerType = prompt.playerType;
      const slots = prompt.slots;

      this.pokemonData = new PokemonData(state, playerId, playerType, slots);
      this.blockedFrom = prompt.options.blockedFrom;
      this.blockedTo = prompt.options.blockedTo;
      this.blockedCardList = this.buildBlockedCardList(this.pokemonData, prompt.options.blockedMap);
      this.allowedCancel = prompt.options.allowCancel;
      this.filter = prompt.filter;
      this.message = prompt.message;
      this.promptId = prompt.id;
      this.selectedItem = undefined;
      this.results = [];
      this.min = prompt.options.min;
      this.max = prompt.options.max;
      this.updateIsInvalid(this.results);
    }
  }

}
