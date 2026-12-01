import { ensureClientCards, applyClientCardMetadata, clientCardCatalogueOrdinal, CardLibraryMetadata } from 'ptcg-server/client';
import { Injectable, OnDestroy } from '@angular/core';
import { Card, StateSerializer, SuperType, PokemonCard, EnergyCard, CardType, TrainerCard } from 'ptcg-server';
import { MatDialog } from '@angular/material/dialog';
import { Subject } from 'rxjs';
import { CardInfoPopupData, CardInfoPopupComponent } from './card-info-popup/card-info-popup.component';
import { CardInfoListPopupComponent, CardInfoListPopupData } from './card-info-list-popup/card-info-list-popup.component';
import { CardInfoPaneAction } from './card-info-pane/card-info-pane.component';
import { SimulatorAssetsService } from '../services/simulator-assets.service';
import { CLIENT_CARD_TOTAL, CLIENT_CATALOGUE_HASH, CLIENT_LIBRARY_HASH } from '../../client-library-version';

/** Executable card library, local image preferences, and card inspection dialogs. */
@Injectable({ providedIn: 'root' })
export class CardsBaseService implements OnDestroy {
  private cards: Card[] = [];
  private names: string[] | undefined;
  private cardsByName: Map<string, Card> | undefined;
  private customImages: { [key: string]: string } = {};
  private japaneseImages = new Map<string, string>();
  private overridesChangedSubject = new Subject<string>();
  public overridesChanged$ = this.overridesChangedSubject.asObservable();

  constructor(private dialog: MatDialog, private simulatorAssets: SimulatorAssetsService) {
    try {
      const images = JSON.parse(localStorage.getItem('customCardImages') || '{}');
      if (images && typeof images === 'object' && !Array.isArray(images)) {
        Object.keys(images).forEach(key => {
          if (typeof images[key] === 'string') { this.customImages[key] = images[key]; }
        });
      }
    } catch { /* Image preferences are optional in storage-restricted WebViews. */ }
  }

  public loadCardsInfo(cardsInfo: CardLibraryMetadata): void {
    applyClientCardMetadata(cardsInfo, {
      hash: CLIENT_LIBRARY_HASH, catalogueHash: CLIENT_CATALOGUE_HASH, cardsTotal: CLIENT_CARD_TOTAL
    });
    this.japaneseImages.clear();
    if (cardsInfo.japaneseImages) ensureClientCards().forEach((card, index) => {
      const ordinal = clientCardCatalogueOrdinal(card.fullName) ?? index;
      const reference = cardsInfo.japaneseImages[ordinal];
      if (reference) this.japaneseImages.set(card.fullName, reference.startsWith('/')
        ? 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com' + reference : reference);
    });
    this.cards = this.sortCards(ensureClientCards());
    this.names = undefined;
    this.cardsByName = undefined;
    StateSerializer.setKnownCards(this.cards);
  }

  private sortCards(cards: Card[]): Card[] {
    // Read each of the thousands of distinct card classes once. Sorting the
    // plain scalar records preserves the catalog order used by legacy aliases.
    return cards.map(card => {
      const type = card.superType;
      const energy = card as EnergyCard;
      return {
        card, type, name: card.fullName,
        primary: type === SuperType.POKEMON ? (card as PokemonCard).cardType
          : type === SuperType.ENERGY ? energy.energyType
          : type === SuperType.TRAINER ? (card as TrainerCard).trainerType : 0,
        secondary: type === SuperType.ENERGY && energy.provides.length > 0 ? energy.provides[0] : CardType.NONE
      };
    }).sort((a, b) => a.type !== b.type ? a.type - b.type
      : a.primary !== b.primary ? a.primary - b.primary
      : a.secondary !== b.secondary ? a.secondary - b.secondary
      : a.name < b.name ? -1 : 1).map(entry => entry.card);
  }

  public getCards(): Card[] {
    return this.cards;
  }

  public getCardNames(): string[] {
    return this.names ?? (this.names = this.cards.map(card => card.fullName));
  }

  private preference(key: string, fallback: string): string {
    try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
  }

  private saveImages(): void {
    try { localStorage.setItem('customCardImages', JSON.stringify(this.customImages)); } catch { }
  }

  public setCustomImageForCard(card: Card, imageUrl: string): void {
    const key = `${card.set} ${card.setNumber}`;
    if (imageUrl) { this.customImages[key] = imageUrl; } else { delete this.customImages[key]; }
    this.saveImages();
    this.overridesChangedSubject.next(key);
  }

  public clearCustomImageForCard(card: Card): void { this.setCustomImageForCard(card, ''); }

  public getScanUrl(card: Card, language?: string): string {
    return this.simulatorAssets.resolve(this.getRawScanUrl(card, language));
  }

  /** Stable artwork identity for prefetch/cache lookup, before local resolution. */
  public getRawScanUrl(card: Card, preferredLanguage?: string): string {
    const key = `${card.set} ${card.setNumber}`;
    const custom = (card.usSetNumber && this.customImages[card.usSetNumber]) || this.customImages[key];
    let url = custom || card.cardImage;
    const language = (preferredLanguage || this.preference('cardLanguage', 'EN')).toUpperCase();
    if (!custom && ['JA', 'JP'].includes(language)) {
      url = this.japaneseImages.get(card.fullName) || url;
    } else if (['ES', 'IT', 'FR'].includes(language)) {
      url = url.replace(/_EN(?=[_.])/, `_${language}`);
    }
    const preferredSize = this.preference('preferredCardSize', 'SM');
    const size = ['XS', 'SM', 'MD', 'LG'].includes(preferredSize) ? preferredSize : 'SM';
    if (size !== 'XS') { url = url.replace('_XS.png', `_${size}.png`); }
    return url;
  }

  public getCardByName(cardName: string): Card | undefined {
    if (!this.cardsByName) {
      this.cardsByName = new Map(this.cards.map(card => [card.fullName, card]));
    }
    return this.cardsByName.get(cardName);
  }

  public getCardByNameSetNumber(name: string, set: string, setNumber: string): Card | undefined {
    return this.cards.find(c => c.name === name && c.set === set && c.setNumber === setNumber);
  }

  public getCardByNameSet(name: string, set: string): Card | undefined {
    return this.cards.find(c => c.name === name && c.set === set);
  }

  public getCardByBaseName(name: string): Card | undefined {
    return this.cards.find(c => c.name === name);
  }

  public showCardInfo(data: CardInfoPopupData = {}): Promise<CardInfoPaneAction> {
    // If caller passed a plain mapping to simulate artworksMap, wrap it into an object with artworksMap
    const maybeMap = data.cardList as any;
    if (maybeMap && !('cards' in maybeMap) && typeof maybeMap === 'object') {
      data.cardList = { cards: [data.card], artworksMap: maybeMap } as any;
    }
    const hasDrawer = data.presentation === 'pokemon' || !!data.discardActions;
    const zooms = hasDrawer || !!data.previewOrigin;
    const imageOnly = !!data.presentation && !hasDrawer;
    const panelClass = data.presentation ? ['ptcg-card-inspector-dialog'] : [];
    if (hasDrawer) panelClass.push('ptcg-pokemon-inspector-dialog');
    if (zooms) panelClass.push('ptcg-card-inspector-opening');
    const dialog = this.dialog.open(CardInfoPopupComponent, {
      maxWidth: imageOnly ? 'calc(100vw - 16px)' : '100%',
      width: hasDrawer ? 'min(100vw, 880px)' : imageOnly ? 'fit-content' : '650px',
      panelClass,
      data
    });
    if (zooms) {
      const finishOpening = () => dialog.removePanelClass('ptcg-card-inspector-opening');
      dialog.afterOpened().subscribe(finishOpening);
      dialog.beforeClosed().subscribe(finishOpening);
    }

    return dialog.afterClosed().toPromise()
      .catch(() => undefined);
  }

  public showCardInfoList(data: CardInfoListPopupData = {}): Promise<CardInfoPaneAction> {
    if (data.cardList === undefined) {
      return this.showCardInfo(data);
    }

    const dialog = this.dialog.open(CardInfoListPopupComponent, {
      maxWidth: '100%',
      width: data.pile ? '100%' : '670px',
      height: data.pile ? '100%' : undefined,
      panelClass: data.pile ? 'ptcg-pile-dialog' : undefined,
      data: { ...data, openCard: (cardData: CardInfoPopupData) => this.showCardInfo(cardData) }
    });

    return dialog.afterClosed().toPromise()
      .catch(() => undefined);
  }

  public getArtworkUrl(card: Card, artwork?: { imageUrl: string }): string {
    if (artwork && artwork.imageUrl) {
      return this.simulatorAssets.resolve(artwork.imageUrl);
    }
    return this.getScanUrl(card);
  }

  ngOnDestroy(): void { this.overridesChangedSubject.complete(); }
}
