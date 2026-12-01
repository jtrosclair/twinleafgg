import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { SortableSpec } from '@ng-dnd/sortable';
import { Card } from 'ptcg-server';

import { CardsBaseService } from '../../../shared/cards/cards-base.service';
import { PromptCardType } from '../prompt-card-item.interface';

export interface OrderedCard {
  card: Card;
  originalIndex: number;
}

@Component({
  selector: 'ptcg-choose-cards-panes-2',
  templateUrl: './choose-cards-panes-2.component.html',
  styleUrls: ['./choose-cards-panes-2.component.scss']
})
export class ChooseCardsPanes2Component implements OnChanges {
  @Input() cards: Card[] = [];
  @Input() disabled = false;
  @Output() changeCards = new EventEmitter<number[]>();

  public preview: OrderedCard[] = [];
  private order: OrderedCard[] = [];

  public readonly sortable: SortableSpec<OrderedCard> = {
    type: PromptCardType,
    trackBy: item => item.originalIndex,
    canDrag: () => !this.disabled,
    hover: item => this.move(item.data, item.hover.index),
    drop: item => {
      this.move(item.data, item.hover.index);
      this.commit();
    },
    endDrag: () => { this.preview = this.order; }
  };

  constructor(private cardsBaseService: CardsBaseService) { }

  public ngOnChanges(): void {
    // Disabling the prompt while a drag settles must not reset the chosen order.
    if (this.order.length === this.cards.length
      && this.order.every(item => item.card === this.cards[item.originalIndex])) { return; }
    this.preview = this.cards.map((card, originalIndex) => ({ card, originalIndex }));
    this.commit();
  }

  public inspect(item: OrderedCard): void {
    this.cardsBaseService.showCardInfo({ card: item.card });
  }

  public moveOne(item: OrderedCard, direction: -1 | 1): void {
    if (this.disabled) { return; }
    this.move(item, this.preview.indexOf(item) + direction);
    this.commit();
  }

  private move(item: OrderedCard, position: number): void {
    const from = this.preview.indexOf(item);
    if (from === -1 || from === position || position < 0 || position >= this.preview.length) { return; }
    const cards = this.preview.slice();
    cards.splice(from, 1);
    cards.splice(position, 0, item);
    this.preview = cards;
  }

  private commit(): void {
    this.order = this.preview;
    this.changeCards.emit(this.order.map(item => item.originalIndex));
  }
}
