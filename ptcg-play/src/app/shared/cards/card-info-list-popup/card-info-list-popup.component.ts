import { Component, Inject } from '@angular/core';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { Card, CardList, SuperType } from 'ptcg-server';
import { CardInfoPaneOptions, CardInfoPaneAction } from '../card-info-pane/card-info-pane.component';
import { CardInfoPopupData } from '../card-info-popup/card-info-popup.component';
import { cardCopyKey } from '../card-copy-key';

export interface CardInfoListPopupData extends CardInfoPopupData {
  pile?: { kind: 'deck' | 'discard'; ownerName?: string };
  getDiscardAbilities?: (card: Card, names: string[]) => string[];
}

interface CardInfoListDialogData extends CardInfoListPopupData {
  openCard: (data: CardInfoPopupData) => Promise<CardInfoPaneAction>;
}

const PILE_FILTERS = [
  { label: 'CARDS_PILE_ALL', type: undefined },
  { label: 'CARDS_PILE_POKEMON', type: SuperType.POKEMON },
  { label: 'CARDS_PILE_TRAINERS', type: SuperType.TRAINER },
  { label: 'CARDS_PILE_ENERGY', type: SuperType.ENERGY }
];

interface PileCard {
  card: Card;
  count: number;
}

@Component({
  selector: 'ptcg-card-info-list-popup',
  templateUrl: './card-info-list-popup.component.html',
  styleUrls: ['./card-info-list-popup.component.scss']
})
export class CardInfoListPopupComponent {

  public card: Card;
  public cardList: CardList;
  public facedown: boolean;
  public options: CardInfoPaneOptions;
  public sortDiscards: boolean = false;
  public pile?: CardInfoListPopupData['pile'];
  public pileFilters: { label: string; type?: SuperType; count: number }[] = [];
  public activeFilter?: SuperType;
  public pileCards: PileCard[] = [];
  public previewOpen = false;
  private originalCards: Card[];

  constructor(
    private dialogRef: MatDialogRef<CardInfoListPopupComponent>,
    @Inject(MAT_DIALOG_DATA) private data: CardInfoListDialogData,
  ) {
    this.card = data.card;
    this.cardList = data.cardList;
    this.facedown = data.facedown;
    this.options = data.options;
    this.originalCards = this.cardList?.cards.slice() ?? [];
    this.pile = data.pile;
    if (this.pile) {
      if (!this.facedown) {
        this.pileFilters = PILE_FILTERS.map(filter => ({ ...filter, count: filter.type === undefined
          ? this.originalCards.length
          : this.originalCards.filter(card => card.superType === filter.type).length }));
      }
      this.selectPileFilter();
    }
  }

  public selectPileFilter(type?: SuperType): void {
    this.activeFilter = this.facedown ? undefined : type;
    if (this.activeFilter === undefined) {
      this.pileCards = this.originalCards.map(card => ({ card, count: 1 }));
      return;
    }

    const groups = new Map<string, PileCard>();
    for (const card of this.originalCards) {
      if (card.superType !== this.activeFilter) continue;
      const key = cardCopyKey(card);
      const group = groups.get(key);
      if (group) group.count += 1;
      else groups.set(key, { card, count: 1 });
    }
    this.pileCards = Array.from(groups.values());
  }

  public async showCardInfo(card: Card, thumbnail?: HTMLElement): Promise<void> {
    if (this.previewOpen) return;
    this.card = card;

    const data: CardInfoPopupData = {
      card,
      facedown: this.facedown,
      options: this.options
    };

    if (this.pile) {
      data.presentation = 'pile';
      data.cardList = this.cardList;
      if (thumbnail) data.previewOrigin = { element: thumbnail, bounds: thumbnail.getBoundingClientRect() };
      if (this.pile.kind === 'discard' && !this.facedown) {
        const powers = card.powers.filter(power => power.useFromDiscard);
        if (powers.length) {
          const enabled = this.data.getDiscardAbilities?.(card, powers.map(power => power.name)) ?? [];
          data.discardActions = { powers, enabled };
        }
      }
    }

    this.previewOpen = true;
    try {
      const action = await this.data.openCard(data);
      if (action) this.close(action);
    } finally {
      this.previewOpen = false;
    }
  }

  public close(result?: CardInfoPaneAction) {
    this.dialogRef.close(result);
  }

  private getSortedCards(): Card[] {
    return this.cardList.cards.slice().sort((a, b) => {
      const typeOrder = (card: Card): number => {
        if (card.superType === SuperType.POKEMON) return 0;
        if (card.superType === SuperType.TRAINER) return 1;
        return 2;
      };

      const aType = typeOrder(a);
      const bType = typeOrder(b);
      if (aType !== bType) return aType - bType;
      if (a.set !== b.set) return a.set.localeCompare(b.set);
      return (parseInt(a.setNumber || '0', 10) - parseInt(b.setNumber || '0', 10));
    });
  }

  public onSortDiscardsChange(): void {
    if (this.sortDiscards) {
      const sorted = this.getSortedCards();
      this.cardList.cards = sorted;
    } else {
      this.cardList.cards = this.originalCards.slice();
    }
  }
}
