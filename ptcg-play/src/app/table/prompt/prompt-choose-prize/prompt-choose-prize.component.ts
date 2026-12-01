import { Component, Input, OnChanges, SimpleChanges } from '@angular/core';
import { CardList, ChoosePrizePrompt } from 'ptcg-server';

import { GameService } from '../../../api/services/game.service';
import { LocalGameState } from '../../../shared/session/session.interface';

interface PrizeSlot {
  number: number;
  prize?: CardList;
  index: number;
  blocked: boolean;
  faceDown: boolean;
}

@Component({
  selector: 'ptcg-prompt-choose-prize',
  templateUrl: './prompt-choose-prize.component.html',
  styleUrls: ['./prompt-choose-prize.component.scss']
})
export class PromptChoosePrizeComponent implements OnChanges {
  @Input() prompt: ChoosePrizePrompt;
  @Input() gameState: LocalGameState;

  public slots: PrizeSlot[] = [];
  private selection: number[] = [];

  constructor(private gameService: GameService) { }

  get count(): number { return this.prompt.options.count; }
  get selectedCount(): number { return this.selection.length; }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes.prompt) { this.selection = []; }
    const state = this.gameState.state;
    const { useOpponentPrizes, blocked, isSecret } = this.prompt.options;
    const owner = state.players.find(player => useOpponentPrizes
      ? player.id !== this.prompt.playerId : player.id === this.prompt.playerId);
    const available = this.prompt.availablePrizes(state);
    this.slots = [5, 6, 3, 4, 1, 2].map((number, position) => {
      const prize = owner?.prizes[position];
      const index = available.indexOf(prize);
      return {
        number, prize, index,
        blocked: index === -1 || blocked.includes(index),
        faceDown: isSecret || !!prize && (prize.isSecret || useOpponentPrizes && !prize.isPublic && !prize.faceUpPrize)
      };
    });
    this.selection = this.selection.filter(index => this.slots.some(slot => slot.index === index && !slot.blocked));
  }

  public isSelected(slot: PrizeSlot): boolean { return this.selection.includes(slot.index); }

  public canToggle(slot: PrizeSlot): boolean {
    return !this.gameState.deleted && !slot.blocked
      && (this.count === 1 || this.selectedCount < this.count || this.isSelected(slot));
  }

  public toggle(slot: PrizeSlot): void {
    if (!this.canToggle(slot)) { return; }
    if (this.isSelected(slot)) {
      this.selection = this.selection.filter(index => index !== slot.index);
    } else {
      this.selection = this.count === 1 ? [slot.index] : [...this.selection, slot.index];
    }
  }

  public trackSlot(_index: number, slot: PrizeSlot): number { return slot.number; }

  public minimize(): void {
    this.gameService.setPromptMinimized(this.gameState.localId, true);
  }

  public cancel(): void {
    if (this.prompt.options.allowCancel && !this.gameState.deleted) {
      this.gameService.resolvePrompt(this.gameState.gameId, this.prompt.id, null);
    }
  }

  public confirm(): void {
    if (!this.gameState.deleted && this.selectedCount === this.count) {
      this.gameService.resolvePrompt(this.gameState.gameId, this.prompt.id, this.selection);
    }
  }
}
