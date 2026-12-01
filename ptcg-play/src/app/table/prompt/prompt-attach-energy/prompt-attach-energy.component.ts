import { Component, Input, OnChanges } from '@angular/core';
import {
  Card, AttachEnergyPrompt,
  PokemonCardList
} from 'ptcg-server';

import { GameService } from '../../../api/services/game.service';
import { LocalGameState } from '../../../shared/session/session.interface';
import { PokemonData, PokemonItem } from '../choose-pokemons-pane/pokemon-data';

interface AttachEnergyResult {
  to: PokemonItem;
  card: Card;
}

@Component({
  selector: 'ptcg-prompt-attach-energy',
  templateUrl: './prompt-attach-energy.component.html',
  styleUrls: ['./prompt-attach-energy.component.scss']
})
export class PromptAttachEnergyComponent implements OnChanges {

  @Input() prompt: AttachEnergyPrompt;
  @Input() gameState: LocalGameState;

  public pokemonData: PokemonData;
  public allowedCancel: boolean;
  public promptId: number;
  public message: string;
  public cardListCards: Card[];
  public isInvalid = false;
  public selectedEnergy: Card | undefined;
  public results: AttachEnergyResult[] = [];
  private initialCards: Card[];
  private selectableCards: Card[];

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
    if (this.isInvalid) return;
    const gameId = this.gameState.gameId;
    const id = this.promptId;
    const results = this.results.map(r => ({
      to: r.to.target,
      index: this.initialCards.indexOf(r.card)
    }));
    this.gameService.resolvePrompt(gameId, id, results);
  }


  public chooseEnergy(card: Card) {
    this.selectedEnergy = this.selectedEnergy === card ? undefined : card;
  }

  public chooseDestination(item: PokemonItem) {
    if (this.selectedEnergy) {
      this.onCardDrop([item, this.selectedEnergy]);
    }
  }

  public onCardDrop([item, card]: [PokemonItem, Card]) {
    if (this.gameState.deleted) {
      return;
    }
    const index = this.cardListCards.indexOf(card);
    if (index === -1) {
      return;
    }
    const result: AttachEnergyResult = {
      to: item,
      card
    };
    const assignments = [...this.results, result].map(r => ({ to: r.to.target, card: r.card }));
    if (!this.prompt.validateAssignments(assignments)) return;
    this.moveCard(result.to, card);
    this.results.push(result);
    this.selectedEnergy = undefined;
    this.updateIsInvalid(this.results);
  }

  public reset() {
    this.selectedEnergy = undefined;
    this.results.forEach(r => {
      const item = r.to;
      const isPokemon = item.cardList instanceof PokemonCardList;
      item.cardList = Object.assign(new PokemonCardList(), item.cardList) as PokemonCardList;
      item.cardList.cards = [...item.cardList.cards];
      if (isPokemon) {
        const pkm = item.cardList as PokemonCardList;
        pkm.energies = Object.assign(new (pkm.energies.constructor as any)(), pkm.energies);
        pkm.energies.cards = pkm.energies.cards.filter(c => c !== r.card);
        // Also remove from main cards array
        pkm.cards = pkm.cards.filter(c => c !== r.card);
      } else {
        item.cardList.cards = item.cardList.cards.filter(c => c !== r.card);
      }
    });
    this.cardListCards = [...this.selectableCards];
    this.results = [];
    this.updateIsInvalid(this.results);
  }

  private moveCard(to: PokemonItem, card: Card) {
    this.cardListCards = [...this.cardListCards];

    const isPokemon = to.cardList instanceof PokemonCardList;
    to.cardList = Object.assign(new PokemonCardList(), to.cardList) as PokemonCardList;
    to.cardList.cards = [...to.cardList.cards];
    if (isPokemon) {
      const toPkm = to.cardList as PokemonCardList;
      toPkm.energies = Object.assign(new (toPkm.energies.constructor as any)(), toPkm.energies);
      toPkm.energies.cards = [...toPkm.energies.cards];
    }

    const index = this.cardListCards.indexOf(card);
    this.cardListCards.splice(index, 1);

    // Add to energies.cards if it's a PokemonCardList, otherwise use cards
    if (isPokemon) {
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

  private updateIsInvalid(results: AttachEnergyResult[]) {
    this.isInvalid = !this.prompt.validate(results.map(r => ({ to: r.to.target, card: r.card })));
  }

  ngOnChanges() {
    if (this.prompt && this.gameState && !this.promptId) {
      const state = this.gameState.state;
      const prompt = this.prompt;
      const playerId = prompt.playerId;
      const playerType = prompt.playerType;
      const slots = prompt.slots;

      this.pokemonData = new PokemonData(state, playerId, playerType, slots);
      this.allowedCancel = prompt.options.allowCancel;
      this.initialCards = prompt.cardList.cards;
      this.selectableCards = this.initialCards.filter((card, index) => prompt.isEligibleCard(card, index));
      this.cardListCards = [...this.selectableCards];
      this.message = prompt.message;
      this.promptId = prompt.id;
      this.results = [];
      this.updateIsInvalid(this.results);
    }
  }

}
