import { AfterViewInit, Component, ElementRef, EventEmitter, HostBinding, Input, NgZone, OnDestroy, Output, OnChanges, OnInit, QueryList, SimpleChanges, TemplateRef, ViewChild, ViewChildren } from '@angular/core';
import { DraggedItem } from '@ng-dnd/sortable';
import { DropTarget, DndService } from '@ng-dnd/core';
import { Observable, Subscription } from 'rxjs';
import { Player, SlotType, PlayerType, CardTarget, Card, CardList, PokemonCard, PokemonCardList, Stage, StateUtils, SuperType } from 'ptcg-server';
import { map } from 'rxjs/operators';

import { BoardEffectPromptComponent } from './board-effect-prompt/board-effect-prompt.component';
import { BoardCardComponent, BoardCardPreviewLayout } from './board-card/board-card.component';
import { HandItem, HandCardType } from '../hand/hand-item.interface';
import { BoardCardItem, BoardCardType } from './board-item.interface';
import { CardsBaseService } from '../../shared/cards/cards-base.service';
import { GameService, KnockoutPromotion } from '../../api/services/game.service';
import { LocalGameState } from 'src/app/shared/session/session.interface';
import { SettingsService } from '../../shared/services/settings.service';
import { BoardInteractionService } from '../../shared/services/board-interaction.service';
import {
  MIN_BOARD_HEIGHT, MIN_BOARD_WIDTH, MIN_SINGLE_ROW_CARD_WIDTH, WIDE_BENCH_RAIL_WIDTH,
  phantomBenchLayout, portraitBenchLayout, singleRowBenchLayout, tabletPortraitBenchLayout
} from './bench-layout';

const MAX_BENCH_SIZE = 8;
const DEFAULT_BENCH_SIZE = 5;

/** Visual offsets only: retain the full pile depth with at most three layers. */
export function pileLayerIndices(count: number): number[] {
  if (!count) { return []; }
  if (count <= 3) { return Array.from({ length: count }, (_, index) => index); }
  return [0, Math.floor((count - 1) / 2), count - 1];
}

type DropTargetType = DropTarget<DraggedItem<HandItem> | BoardCardItem, any>;
type PokemonArtworkContext = { $implicit: PokemonCardList; layout: BoardCardPreviewLayout };

interface BenchPosition {
  playerId: number;
  benchIndex: number;
  benchPosition: number;
}

interface PromotionArtwork extends KnockoutPromotion, BenchPosition {
  element: HTMLElement;
  frame?: number;
  animation?: Animation;
}

@Component({
  selector: 'ptcg-board',
  templateUrl: './board.component.html',
  styleUrls: ['./board.component.scss'],
})
export class BoardComponent implements AfterViewInit, OnDestroy, OnChanges, OnInit {

  @ViewChild('pokemonCardArtwork', { static: true }) private pokemonCardArtwork: TemplateRef<PokemonArtworkContext>;
  @ViewChildren(BoardCardComponent) private boardCards?: QueryList<BoardCardComponent>;

  @Input() gameState: LocalGameState;
  @Input() topPlayer: Player;
  @Input() bottomPlayer: Player;
  @Input() player: Player;
  @Input() clientId: number;
  @Input() isHandHidden: boolean = false;
  @Input() canEndTurn = false;
  @Input() effectPrompt?: BoardEffectPromptComponent;
  @Input() knockoutLayer?: HTMLElement;
  @Output() deckClick = new EventEmitter<Card>();
  @Output() discardClick = new EventEmitter<Card>();
  @Output() toggleHand = new EventEmitter<void>();
  @Output() endTurn = new EventEmitter<void>();

  public deck: CardList;
  public discard: CardList;
  public isOwner: boolean;
  public readonly defaultBenchSize = DEFAULT_BENCH_SIZE;
  public topBench = new Array(MAX_BENCH_SIZE);
  public bottomActive: BoardCardItem;
  public bottomBench: BoardCardItem[];
  public activePlayer: Player;
  public boardTarget: DropTargetType;
  public boardHighlight$: Observable<boolean>;
  public bottomActiveTarget: DropTargetType;
  public bottomActiveHighlight$: Observable<boolean>;
  public bottomBenchTarget: DropTargetType[];
  public bottomBenchHighlight$: Observable<boolean>[];
  public benchTarget: DropTargetType;
  public benchHighlight$: Observable<boolean>;
  public isUpsideDown: boolean = false;
  public stateUtils = StateUtils;
  @HostBinding('class.compact-board') public isCompact = false;
  @HostBinding('class.scrollable-board') public isScrollable = false;
  private topBenchColumns = DEFAULT_BENCH_SIZE;
  private bottomBenchColumns = 3;
  private resizeObserver?: ResizeObserver;
  public phantomPortrait = false;
  private settingsSubscription: Subscription;
  private knockoutSubscription?: Subscription;
  private knockoutAnimations = new Map<number, { animation: Animation; element: HTMLElement; bench?: BenchPosition }>();
  private promotions = new Map<number, PromotionArtwork>();
  private cardScale = 1;
  private benchOrderGameId?: number;
  private benchOrders = new Map<number, number[]>();
  private benchOrderSnapshots = new Map<string, Map<number, number[]>>();
  private initialBenchSnapshot?: string;

  // Add these for use in the template
  public PlayerType = PlayerType;
  public SlotType = SlotType;


  get isTopPlayerActive(): boolean {
    return this.gameState?.state?.players[this.gameState.state.activePlayer]?.id === this.topPlayer?.id;
  }

  get isBottomPlayerActive(): boolean {
    return this.gameState?.state?.players[this.gameState.state.activePlayer]?.id === this.bottomPlayer?.id;
  }

  // Get the active stadium card and its owner
  get stadiumCard(): CardList {
    // If top player has a stadium card, use it
    if (this.topPlayer?.stadium?.cards?.length > 0) {
      return this.topPlayer.stadium;
    }
    // If bottom player has a stadium card, use it
    if (this.bottomPlayer?.stadium?.cards?.length > 0) {
      return this.bottomPlayer.stadium;
    }
    // No stadium card is in play
    return null;
  }

  // Determine who owns the active stadium
  get stadiumOwner(): boolean {
    if (!this.stadiumCard) return false;

    // Check if it belongs to top player
    if (this.topPlayer?.stadium?.cards?.length > 0) {
      return this.topPlayer.id === this.clientId;
    }

    // Check if it belongs to bottom player
    if (this.bottomPlayer?.stadium?.cards?.length > 0) {
      return this.bottomPlayer.id === this.clientId;
    }

    return false;
  }

  constructor(
    private cardsBaseService: CardsBaseService,
    private dnd: DndService,
    private gameService: GameService,
    private settingsService: SettingsService,
    private boardInteractionService: BoardInteractionService,
    private elementRef: ElementRef<HTMLElement>,
    private zone: NgZone
  ) {

    this.settingsSubscription = this.settingsService.cardSize$.subscribe(size => {
      this.cardScale = size / 100;
      this.updateLayout();
    });

    // Bottom Player
    this.bottomActive = this.createBoardCardItem(PlayerType.BOTTOM_PLAYER, SlotType.ACTIVE);
    [this.bottomActiveTarget, this.bottomActiveHighlight$] = this.initDropTarget(PlayerType.BOTTOM_PLAYER, SlotType.ACTIVE);

    this.bottomBench = [];
    this.bottomBenchTarget = [];
    this.bottomBenchHighlight$ = [];
    for (let i = 0; i < MAX_BENCH_SIZE; i++) {
      const item = this.createBoardCardItem(PlayerType.BOTTOM_PLAYER, SlotType.BENCH, i);
      this.bottomBench.push(item);
      let target: DropTargetType;
      let highlight$: Observable<boolean>;
      [target, highlight$] = this.initDropTarget(PlayerType.BOTTOM_PLAYER, SlotType.BENCH, i);
      this.bottomBenchTarget.push(target);
      this.bottomBenchHighlight$.push(highlight$);
    }

    // Dropping
    [this.boardTarget, this.boardHighlight$] = this.initDropTarget(PlayerType.ANY, SlotType.BOARD);
    [this.benchTarget, this.benchHighlight$] = this.initBenchDropTarget();
  }

  // Add property to track deck size
  public deckSize: number = 0;
  public discardSize: number = 0;

  ngOnChanges(changes: SimpleChanges) {
    const previous = changes.gameState?.previousValue as LocalGameState | undefined;
    if (previous && previous.gameId !== this.gameState?.gameId) {
      this.clearKnockouts();
    }
    if (this.player) {
      this.deck = this.player.deck;
      this.discard = this.player.discard;
      this.isOwner = this.player.id === this.clientId;
      // Update deck size when deck changes
      this.deckSize = this.deck.cards.length;
      this.discardSize = this.discard.cards.length;
    } else {
      this.deck = undefined;
      this.discard = undefined;
      this.isOwner = false;
      this.deckSize = 0;
      this.discardSize = 0;
    }

    this.updateBenchOrder();
    this.updateLayout();
  }

  ngAfterViewInit(): void {
    this.resizeObserver = new ResizeObserver(() => this.zone.run(() => this.updateLayout()));
    this.resizeObserver.observe(this.elementRef.nativeElement);
  }

  public benchSize(player: Player): number {
    return player?.bench?.length || DEFAULT_BENCH_SIZE;
  }

  public benchColumns(player: Player): number {
    const capacity = this.benchSize(player);
    if (!this.isCompact) { return capacity; }
    return player === this.topPlayer ? this.topBenchColumns : this.bottomBenchColumns;
  }

  public benchRows(player: Player): number {
    if (this.phantomPortrait && player === this.bottomPlayer) { return 2; }
    return this.isCompact ? Math.ceil(this.benchSize(player) / this.benchColumns(player)) : 1;
  }

  private updateBenchOrder(): void {
    if (this.benchOrderGameId !== this.gameState?.gameId) {
      this.benchOrderGameId = this.gameState?.gameId;
      this.benchOrders.clear();
      this.benchOrderSnapshots.clear();
      this.initialBenchSnapshot = undefined;
    }
    const snapshot = this.gameState?.stateData;
    const restored = snapshot && this.benchOrderSnapshots.get(snapshot);
    if (restored) {
      this.benchOrders = new Map(restored);
      return;
    }
    for (const player of [this.topPlayer, this.bottomPlayer]) {
      if (!player) { continue; }
      const occupied = player.bench.map((slot, index) => index).filter(index => player.bench[index].cards.length > 0);
      const previous = this.benchOrders.get(player.id) || [];
      this.benchOrders.set(player.id, previous.filter(index => occupied.includes(index))
        .concat(occupied.filter(index => !previous.includes(index))));
    }
    if (snapshot) {
      // Keep the initial order for Reset and recent orders for the engine's 30-action Undo history.
      this.initialBenchSnapshot = this.initialBenchSnapshot || snapshot;
      this.benchOrderSnapshots.set(snapshot, new Map(this.benchOrders));
      if (this.benchOrderSnapshots.size > 100) {
        const oldest = Array.from(this.benchOrderSnapshots.keys()).find(key => key !== this.initialBenchSnapshot);
        this.benchOrderSnapshots.delete(oldest);
      }
    }
  }

  public benchSlotArea(player: Player, index: number): string {
    const bench = player?.bench || [];
    const order = this.visibleBenchOrder(player);
    const position = order.includes(index) ? order.indexOf(index)
      : order.length + bench.slice(0, index).filter((_, slot) => !order.includes(slot)).length;
    const columns = this.benchColumns(player);
    const row = Math.floor(position / columns);
    const column = position % columns;
    // Only move the rendered cells; drag/drop and selection retain their engine indices.
    // The rotated opposing Bench fills from its Active edge during portrait counter placement.
    if (player === this.topPlayer) {
      const gridRow = this.phantomPortrait ? row + 1 : this.benchRows(player) - row;
      return `${gridRow} / ${columns - column}`;
    }
    return `${row + 1} / ${column + 1}`;
  }

  public benchRowOffset(player: Player, index: number): number {
    const order = this.visibleBenchOrder(player);
    const position = order.indexOf(index);
    if (position === -1) { return 0; }
    const columns = this.benchColumns(player);
    const rowStart = Math.floor(position / columns) * columns;
    const rowCount = Math.min(columns, order.length - rowStart);
    // Offset by half of each unused column, reversing for the rotated opponent field.
    return (columns - rowCount) * (player === this.topPlayer ? -1 : 1);
  }

  private visibleBenchOrder(player: Player): number[] {
    const order = this.benchOrders.get(player?.id) || [];
    const promotion = this.promotions.get(player?.id);
    if (!player || (!promotion && !this.knockoutAnimations.size)) { return order; }
    const reservations = promotion ? [promotion] as BenchPosition[] : [];
    for (const { bench } of this.knockoutAnimations.values()) {
      if (bench?.playerId === player.id) { reservations.push(bench); }
    }
    const visible = order.slice();
    for (const { benchPosition, benchIndex } of reservations.sort((left, right) => left.benchPosition - right.benchPosition)) {
      if (player.bench[benchIndex] && !visible.includes(benchIndex)) {
        visible.splice(benchPosition, 0, benchIndex);
      }
    }
    return visible;
  }

  public isPromoting(player: Player): boolean {
    const promotion = this.promotions.get(player?.id);
    return !!promotion && player.active.getPokemonCard()?.id === promotion.cardId;
  }

  private updateLayout(): void {
    const host = this.elementRef.nativeElement;
    const bounds = host.getBoundingClientRect();
    if (!bounds.width || !bounds.height) { return; }
    this.isScrollable = bounds.width < MIN_BOARD_WIDTH || bounds.height < MIN_BOARD_HEIGHT;
    const width = Math.max(bounds.width, MIN_BOARD_WIDTH);
    const height = Math.max(bounds.height, MIN_BOARD_HEIGHT);
    const capacities = [this.benchSize(this.topPlayer), this.benchSize(this.bottomPlayer)];
    this.phantomPortrait = !!this.effectPrompt?.active && this.effectPrompt.distributing
      && window.matchMedia('(max-width: 650px) and (orientation: portrait)').matches;
    const phantomLayout = this.phantomPortrait ? phantomBenchLayout(width, height, this.cardScale, capacities) : undefined;
    if (phantomLayout) {
      host.style.setProperty('--phantom-instruction-gap', `${phantomLayout.instructionGap}px`);
    }
    const handWidth = height <= 500 ? 88 : Math.min(132, Math.max(94, width * 0.29));
    const handHeight = handWidth * 1.37;
    const normalHandSpace = handHeight - 2;
    let handSpace = !this.isHandHidden && !this.effectPrompt?.active ? normalHandSpace : 12;
    const wideLayout = singleRowBenchLayout(width, height, normalHandSpace, this.cardScale);
    const wrappedLayout = width >= 700 && height > width
      ? tabletPortraitBenchLayout(width, height, this.cardScale, capacities, handSpace) : undefined;
    const tabletLayout = wrappedLayout && wrappedLayout.bottomSize >= MIN_SINGLE_ROW_CARD_WIDTH
      ? wrappedLayout : undefined;
    this.isCompact = !!tabletLayout || height < 500 || (width < 990 && wideLayout.benchSize < MIN_SINGLE_ROW_CARD_WIDTH);
    const cardSize = 60 * this.cardScale;
    let activeSize: number;
    let playerGap = 8;
    let boardGap = 8;
    let topSize: number;
    let bottomSize: number;
    let topFieldHeight = 0;

    if (this.isCompact) {
      const layout = phantomLayout ?? tabletLayout ?? portraitBenchLayout(width, height, this.cardScale, capacities, handSpace);
      this.topBenchColumns = layout.topColumns;
      this.bottomBenchColumns = layout.bottomColumns;
      activeSize = layout.activeSize;
      topSize = layout.topSize;
      bottomSize = layout.bottomSize;
      handSpace = layout.handSpace;
      playerGap = layout.playerGap;
      boardGap = layout.boardGap;
      topFieldHeight = layout.topFieldHeight;
      host.style.setProperty('--top-field-height', `${topFieldHeight}px`);
      host.style.setProperty('--board-min-width', `${MIN_BOARD_WIDTH}px`);
      host.style.setProperty('--board-min-height', `${MIN_BOARD_HEIGHT}px`);
    } else {
      const layout = this.effectPrompt?.active
        ? singleRowBenchLayout(width, height, handSpace, this.cardScale) : wideLayout;
      activeSize = layout.activeSize;
      topSize = bottomSize = layout.benchSize;
      playerGap = layout.playerGap;
    }
    host.style.setProperty('--board-content-width', `${this.isCompact ? 1200 : wideLayout.boardWidth}px`);
    host.style.setProperty('--board-rail-width', `${WIDE_BENCH_RAIL_WIDTH}px`);
    const scaleBoardCards = !!tabletLayout || !this.isCompact;
    host.style.setProperty('--board-card-max-width', scaleBoardCards ? 'none' : '');
    const sideSpace = this.isCompact ? 8 : Math.min((width - wideLayout.boardWidth) / 2, wideLayout.boardWidth * .15);
    const activeHeight = activeSize * 1.37;
    if (this.topPlayer?.id === this.clientId) {
      bottomSize = Math.min(bottomSize, topSize);
    }
    topSize = Math.min(topSize, bottomSize);
    const fieldWidth = width - 16;
    const boardWidth = this.isCompact ? Math.min(fieldWidth, 1200) : wideLayout.boardWidth;
    // Leave room for two Stadium halves between the board edge and the Active column.
    const stadiumHalfWidth = (boardWidth - activeSize - 12) / 4 - 8;
    host.style.setProperty('--responsive-stadium-size', scaleBoardCards ? `${Math.min(bottomSize, stadiumHalfWidth)}px` : '');
    let topBenchHeight = 0;
    [topSize, bottomSize].forEach((size, index) => {
      const columns = this.isCompact ? [this.topBenchColumns, this.bottomBenchColumns][index] : capacities[index];
      const rows = index === 1 && phantomLayout ? 2 : Math.ceil(capacities[index] / columns);
      const gap = index === 0 && this.isCompact ? 4 : 6;
      const rowGap = index === 1 && phantomLayout ? phantomLayout.instructionGap : gap;
      const benchHeight = rows * size * 1.37 + (rows - 1) * rowGap + 12;
      if (index === 0) { topBenchHeight = benchHeight; }
      const benchWidth = columns * size + (columns - 1) * gap + 12;
      const side = index === 0 ? 'top' : 'bottom';
      host.style.setProperty(`--${side}-bench-height`, `${benchHeight}px`);
      host.style.setProperty(`--${side}-bench-shift`, `${Math.max(0, 44 - (fieldWidth - benchWidth) / 2)}px`);
    });
    host.style.setProperty('--shared-zone-y', `${(this.isCompact ? topFieldHeight : activeHeight + playerGap + topBenchHeight) + boardGap / 2}px`);
    host.style.setProperty('--board-side-space', `${sideSpace}px`);
    host.style.setProperty('--active-card-size', `${activeSize}px`);
    host.style.setProperty('--card-size', `${cardSize}px`);
    host.style.setProperty('--bench-card-size', `${bottomSize}px`);
    host.style.setProperty('--opponent-bench-card-size', `${topSize}px`);
    host.style.setProperty('--hand-space', `${handSpace}px`);
    host.style.setProperty('--player-gap', `${playerGap}px`);
    host.style.setProperty('--board-gap', `${boardGap}px`);
    host.style.setProperty('--max-bench-size', `${Math.max(...capacities)}`);
    host.parentElement?.style.setProperty('--hand-bottom', `${handSpace - handHeight - 38}px`);
  }

  public pileLayerIndices = pileLayerIndices;

  /** Keep ordinary evolution drops on their chosen Pokémon. */
  private matchesEvolutionTarget(card: PokemonCard, index: number): boolean {
    const target = this.bottomPlayer?.bench[index]?.getPokemonCard();
    return !!target && ((target.stage < card.stage && target.name === card.evolvesFrom)
      || target.evolvesTo.includes(card.name)
      || target.evolvesToStage.includes(card.stage)
      || (Array.isArray(target.evolvesFromBase) && target.evolvesFromBase.includes(card.evolvesFrom)));
  }

  private firstAvailableBenchIndex(item: HandItem): number {
    const player = this.bottomPlayer;
    if (!this.gameState || this.gameState.deleted || this.gameState.turnComplete || this.gameState.boardReadOnly
      || this.gameState.promptMinimized || this.hasActivePrompt()
      || player?.id !== this.clientId
      || this.gameState.state.players[this.gameState.state.activePlayer]?.id !== this.clientId
      || !(item.card instanceof PokemonCard)
      || (item.card.stage !== Stage.BASIC && !item.card.powers.some(power => power.useFromHand && power.useFromHandToBench))
      || !player.playableCardIds?.includes(item.card.id)) {
      return -1;
    }
    return player.bench.findIndex(slot => slot.cards.length === 0);
  }

  private initBenchDropTarget(): [DropTargetType, Observable<boolean>] {
    const target = this.dnd.dropTarget<DraggedItem<HandItem>>([HandCardType], {
      canDrop: monitor => this.firstAvailableBenchIndex(monitor.getItem().data) !== -1,
      drop: monitor => {
        if (monitor.didDrop()) { return; }
        const item = monitor.getItem().data;
        const index = this.firstAvailableBenchIndex(item);
        if (index !== -1) {
          this.handlePlayFromHand(item, { player: PlayerType.BOTTOM_PLAYER, slot: SlotType.BENCH, index });
        }
      }
    });
    return [target, target.listen(monitor => monitor.canDrop() && monitor.isOver())];
  }

  private initDropTarget(
    player: PlayerType,
    slot: SlotType,
    index: number = 0
  ): [DropTargetType, Observable<boolean>] {

    const target = { player, slot, index };
    let dropTarget: DropTargetType;
    let highlight$: Observable<boolean>;

    dropTarget = this.dnd.dropTarget([HandCardType, BoardCardType], {
      canDrop: monitor => {
        const item = monitor.getItem();
        if (!this.gameState || this.gameState.boardReadOnly) {
          return false;
        }
        const isFromHand = (item as DraggedItem<HandItem>).type === HandCardType;
        if (slot === SlotType.BOARD) {
          return isFromHand;
        }
        if (isFromHand && player === PlayerType.BOTTOM_PLAYER && slot === SlotType.BENCH) {
          const handItem = (item as DraggedItem<HandItem>).data;
          if (handItem.card instanceof PokemonCard && (handItem.card.stage === Stage.BASIC
            || (handItem.card.powers.some(power => power.useFromHand && power.useFromHandToBench)
              && !this.matchesEvolutionTarget(handItem.card, index)))) {
            return this.firstAvailableBenchIndex(handItem) !== -1;
          }
        }
        const boardCard = item as BoardCardItem;
        // Do not drop to the same target
        if (player === boardCard.player
          && slot === boardCard.slot
          && index === boardCard.index) {
          return false;
        }
        return true;
      },
      drop: monitor => {
        const hasDroppedOnChild = monitor.didDrop();
        // Card already dropped on the card slot
        if (hasDroppedOnChild) {
          return;
        }
        const item = monitor.getItem();
        if ((item as DraggedItem<HandItem>).type === HandCardType) {
          const handItem = (item as DraggedItem<HandItem>).data;
          if (player === PlayerType.BOTTOM_PLAYER && slot === SlotType.BENCH && handItem.card instanceof PokemonCard) {
            const isBasic = handItem.card.stage === Stage.BASIC;
            const handBenchAbility = handItem.card.powers.some(power => power.useFromHand && power.useFromHandToBench)
              && !this.matchesEvolutionTarget(handItem.card, index);
            if (isBasic || handBenchAbility) {
              const firstAvailable = this.firstAvailableBenchIndex(handItem);
              if (firstAvailable !== -1) {
                const targetIsEmpty = this.bottomPlayer?.bench[index]?.cards.length === 0;
                this.handlePlayFromHand(handItem, { player, slot,
                  index: !isBasic && targetIsEmpty ? index : firstAvailable });
              }
              return;
            }
          }
          this.handlePlayFromHand(handItem, target);
          return;
        }
        this.handleMoveBoardCard(item as BoardCardItem, target);
      }
    });

    const dropState = dropTarget.listen(monitor => ({
      canDrop: monitor.canDrop(),
      isOver: monitor.isOver({ shallow: true }),
    }));

    highlight$ = dropState.pipe(map(state => state.canDrop && state.isOver));

    return [dropTarget, highlight$];
  }

  private handlePlayFromHand(item: HandItem, target: CardTarget): void {
    this.gameService.playCardAction(this.gameState.gameId, item.index, target);
  }

  private handleMoveBoardCard(item: BoardCardItem, target: CardTarget): void {
    const gameId = this.gameState.gameId;

    // // ReorderBenchAction
    // if (item.player === PlayerType.BOTTOM_PLAYER
    //   && item.slot === SlotType.BENCH
    //   && target.player === PlayerType.BOTTOM_PLAYER
    //   && target.slot === SlotType.BENCH
    //   && target.index !== item.index) {
    //   this.gameService.reorderBenchAction(gameId, item.index, target.index);
    //   return;
    // }

    // RetreatAction (Active -> Bench)
    if (item.player === PlayerType.BOTTOM_PLAYER
      && item.slot === SlotType.ACTIVE
      && target.player === PlayerType.BOTTOM_PLAYER
      && target.slot === SlotType.BENCH) {
      this.gameService.retreatAction(gameId, target.index);
      return;
    }

    // RetreatAction (Bench -> Active)
    if (item.player === PlayerType.BOTTOM_PLAYER
      && item.slot === SlotType.BENCH
      && target.player === PlayerType.BOTTOM_PLAYER
      && target.slot === SlotType.ACTIVE) {
      this.gameService.retreatAction(gameId, item.index);
      return;
    }
  }

  updateActivePlayer(newActivePlayer: Player) {
    this.activePlayer = newActivePlayer;
  }

  ngOnInit(): void {
    // Ensure board selection is cleared when board initializes
    this.boardInteractionService.endBoardSelection();

    // Your existing initialization code
    this.isUpsideDown = this.topPlayer?.id === this.clientId;
    this.knockoutSubscription = this.gameService.knockoutAnimations$.subscribe(({ gameId, cardIds, promotions }) => {
      if (gameId !== this.gameState?.gameId) { return; }
      if (!cardIds.length && !promotions.length) {
        this.clearKnockouts();
      } else if (typeof this.knockoutLayer?.animate === 'function'
        && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.zone.runOutsideAngular(() => {
          this.animateKnockouts(cardIds);
          promotions.forEach(promotion => this.preparePromotion(promotion));
        });
      }
    });
  }

  ngOnDestroy() {
    this.knockoutSubscription?.unsubscribe();
    this.clearKnockouts();
    this.resizeObserver?.disconnect();
    this.settingsSubscription.unsubscribe();
    this.boardTarget.unsubscribe();
    this.benchTarget.unsubscribe();
    this.bottomActive.source.unsubscribe();
    this.bottomActiveTarget.unsubscribe();

    for (let i = 0; i < MAX_BENCH_SIZE; i++) {
      this.bottomBench[i].source.unsubscribe();
      this.bottomBenchTarget[i].unsubscribe();
    }
  }

  private animateKnockouts(cardIds: readonly number[]): void {
    for (const boardCard of this.boardCards ?? []) {
      const slot = boardCard.cardList;
      if (!(slot instanceof PokemonCardList)) { continue; }
      const id = slot.getPokemonCard()?.id;
      if (!cardIds.includes(id)) { continue; }
      const element = this.copyCardArtwork(boardCard, 'board-knockout-card');
      if (!element) { continue; }
      this.knockoutAnimations.get(id)?.animation.cancel();
      const animation = element.animate([
        { transform: 'rotate(0deg) scale(1)', opacity: 1 },
        { transform: 'rotate(360deg) scale(0.08)', opacity: 0 }
      ], { duration: 520, easing: 'cubic-bezier(.45, .12, .62, .92)', fill: 'both' });
      const exit = { animation, element, bench: this.getKnockoutBenchPosition(slot) };
      this.knockoutAnimations.set(id, exit);
      const remove = () => this.zone.run(() => {
        element.remove();
        if (this.knockoutAnimations.get(id) === exit) { this.knockoutAnimations.delete(id); }
      });
      animation.finished.then(remove, remove);
    }
  }

  private getKnockoutBenchPosition(slot: PokemonCardList): BenchPosition | undefined {
    for (const player of [this.topPlayer, this.bottomPlayer]) {
      const benchIndex = player?.bench.indexOf(slot) ?? -1;
      if (benchIndex >= 0) {
        const benchPosition = this.visibleBenchOrder(player).indexOf(benchIndex);
        if (benchPosition >= 0) { return { playerId: player.id, benchIndex, benchPosition }; }
      }
    }
  }

  private copyCardArtwork(boardCard: BoardCardComponent, className: string): HTMLElement | undefined {
    const source = !boardCard?.isFaceDown && boardCard?.getPreviewSource()?.element;
    if (!source || !source.offsetWidth) { return; }
    const layer = this.knockoutLayer;
    const layerBounds = layer.getBoundingClientRect();
    const bounds = source.getBoundingClientRect();
    const width = source.offsetWidth;
    const height = source.offsetHeight;
    const clone = source.parentElement.cloneNode(true) as HTMLElement;
    const artwork = clone.firstElementChild as HTMLElement;
    artwork.classList.remove('attack-animation', 'play-basic-animation', 'evolution-animation',
      'pokemon-inspector-opening-source', 'selected', 'selectable');
    artwork.style.maxWidth = 'none';
    artwork.querySelector('.effect-target')?.remove();
    clone.classList.add(className);
    clone.classList.toggle('upside-down', !!source.closest('.ptcg-board-player.upside-down'));
    Object.assign(clone.style, {
      position: 'absolute', visibility: 'visible', transform: 'none',
      left: `${bounds.left - layerBounds.left + (bounds.width - width) / 2}px`,
      top: `${bounds.top - layerBounds.top + (bounds.height - height) / 2}px`,
      width: `${width}px`,
      height: `${height}px`
    });
    clone.style.setProperty('--board-card-ui-width', getComputedStyle(source).getPropertyValue('--board-card-ui-width'));
    layer.appendChild(clone);
    return clone;
  }

  private preparePromotion(promotion: KnockoutPromotion): void {
    const player = this.gameState.state.players.find(player => player.id === promotion.playerId);
    const benchSlot = player?.bench[promotion.benchIndex];
    const benchCard = this.boardCards?.find(card => card.cardList === benchSlot);
    const element = this.copyCardArtwork(benchCard, 'board-promotion-card');
    if (!element) { return; }
    const previous = this.promotions.get(promotion.playerId);
    if (previous) { this.finishPromotion(previous); }
    const benchPosition = this.visibleBenchOrder(player).indexOf(promotion.benchIndex);
    const motion: PromotionArtwork = { ...promotion, element, benchPosition: Math.max(0, benchPosition) };
    this.promotions.set(player.id, motion);

    const start = () => {
      if (this.promotions.get(player.id) !== motion) { return; }
      motion.frame = requestAnimationFrame(() => this.movePromotion(motion));
    };
    const knockout = this.knockoutAnimations.get(promotion.knockedOutCardId)?.animation;
    if (knockout) { knockout.finished.then(start, start); }
    else { start(); }
  }

  private movePromotion(motion: PromotionArtwork): void {
    const player = this.gameState.state.players.find(player => player.id === motion.playerId);
    const activeCard = this.boardCards?.find(card => card.cardList === player?.active);
    const destination = this.isPromoting(player) && activeCard?.getPreviewSource()?.element;
    if (!destination || !destination.offsetWidth) {
      this.zone.run(() => this.finishPromotion(motion));
      return;
    }
    const from = motion.element.getBoundingClientRect();
    const to = destination.getBoundingClientRect();
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const scale = to.width / from.width;
    const animation = motion.element.animate([
      { transform: 'translate(0px, 0px) scale(1)' },
      { transform: `translate(${dx}px, ${dy}px) scale(${scale})` }
    ], { duration: 320, easing: 'cubic-bezier(.25, .65, .35, 1)', fill: 'both' });
    motion.animation = animation;
    const finish = () => this.zone.run(() => this.finishPromotion(motion));
    animation.finished.then(finish, finish);
  }

  private finishPromotion(motion: PromotionArtwork): void {
    if (this.promotions.get(motion.playerId) !== motion) { return; }
    this.promotions.delete(motion.playerId);
    if (motion.frame !== undefined) { cancelAnimationFrame(motion.frame); }
    motion.animation?.cancel();
    motion.element.remove();
  }

  private clearKnockouts(): void {
    this.promotions.forEach(motion => this.finishPromotion(motion));
    for (const { animation, element } of this.knockoutAnimations.values()) {
      animation.cancel();
      element.remove();
    }
    this.knockoutAnimations.clear();
  }

  public hasActivePrompt(): boolean {
    if (!this.gameState || !this.gameState.state) {
      return false;
    }
    return this.gameState.state.prompts.some(p => p.result === undefined);
  }

  private getScanUrl(item: BoardCardItem): string {
    const player = item.player === PlayerType.TOP_PLAYER
      ? this.topPlayer
      : this.bottomPlayer;

    if (!player) {
      return undefined;
    }
    const cardList = item.slot === SlotType.ACTIVE
      ? player.active
      : player.bench[item.index];

    const pokemonCard = cardList.getPokemonCard();
    // If the server has provided an artworks map on cardList, prefer that image
    const artworksMap = (cardList as any).artworksMap as { [code: string]: { imageUrl: string } } | undefined;
    if (pokemonCard && artworksMap && artworksMap[pokemonCard.fullName]?.imageUrl) {
      return artworksMap[pokemonCard.fullName].imageUrl;
    }
    return pokemonCard ? this.cardsBaseService.getScanUrl(pokemonCard) : undefined;
  }

  private createBoardCardItem(player: PlayerType, slot: SlotType, index: number = 0): BoardCardItem {
    const boardCardItem: BoardCardItem = { player, slot, index, scanUrl: undefined };

    const source = this.dnd.dragSource<BoardCardItem>(BoardCardType, {
      canDrag: () => {
        const isBottomOwner = this.bottomPlayer && this.bottomPlayer.id === this.clientId;
        const isTopOwner = this.topPlayer && this.topPlayer.id === this.clientId;
        const isOwner = isBottomOwner || isTopOwner;
        const isDeleted = this.gameState.deleted;
        const isMinimized = this.gameState.promptMinimized;
        return !this.effectPrompt?.pending && !isDeleted && isOwner && !isMinimized && !this.gameState.boardReadOnly && this.getScanUrl(boardCardItem) !== undefined;
      },
      beginDrag: () => {
        return { ...boardCardItem, scanUrl: this.getScanUrl(boardCardItem) };
      }
    });

    boardCardItem.source = source;

    return boardCardItem;
  }

  /**
   * Handle card click during normal gameplay or selection mode
   */
  public onCardClick(card: Card, cardList: CardList) {
    if (this.effectPrompt?.active && cardList instanceof PokemonCardList) { return; }
    // Get the current selection mode state
    let isSelectionMode = false;
    this.boardInteractionService.selectionMode$.subscribe(mode => {
      isSelectionMode = mode;
    }).unsubscribe(); // Immediately unsubscribe to avoid memory leaks

    // Check if we're in selection mode
    if (isSelectionMode) {
      // Handle board selection if in selection mode
      this.handleSelectionModeCardClick(card, cardList);
    } else {
      this.inspectBoardCard(card, cardList);
    }
  }

  /**
   * Handle card click during selection mode
   */
  private handleSelectionModeCardClick(card: Card, cardList: CardList) {
    // First, determine the target for the clicked card
    let player: PlayerType;
    let slot: SlotType;
    let index: number = 0;

    // Check if card is in top player's cards
    if (this.topPlayer && (
      (this.topPlayer.active === cardList) ||
      this.topPlayer.bench.includes(cardList as PokemonCardList) ||
      this.topPlayer.stadium === cardList
    )) {
      player = PlayerType.TOP_PLAYER;

      if (this.topPlayer.active === cardList) {
        slot = SlotType.ACTIVE;
      } else if (this.topPlayer.stadium === cardList) {
        slot = SlotType.BOARD;
      } else {
        slot = SlotType.BENCH;
        index = this.topPlayer.bench.indexOf(cardList as PokemonCardList);
      }
    }
    // Check if card is in bottom player's cards
    else if (this.bottomPlayer && (
      (this.bottomPlayer.active === cardList) ||
      this.bottomPlayer.bench.includes(cardList as PokemonCardList) ||
      this.bottomPlayer.stadium === cardList
    )) {
      player = PlayerType.BOTTOM_PLAYER;

      if (this.bottomPlayer.active === cardList) {
        slot = SlotType.ACTIVE;
      } else if (this.bottomPlayer.stadium === cardList) {
        slot = SlotType.BOARD;
      } else {
        slot = SlotType.BENCH;
        index = this.bottomPlayer.bench.indexOf(cardList as PokemonCardList);
      }
    } else {
      // Not a valid target for selection
      return;
    }

    const target: CardTarget = { player, slot, index };

    // Check if this target is eligible for selection
    if (this.boardInteractionService.isTargetEligible(target)) {
      this.boardInteractionService.toggleTarget(target);
    }
  }

  public onCardListClick(card: Card, cardList: CardList) {
    this.cardsBaseService.showCardInfoList({ card, cardList });
  }

  public onPrizeClick(player: Player, prize: CardList) {
    if (player?.id !== this.clientId) { return; }
    const owner = player.id === this.clientId;
    if (prize.cards.length === 0) {
      return;
    }
    const card = prize.cards[0];
    const facedown = prize.isSecret || (!prize.isPublic && !owner);
    this.cardsBaseService.showCardInfo({ card, facedown });
  }

  public onDeckClick(card: Card, cardList: CardList) {
    const owner = [this.topPlayer, this.bottomPlayer].find(player => player?.id === this.clientId);
    if (cardList !== owner?.deck || this.isZoneEmpty(cardList)) {
      return;
    }
    this.cardsBaseService.showCardInfoList({ card, cardList, facedown: false, pile: { kind: 'deck', ownerName: owner.name } });
  }

  public onDiscardClick(card: Card, cardList: CardList) {
    if (this.isZoneEmpty(cardList)) {
      return;
    }

    const owner = [this.bottomPlayer, this.topPlayer].find(player => player?.discard === cardList);
    const pile = { kind: 'discard' as const, ownerName: owner?.name };
    const isBottomOwner = owner === this.bottomPlayer && owner?.id === this.clientId;
    const game = this.gameState;

    if (!isBottomOwner || game.deleted || game.boardReadOnly) {
      this.cardsBaseService.showCardInfoList({ card, cardList, pile });
      return;
    }

    const player = PlayerType.BOTTOM_PLAYER;
    const slot = SlotType.DISCARD;

    const getDiscardAbilities = (selected: Card, names: string[]) => {
      const index = cardList.cards.indexOf(selected);
      if (this.gameState !== game || index === -1) return [];
      return this.gameService.getPokemonActions(game.gameId, { player, slot, index }, [], names).abilities;
    };
    this.cardsBaseService.showCardInfoList({ card, cardList, pile, getDiscardAbilities })
      .then(result => {
        if (!result?.ability || this.gameState !== game) {
          return;
        }
        const index = cardList.cards.indexOf(result.card);
        if (index === -1) return;
        const target: CardTarget = { player, slot, index };

        if (result.card.superType === SuperType.TRAINER) {
          this.gameService.trainerAbility(game.gameId, result.ability, target);
        } else if (result.card.superType === SuperType.ENERGY) {
          this.gameService.energyAbility(game.gameId, result.ability, target);
        } else {
          this.gameService.ability(game.gameId, result.ability, target);
        }
      });
  }

  public onActiveClick(card: Card, cardList: CardList) {
    this.inspectOwnBoardCard(card, cardList, SlotType.ACTIVE, 0);
  }

  public onBenchClick(card: Card, cardList: CardList, index: number) {
    this.inspectOwnBoardCard(card, cardList, SlotType.BENCH, index);
  }

  private inspectOwnBoardCard(card: Card, cardList: CardList, slot: SlotType, index: number) {
    let isSelectionMode = false;
    this.boardInteractionService.selectionMode$.subscribe(mode => isSelectionMode = mode).unsubscribe();
    if (isSelectionMode || this.effectPrompt?.pending || this.bottomPlayer?.id !== this.clientId
      || this.gameState.deleted || this.gameState.boardReadOnly || this.gameState.promptMinimized) {
      return this.onCardClick(card, cardList);
    }
    this.inspectBoardCard(card, cardList, { player: PlayerType.BOTTOM_PLAYER, slot, index });
  }

  private inspectBoardCard(card: Card, cardList: CardList, target?: CardTarget) {
    if (!(card instanceof PokemonCard) || !(cardList instanceof PokemonCardList) || cardList.getPokemonCard() !== card) {
      this.cardsBaseService.showCardInfo({ card, cardList });
      return;
    }

    const game = this.gameState;
    const gameId = game.gameId;
    const activeOwner = cardList === this.bottomPlayer?.active ? this.bottomPlayer
      : cardList === this.topPlayer?.active ? this.topPlayer : undefined;
    const retreatCost = activeOwner ? this.gameService.getRetreatCost(gameId, activeOwner.id) ?? card.retreat : undefined;
    const canRetreat = target?.slot === SlotType.ACTIVE && this.gameService.canStartRetreat(gameId);
    const checkPokemonActions = target
      ? (attacks: string[], abilities: string[]) => this.gameService.getPokemonActions(gameId, target, attacks, abilities)
      : undefined;
    const source = this.boardCards?.find(boardCard => boardCard.cardList === cardList)?.getPreviewSource();
    const layout = source?.layout ?? { width: 100, overlayWidth: '100px', opponentSide: cardList === this.topPlayer?.active };
    this.cardsBaseService.showCardInfo({
      card, cardList, presentation: 'pokemon', retreatCost, canRetreat, checkPokemonActions,
      previewOrigin: source && { element: source.element, bounds: source.element.getBoundingClientRect() },
      pokemonArtwork: { template: this.pokemonCardArtwork, context: { $implicit: cardList, layout } }
    })
      .then(result => {
        if (!result || !target || this.gameState !== game) {
          return;
        }
        if (result.ability) {
          this.gameService.ability(gameId, result.ability, target);
        } else if (result.attack) {
          this.gameService.attack(gameId, result.attack);
        } else if (result.retreat && canRetreat) {
          this.gameService.startRetreat(gameId);
        }
      });
  }

  get stadiumHalves(): Card[] {
    return (this.stadiumCard?.cards || []).slice().sort((a, b) => Number(a.setNumber) - Number(b.setNumber));
  }

  public stadiumArtwork(card: Card): string | undefined {
    const artworkMap = (this.stadiumCard as any)?.artworksMap;
    return artworkMap?.[card.fullName]?.imageUrl;
  }

  public onStadiumClick(card: Card) {
    const isBottomOwner = this.bottomPlayer && this.bottomPlayer.id === this.clientId;
    const isDeleted = this.gameState.deleted;

    if (!isBottomOwner || isDeleted || this.gameState.boardReadOnly) {
      return this.onCardClick(card, this.stadiumCard);
    }

    const options = { enableTrainer: true };
    this.cardsBaseService.showCardInfo({ card, cardList: this.stadiumCard, options })
      .then(result => {
        if (!result) {
          return;
        }

        // Use stadium card effect
        if (result.trainer) {
          this.gameService.stadium(this.gameState.gameId);
        }
      });
  }

  public onHandCardClick(card: Card, cardList: CardList, index: number) {
    const isBottomOwner = this.bottomPlayer && this.bottomPlayer.id === this.clientId;
    const isDeleted = this.gameState.deleted;

    if (!isBottomOwner || isDeleted || this.gameState.boardReadOnly) {
      return this.onCardClick(card, cardList);
    }
    const player = PlayerType.BOTTOM_PLAYER;
    const slot = SlotType.HAND;
    const target: CardTarget = { player, slot, index };

    const options = { enableAbility: { useFromHand: true }, enableAttack: false };
    this.cardsBaseService.showCardInfo({ card, cardList, options })
      .then(result => {
        if (!result) {
          return;
        }
        const gameId = this.gameState.gameId;

        if (result.ability) {
          this.gameService.ability(gameId, result.ability, target);
        }
      });
  }

  public onLostZoneClick(card: Card, cardList: CardList) {
    if (this.isZoneEmpty(cardList)) {
      return;
    }

    return this.onCardListClick(card, cardList);
  }

  /**
   * Get the count of remaining prizes for a player
   */
  public getPrizeCount(player: Player): number {
    if (!player || !player.prizes) {
      return 0;
    }
    return player.prizes.filter(prize => prize.cards.length > 0).length;
  }

  /**
   * Check if a zone is empty
   */
  public isZoneEmpty(cardList: CardList | undefined): boolean {
    return !cardList || !cardList.cards || cardList.cards.length === 0;
  }

  /**
   * Check if deck is empty
   */
  public isDeckEmpty(player: Player | undefined): boolean {
    return this.isZoneEmpty(player?.deck);
  }

  /**
   * Check if discard is empty
   */
  public isDiscardEmpty(player: Player | undefined): boolean {
    return this.isZoneEmpty(player?.discard);
  }

  /**
   * Check if lost zone is empty
   */
  public isLostZoneEmpty(player: Player | undefined): boolean {
    return this.isZoneEmpty(player?.lostzone);
  }

  /**
   * Check if prizes are empty
   */
  public isPrizesEmpty(player: Player | undefined): boolean {
    return this.getPrizeCount(player) === 0;
  }

  /**
   * Handle clicking on prizes zone in mobile compact view
   */
  /**
   * Handle clicking on the hand zone item to toggle hand visibility
   */
  public onHandToggleClick(): void {
    this.toggleHand.emit();
  }

  public onPrizesModalClick(player: Player) {
    if (player?.id !== this.clientId || !player?.prizes || player.prizes.length === 0 || this.isPrizesEmpty(player)) {
      return;
    }

    const isBottomOwner = player.id === this.clientId;
    const isDeleted = this.gameState.deleted;

    if (!isBottomOwner || isDeleted) {
      // For opponent's prizes, show the first card
      const firstPrize = player.prizes.find(prize => prize.cards.length > 0);
      if (firstPrize) {
        this.onPrizeClick(player, firstPrize);
      }
      return;
    }

    // For your own prizes, create a combined card list and show menu
    const allPrizeCards: Card[] = [];
    player.prizes.forEach(prize => {
      allPrizeCards.push(...prize.cards);
    });

    if (allPrizeCards.length === 0) {
      return;
    }

    const card = allPrizeCards[0];
    const prizeCardList: CardList = {
      cards: allPrizeCards,
      isPublic: false,
      isSecret: false
    } as CardList;

    this.cardsBaseService.showCardInfoList({ card, cardList: prizeCardList });
  }
}
