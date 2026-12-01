import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { Card } from 'ptcg-server';

import { CardsBaseService } from '../../../shared/cards/cards-base.service';
import { PromptCardType, PromptItem } from '../prompt-card-item.interface';
import { ChooseCardsSortable } from './choose-cards-panes.interface';

@Component({
  selector: 'ptcg-choose-cards-panes',
  templateUrl: './choose-cards-panes.component.html',
  styleUrls: ['./choose-cards-panes.component.scss']
})
export class ChooseCardsPanesComponent implements OnChanges {
  @Input() cards: Card[] = [];
  @Input() filter: Partial<Card> = {};
  @Input() blocked: number[] = [];
  @Input() maxCards = 0;
  @Input() transferMode = false;
  @Input() disabled = false;
  @Input() pickedCard: Card;
  @Output() pickCard = new EventEmitter<Card>();
  @Output() changeCards = new EventEmitter<number[]>();

  public readonly touchControls = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  public readonly topListId = 'CHOOSE_CARDS_TOP_LIST';
  public readonly topSortable: ChooseCardsSortable;
  public selectedItems: PromptItem[] = [];

  constructor(private cardsBaseService: CardsBaseService) {
    const sortable: ChooseCardsSortable = { list: [], tempList: [], spec: undefined };
    sortable.spec = {
      type: PromptCardType,
      trackBy: item => item.index,
      canDrag: item => this.transferMode && !this.disabled && item.isAvailable,
      hover: ({ data, hover }) => {
        const list = sortable.tempList.filter(item => item.index !== data.index);
        list.splice(hover.index, 0, data);
        sortable.tempList = list;
      },
      drop: () => { sortable.list = sortable.tempList; },
      endDrag: () => { sortable.tempList = sortable.list; }
    };
    this.topSortable = sortable;
  }

  ngOnChanges(changes: SimpleChanges) {
    if (!changes.cards && !changes.filter && !changes.blocked) return;
    this.selectedItems = [];
    this.updateAvailableCards();
  }

  public onArtworkClick(item: PromptItem) {
    if (this.touchControls) {
      this.showCardInfo(item.card);
    } else {
      this.select(item);
    }
  }

  public select(item: PromptItem) {
    if (this.disabled || !item.isAvailable) return;
    if (this.transferMode) {
      this.pickCard.emit(item.card);
      return;
    }
    if (this.selectedItems.length >= this.maxCards) return;
    this.selectedItems = [...this.selectedItems, item];
    this.commitSelection();
  }

  public remove(slot: number) {
    this.selectedItems = this.selectedItems.filter((_, index) => index !== slot);
    this.commitSelection();
  }

  public showCardInfo(card: Card) {
    this.cardsBaseService.showCardInfo({ card });
  }

  public getSlotArray(): number[] {
    return Array.from({ length: this.maxCards }, (_, index) => index);
  }

  private commitSelection() {
    this.updateAvailableCards();
    this.changeCards.emit(this.selectedItems.map(item => item.index));
  }

  private updateAvailableCards() {
    const selectedIndices = new Set(this.selectedItems.map(item => item.index));
    const filter = Object.entries(this.filter);
    const items = this.cards.map((card, index): PromptItem => ({
      card,
      index,
      isAvailable: !this.blocked.includes(index) && filter.every(([key, value]) => card[key] === value),
      isSecret: false,
      scanUrl: this.cardsBaseService.getScanUrl(card)
    })).filter(item => !selectedIndices.has(item.index));

    this.topSortable.list = items;
    this.topSortable.tempList = items;
  }
}
