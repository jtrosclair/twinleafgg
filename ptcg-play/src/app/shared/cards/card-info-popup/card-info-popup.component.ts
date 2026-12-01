import { AfterViewInit, Component, ElementRef, Inject, OnDestroy } from '@angular/core';
import { MatDialogRef, MAT_DIALOG_DATA, MatDialog } from '@angular/material/dialog';
import { Card, CardList, CardType, PokemonCard, PokemonCardList, Power } from 'ptcg-server';
import { CardInfoPaneOptions, CardInfoPaneAction, DiscardActions, PokemonActionCheck, PokemonArtwork } from '../card-info-pane/card-info-pane.component';
import { CardListPopupComponent, CardListPopupData } from '../card-list-popup/card-list-popup.component';

export interface CardInfoPopupData {
  card?: Card;
  cardList?: CardList;
  options?: CardInfoPaneOptions;
  facedown?: boolean;
  canRetreat?: boolean;
  presentation?: 'pokemon' | 'hand' | 'pile';
  pokemonArtwork?: PokemonArtwork;
  previewOrigin?: { element: HTMLElement; bounds: DOMRectReadOnly };
  discardActions?: DiscardActions;
  retreatCost?: CardType[];
  checkPokemonActions?: PokemonActionCheck;
  getHandAbilities?: (card: Card, names: string[]) => string[];
}

@Component({
  selector: 'ptcg-card-info-popup',
  templateUrl: './card-info-popup.component.html',
  styleUrls: ['./card-info-popup.component.scss']
})
export class CardInfoPopupComponent implements AfterViewInit, OnDestroy {

  public card: Card;
  public cardList: CardList;
  public facedown: boolean;
  public options: CardInfoPaneOptions;
  public handAbilities: Power[] = [];
  private data: CardInfoPopupData;
  private openingFrame: number | undefined;
  private openingAnimations: Animation[] = [];
  private restoreSource?: () => void;

  constructor(
    private dialog: MatDialog,
    private dialogRef: MatDialogRef<CardInfoPopupComponent>,
    @Inject(MAT_DIALOG_DATA) data: CardInfoPopupData,
    private elementRef: ElementRef<HTMLElement>,
  ) {
    this.data = data;
    this.card = data.card;
    this.cardList = data.cardList;
    this.facedown = data.facedown;
    this.options = data.options || {};
    this.updateHandAbilities();
  }

  ngAfterViewInit(): void {
    if ((!this.data.previewOrigin && this.presentation !== 'pokemon')
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const host = this.elementRef.nativeElement;
    const art = host.querySelector<HTMLElement>('.pokemon-inspector-art, .hand-inspector-art');
    const sheet = host.querySelector<HTMLElement>('.pokemon-inspector-sheet');
    if (!art?.animate) return;

    // Let the overlay and the artwork's ResizeObserver finish the initial layout before measuring.
    host.classList.add('pokemon-inspector-awaiting-motion');
    this.openingFrame = requestAnimationFrame(() => {
      this.openingFrame = requestAnimationFrame(() => {
        this.openingFrame = undefined;
        this.animateInspector(art, sheet);
        host.classList.remove('pokemon-inspector-awaiting-motion');
      });
    });
  }

  private animateInspector(art: HTMLElement, sheet: HTMLElement | null): void {
    const timing = { duration: 320, easing: 'cubic-bezier(.2, .75, .25, 1)' };
    if (sheet) {
      const distance = Math.max(0, art.ownerDocument.documentElement.clientHeight - sheet.getBoundingClientRect().top);
      this.openingAnimations.push(sheet.animate([
        { transform: `translateY(${distance}px)` },
        { transform: 'translateY(0)' }
      ], timing));
    }

    const source = this.data.previewOrigin;
    if (!source?.bounds.width) return;

    // Measure the rendered board card so the transition carries its markers and attachments with it.
    const frame = art.getBoundingClientRect();
    const target = art.querySelector('.ptcg-board-card')?.getBoundingClientRect() ?? frame;
    if (!target.width) return;
    const scale = source.bounds.width / target.width;
    const x = source.bounds.left - frame.left - (target.left - frame.left) * scale;
    const y = source.bounds.top - frame.top - (target.top - frame.top) * scale;
    const flight = art.animate([
      { transformOrigin: 'top left', transform: `translate(${x}px, ${y}px) scale(${scale})` },
      { transformOrigin: 'top left', transform: 'translate(0, 0) scale(1)' }
    ], timing);
    this.openingAnimations.push(flight);

    const sourceClass = 'pokemon-inspector-opening-source';
    source.element.classList.add(sourceClass);
    this.restoreSource = () => source.element.classList.remove(sourceClass);
    flight.finished.then(this.restoreSource, this.restoreSource);
  }

  ngOnDestroy(): void {
    if (this.openingFrame !== undefined) cancelAnimationFrame(this.openingFrame);
    this.openingAnimations.forEach(animation => animation.cancel());
    this.restoreSource?.();
  }

  get presentation(): CardInfoPopupData['presentation'] {
    return this.data.presentation;
  }

  get inspector(): boolean { return !!this.data.presentation; }
  get discardActions(): DiscardActions | undefined { return this.data.discardActions; }
  get pokemonArtwork(): PokemonArtwork | undefined { return this.data.pokemonArtwork; }
  get retreatCost(): CardType[] | undefined { return this.data.retreatCost; }
  get checkPokemonActions(): PokemonActionCheck | undefined { return this.data.checkPokemonActions; }

  get canRetreat(): boolean {
    return !this.facedown && this.card === this.data.card && !!this.data.canRetreat;
  }

  get cardListLabel(): string {
    return this.cardList instanceof PokemonCardList ? 'CARDS_SHOW_CARD_LIST' : 'CARDS_LIST_OF_CARDS';
  }

  public async showCardList(): Promise<void> {
    const data: CardListPopupData = {
      card: this.card,
      cardList: this.cardList,
      facedown: this.facedown
    };

    const dialog = this.dialog.open(CardListPopupComponent, {
      maxWidth: '100%',
      width: '670px',
      data
    });

    const card = await dialog.afterClosed().toPromise();
    if (card !== undefined) {
      this.card = card;
    }
  }

  private updateHandAbilities(): void {
    if (this.presentation !== 'hand' || this.facedown || !(this.card instanceof PokemonCard)) return;
    const powers = this.card.powers.filter(power => power.useFromHand);
    const enabled = this.data.getHandAbilities?.(this.card, powers.map(power => power.name)) ?? [];
    this.handAbilities = powers.filter(power => enabled.includes(power.name));
  }

  public close(result?: CardInfoPaneAction) {
    this.dialogRef.close(result);
  }

}
