import { Component, OnChanges, Input, Output, EventEmitter, OnDestroy, TemplateRef } from '@angular/core';
import { Attack, Card, CardType, SuperType, Stage, Power, PowerType, EnergyType, TrainerType, TrainerCard, PokemonCardList, EnergyCard, CardTag, PokemonCard, StateUtils } from 'ptcg-server';
import { MatDialog } from '@angular/material/dialog';
import { Subscription } from 'rxjs';

import { CardImagePopupComponent } from '../card-image-popup/card-image-popup.component';
import { SettingsService } from '../../services/settings.service';

export interface CardInfoPaneOptions {
  enableAbility?: {
    useWhenInPlay?: boolean;
    useFromHand?: boolean;
    useFromDiscard?: boolean;
  };
  enableAttack?: boolean;
  enableTrainer?: boolean;
}

export interface CardInfoPaneAction {
  card: Card;
  retreat?: boolean;
  attack?: string;
  ability?: string;
  trainer?: boolean;
  cardList?: PokemonCardList;
}

export type PokemonActionCheck = (attacks: string[], abilities: string[]) => { attacks: string[]; abilities: string[] };

export interface PokemonArtwork {
  template: TemplateRef<object>;
  context: object;
}

export interface DiscardActions {
  powers: Power[];
  enabled: string[];
}

function hasHp(obj: any): obj is { hp: number | string } {
  return obj && (typeof obj.hp === 'number' || typeof obj.hp === 'string');
}

function hasHpBonus(obj: any): obj is { hpBonus: number } {
  return obj && typeof obj.hpBonus === 'number';
}
@Component({
  selector: 'ptcg-card-info-pane',
  templateUrl: './card-info-pane.component.html',
  styleUrls: ['./card-info-pane.component.scss']
})
export class CardInfoPaneComponent implements OnChanges, OnDestroy {

  @Input() card: Card;
  @Input() facedown: boolean;
  @Input() cardList: PokemonCardList;
  @Input() options: CardInfoPaneOptions = {};
  @Input() pokemonInspector = false;
  @Input() pokemonArtwork?: PokemonArtwork;
  @Input() discardActions?: DiscardActions;
  @Input() retreatCost?: CardType[];
  @Input() canRetreat = false;
  @Input() checkPokemonActions?: PokemonActionCheck;
  @Output() action = new EventEmitter<CardInfoPaneAction>();

  public enabledAbilities: { [name: string]: boolean } = {};
  public showTags = false;
  public SuperType = SuperType;
  public Stage = Stage;
  public PowerType = PowerType;
  public EnergyType = EnergyType;
  public TrainerType = TrainerType;
  public CardTag = CardTag;
  public pokemon?: PokemonCard;
  public primaryType?: string;
  public inspectorAttacks: Attack[] = [];
  public inspectorPowers: Power[] = [];
  public availableAttacks = new Set<string>();
  public availablePowers = new Set<string>();
  public attachmentCards: Card[] = [];
  public selectedAttachment?: Card;

  private subscriptions: Subscription[] = [];

  // Constants for better maintainability
  private readonly SET_NUMBER_PADDING = {
    SINGLE_DIGIT: '00',
    DOUBLE_DIGIT: '0'
  };

  private characterNames = [
    "Marnie's",
    "Iono's",
    "Ethan's",
    "Steven's",
    "Cynthia's",
    "Arven's",
    "N's",
    "Hop's",
    "Team Rocket's",
    "Lillie's",
    "Larry's",
    "Misty's",
    "Brock's",
    "Blaine's",
    "Erika's",
    "Giovanni's",
    "Lt. Surge's",
    "Rocket's",
    "Sabrina's",
    "Koga's"
  ];

  parseCardName(name: string): { prefix: string | null, rest: string } {
    for (const character of this.characterNames) {
      if (name.startsWith(character)) {
        return {
          prefix: character,
          rest: name.substring(character.length).trim()
        };
      }
    }
    return {
      prefix: null,
      rest: name
    };
  }

  constructor(
    private dialog: MatDialog,
    private settingsService: SettingsService
  ) {
    this.subscriptions.push(
      this.settingsService.showTags$.subscribe(showTags => {
        this.showTags = showTags;
      })
    );
  }

  public clickAction(action: CardInfoPaneAction) {
    action.card = this.card;
    this.action.next(action);
  }

  public toggleAttachments(): void {
    if (this.selectedAttachment) {
      this.selectedAttachment = undefined;
      return;
    }

    const attached = new Set([...this.cardList.energies.cards, ...this.cardList.tools]);
    const stack = this.cardList.cards.filter(card => !attached.has(card)).reverse();
    this.attachmentCards = [...new Set([this.card, ...stack, ...attached])];
    this.selectedAttachment = this.card;
  }

  ngOnChanges() {
    if (this.discardActions) {
      this.primaryType = this.card instanceof PokemonCard ? CardType[this.card.cardType]?.toLowerCase() : undefined;
      this.inspectorPowers = this.discardActions.powers;
      this.availablePowers = new Set(this.discardActions.enabled);
      return;
    }
    if (this.pokemonInspector && this.card instanceof PokemonCard && this.cardList instanceof PokemonCardList) {
      this.pokemon = this.card;
      this.primaryType = CardType[this.cardList.cardTypes?.[0] ?? this.pokemon.cardType]?.toLowerCase();
      this.inspectorAttacks = this.getDisplayAttacks();
      this.inspectorPowers = this.getDisplayPowers();
      const available = this.checkPokemonActions?.(this.inspectorAttacks.map(attack => attack.name),
        this.inspectorPowers.filter(power => power.useWhenInPlay).map(power => power.name));
      this.availableAttacks = new Set(available?.attacks);
      this.availablePowers = new Set(available?.abilities);
      return;
    }
    // Build map of enabled powers
    if (this.options.enableAbility) {
      this.enabledAbilities = this.buildEnabledAbilities();
    }

    if (this.card) {
      let formattedSetNumber = this.card.setNumber;
      if (formattedSetNumber.length === 1) {
        formattedSetNumber = this.SET_NUMBER_PADDING.SINGLE_DIGIT + formattedSetNumber;
      } else if (formattedSetNumber.length === 2) {
        formattedSetNumber = this.SET_NUMBER_PADDING.DOUBLE_DIGIT + formattedSetNumber;
      }
    }
  }

  private buildEnabledAbilities(): { [name: string]: boolean } {
    const enabledAbilities: { [name: string]: boolean } = {};

    // Check if this card is a tool attached to a different Pokémon
    const tools = (this.cardList as any)?.tools || [];
    const isToolCard = tools.includes(this.card);

    // For Pokemon, use all aggregated powers (including tools, evolutions)
    if (this.card && this.card.superType === SuperType.POKEMON) {
      // If this is a Pokémon tool, disable all abilities
      if (isToolCard) {
        return enabledAbilities; // Return empty object - no abilities enabled
      }

      // Check if we're viewing a specific card from the evolution chain
      const isViewingSpecificCard = this.cardList && this.cardList.cards && this.cardList.cards.includes(this.card);

      if (isViewingSpecificCard) {
        // If viewing a specific card in the evolution chain, enable its own abilities plus tool abilities
        const powers = this.getDisplayPowers();
        powers.forEach(power => {
          if ((this.options.enableAbility?.useWhenInPlay && power.useWhenInPlay)
            || (this.options.enableAbility?.useFromDiscard && power.useFromDiscard)
            || (this.options.enableAbility?.useFromHand && power.useFromHand)) {
            enabledAbilities[power.name] = true;
          }
        });
        return enabledAbilities;
      }

      const powers = this.getDisplayPowers();
      powers.forEach(power => {
        if ((this.options.enableAbility?.useWhenInPlay && power.useWhenInPlay)
          || (this.options.enableAbility?.useFromDiscard && power.useFromDiscard)
          || (this.options.enableAbility?.useFromHand && power.useFromHand)) {
          enabledAbilities[power.name] = true;
        }
      });
      return enabledAbilities;
    }
    // For Trainer and Energy, keep existing logic
    if (this.card && (this.card.superType === SuperType.TRAINER || this.card.superType === SuperType.ENERGY)) {
      const trainerCard = this.card as TrainerCard;
      trainerCard.powers.forEach(power => {
        if ((this.options.enableAbility?.useWhenInPlay && power.useWhenInPlay)
          || (this.options.enableAbility?.useFromDiscard && power.useFromDiscard)
          || (this.options.enableAbility?.useFromHand && power.useFromHand)) {
          enabledAbilities[power.name] = true;
        }
      });
      const energyCard = this.card as EnergyCard;
      energyCard.powers.forEach(power => {
        if ((this.options.enableAbility?.useWhenInPlay && power.useWhenInPlay)
          || (this.options.enableAbility?.useFromDiscard && power.useFromDiscard)
          || (this.options.enableAbility?.useFromHand && power.useFromHand)) {
          enabledAbilities[power.name] = true;
        }
      });
    }
    return enabledAbilities;
  }

  public showCardImage(card: Card, facedown: boolean): Promise<void> {
    const dialog = this.dialog.open(CardImagePopupComponent, {
      maxWidth: '100%',
      data: { card, facedown, cardList: this.cardList }
    });

    return dialog.afterClosed().toPromise()
      .catch(() => false);
  }

  // Helper methods to reduce code duplication
  private isToolCard(): boolean {
    const tools = (this.cardList as any)?.tools || [];
    return tools.includes(this.card);
  }

  private isViewingSpecificCard(): boolean {
    return this.cardList && this.cardList.cards && this.cardList.cards.includes(this.card);
  }

  private getMainCard(): Card {
    const tools = (this.cardList as any)?.tools || [];
    return this.cardList.cards.filter(c =>
      c.superType === SuperType.POKEMON && !tools.includes(c)
    ).slice(-1)[0] || this.card;
  }

  private shouldShowAllStageAbilities(): boolean {
    return (this.cardList as any)?.showAllStageAbilities || false;
  }

  private addToolPowers(powers: any[], excludePokemon: boolean = true): any[] {
    const tools = (this.cardList as any)?.tools || [];
    for (const tool of tools) {
      if (tool.powers && tool.powers.length > 0) {
        const nonFossilPowers = tool.powers.filter(power => !power.isFossil);
        if (!excludePokemon || tool.superType !== SuperType.POKEMON) {
          powers = [...powers, ...nonFossilPowers];
        }
      }
    }
    return powers;
  }

  private addToolAttacks(attacks: any[], excludePokemon: boolean = true): any[] {
    const tools = (this.cardList as any)?.tools || [];
    for (const tool of tools) {
      if (tool.attacks && tool.attacks.length > 0) {
        if (!excludePokemon || tool.superType !== SuperType.POKEMON) {
          attacks = [...attacks, ...tool.attacks];
        }
      }
    }
    return attacks;
  }

  // Returns all relevant powers for display (main card, evolutions, tools)
  public getDisplayPowers(): any[] {
    if (!this.card) {
      return [];
    }
    if (this.card.superType === SuperType.POKEMON) {
      if (this.isToolCard()) {
        // If this card is a tool, just show its own powers
        return (this.card as any).powers || [];
      }

      if (this.cardList && this.cardList.cards && this.cardList.cards.length > 0) {
        if (this.isViewingSpecificCard()) {
          // If viewing a specific card in the evolution chain, show its own powers plus any tool powers
          const previousLevel = this.cardList instanceof PokemonCardList && this.card === this.cardList.getPokemonCard()
            ? StateUtils.getPreviousLevel(this.cardList) : undefined;
          const powers = [...(this.card.powers || []), ...(previousLevel?.powers ?? [])];
          return this.addToolPowers(powers);
        }

        // Find the main card (top evolution, last Pokemon in the stack)
        const mainCard = this.getMainCard();
        let powers = [...(mainCard.powers || [])];

        // Only show all evolutions' powers if showAllStageAbilities is true
        if (this.shouldShowAllStageAbilities()) {
          const tools = (this.cardList as any)?.tools || [];
          for (const card of this.cardList.cards) {
            if (card.superType === SuperType.POKEMON && card !== mainCard && !tools.includes(card)) {
              powers = [...powers, ...(card.powers || [])];
            }
          }
        }

        // Add powers from attached trainers/tools
        for (const card of this.cardList.cards) {
          if (card.superType === SuperType.TRAINER) {
            const nonFossilPowers = (card.powers || []).filter(power => !power.isFossil);
            powers = [...powers, ...nonFossilPowers];
          }
        }

        return this.addToolPowers(powers);
      }
      // Fallback: just use the card's own powers
      return (this.card as any).powers || [];
    }
    // For Trainer and Energy, just return the card's own powers
    return (this.card as any).powers || [];
  }

  // Returns all relevant attacks for display (main card, evolutions, tools)
  public getDisplayAttacks(): any[] {
    if (!this.card) {
      return [];
    }
    if (this.card.superType === SuperType.POKEMON) {
      if (this.isToolCard()) {
        // If this card is a tool, just show its own attacks
        return (this.card as any).attacks || [];
      }

      if (this.cardList && this.cardList.cards && this.cardList.cards.length > 0) {
        if (this.isViewingSpecificCard()) {
          // If viewing a specific card in the evolution chain, show its own attacks plus any tool attacks
          const previousLevel = this.cardList instanceof PokemonCardList && this.card === this.cardList.getPokemonCard()
            ? StateUtils.getPreviousLevel(this.cardList) : undefined;
          const attacks = [...(this.card.attacks || []), ...(previousLevel?.attacks ?? [])];
          return this.addToolAttacks(attacks);
        }

        const mainCard = this.getMainCard();
        let attacks = [...(mainCard.attacks || [])];

        if (this.shouldShowAllStageAbilities()) {
          const tools = (this.cardList as any)?.tools || [];
          for (const card of this.cardList.cards) {
            if (card.superType === SuperType.POKEMON && card !== mainCard && !tools.includes(card)) {
              attacks = [...attacks, ...(card.attacks || [])];
            }
          }
        }

        for (const card of this.cardList.cards) {
          if (card.superType === SuperType.TRAINER) {
            attacks = [...attacks, ...(card.attacks || [])];
          }
        }

        return this.addToolAttacks(attacks);
      }
      return (this.card as any).attacks || [];
    }
    // For Trainer and Energy, just return the card's own attacks
    return (this.card as any).attacks || [];
  }

  public getComputedHp(): number | null {
    if (!this.card || this.card.superType !== SuperType.POKEMON) return null;
    // Prefer computedHp from cardList, fallback to card.hp
    var hp: number = 0;
    if (hasHp(this.card)) {
      hp = Number(this.card.hp) || 0;
    }
    if (hasHpBonus(this.cardList)) {
      hp += this.cardList.hpBonus || 0;
    }
    return hp;
  }

  public getCurrentHp(): number | null {
    const computedHp = this.getComputedHp();
    const damage = (this.cardList && typeof this.cardList.damage === 'number') ? this.cardList.damage : 0;
    return computedHp !== null ? Math.max(0, computedHp - damage) : null;
  }

  public shouldEnableAttacks(): boolean {
    // If this is a Pokémon tool, disable attacks
    if (this.card && this.card.superType === SuperType.POKEMON && this.isToolCard()) {
      return false;
    }

    if (this.isViewingSpecificCard()) {
      // If viewing a specific card in the evolution chain, enable attacks if the card or its tools have attacks
      const attacks = this.getDisplayAttacks();
      return this.options.enableAttack && attacks.length > 0;
    }

    return this.options.enableAttack || false;
  }

  public getDisplayTags(): string[] {
    if (!this.showTags || !this.card || this.card.superType !== SuperType.POKEMON) {
      return [];
    }

    const pokemonCard = this.card as any;
    return pokemonCard.tags || [];
  }

  ngOnDestroy() {
    this.subscriptions.forEach(sub => sub.unsubscribe());
  }

}
