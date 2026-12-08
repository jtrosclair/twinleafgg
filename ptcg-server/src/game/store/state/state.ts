import { Player } from './player';
import { Prompt } from '../prompts/prompt';
import { StateLog } from './state-log';
import { Rules } from './rules';
import { Attack, GameSettings, PokemonCard } from '../..';
import type { ActiveAbilityLockEntry } from './active-ability-lock-order';

export interface WinConditions {
  selfDeckOut?: boolean;
  mustLose?: boolean;
  cardsInDeck?: number;
}

/** Persist only active copied-attack lifecycles; absent on older snapshots. */
export interface CopiedAttackCheckpoint {
  copycatCard: PokemonCard;
  sourceCard: PokemonCard;
  playerId: number;
  attackIndex: number;
  selectedAttack?: Attack;
  endTurnsRemaining: number;
}

export enum GamePhase {
  WAITING_FOR_PLAYERS,
  SETUP,
  PLAYER_TURN,
  ATTACK,
  AFTER_ATTACK,
  CHOOSE_PRIZES,
  BETWEEN_TURNS,
  FINISHED
}

export enum GameWinner {
  NONE = -1,
  PLAYER_1 = 0,
  PLAYER_2 = 1,
  DRAW = 3
}

export class State {

  /** Oldest first, persisted when two Active Pokémon have competing locks. */
  public activeAbilityLockOrder?: ActiveAbilityLockEntry[];

  public copiedAttackCheckpoints?: CopiedAttackCheckpoint[];

  public cardNames: string[] = [];

  public logs: StateLog[] = [];

  public rules: Rules = new Rules();

  public prompts: Prompt<any>[] = [];

  public phase: GamePhase = GamePhase.WAITING_FOR_PLAYERS;

  public turn = 0;

  public activePlayer: number = 0;

  public winner: GameWinner = GameWinner.NONE;

  public players: Player[] = [];

  public skipOpponentTurn = false;

  public lastAttack: Attack | null = null;

  public playerLastAttack: { [playerId: number]: { attack: Attack, sourceCard: PokemonCard } } = {};

  public isSuddenDeath?: boolean;

  public benchSizeChangeHandled: boolean = false;

  public gameSettings: GameSettings = new GameSettings();

  public winConditions?: WinConditions;
  /** Opt-in private two-turn pilot. Stored on the board so undo preserves its fixed deadline. */
  public horrorHousePilot?: import('../../../client/horror-house-pilot').HorrorHousePilot;
}
