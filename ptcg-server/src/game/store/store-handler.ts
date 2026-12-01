import { State } from './state/state';

export interface StoreHandler {

  onStateChange(state: State): void;
  onPokemonKnockedOut?(cardId: number): void;

}
