import { CardList, CardType, ChooseEnergyPrompt, ChoosePrizePrompt, GameMessage, Player, SelectOptionPrompt, State } from 'ptcg-server';
import { PromptChooseEnergyComponent } from './prompt-choose-energy/prompt-choose-energy.component';
import { PromptChoosePrizeComponent } from './prompt-choose-prize/prompt-choose-prize.component';
import { PromptSelectOptionComponent } from './prompt-select-option/prompt-select-option.component';
import { PromptComponent } from './prompt.component';

describe('prompt restoration lifecycle', () => {
  let component: PromptComponent;
  let callbacks: Array<() => void>;
  let previousWindow: PropertyDescriptor | undefined;
  let detectChanges: jasmine.Spy;

  beforeEach(() => {
    callbacks = [];
    previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {
      setTimeout: (callback: () => void) => { callbacks.push(callback); }
    } });
    detectChanges = jasmine.createSpy('detectChanges');
    component = new PromptComponent({ setPromptMinimized: () => {} } as any, { detectChanges } as any);
    component.clientId = 43;
  });

  afterEach(() => {
    if (previousWindow) { Object.defineProperty(globalThis, 'window', previousWindow); }
    else { delete (globalThis as any).window; }
  });

  function update(prompts: any[]): void {
    const previousValue = component.gameState;
    component.gameState = { localId: 1, promptMinimized: false, state: { prompts } } as any;
    component.ngOnChanges({ gameState: { previousValue } } as any);
  }

  function prompt(id: number): any { return { id, playerId: 43, type: 'Confirm', result: undefined }; }
  function flush(): void { callbacks.splice(0).forEach(callback => callback()); }

  it('does not resurrect a queued prompt after resetting to a board without prompts', () => {
    update([prompt(1)]);
    expect(callbacks.length).toBe(1);
    update([]);
    flush();
    expect(component.prompt).toBeUndefined();
    expect(component.animationState).toBe('exit');
    expect(detectChanges).not.toHaveBeenCalled();
  });

  it('shows only the latest prompt when a new attempt reuses a prompt ID', () => {
    const oldPrompt = prompt(1), newPrompt = prompt(1);
    update([oldPrompt]);
    update([]);
    update([newPrompt]);
    flush();
    expect(component.prompt).toBe(newPrompt);
    expect(component.isPromptVisible).toBe(true);
    expect(detectChanges.calls.count()).toBe(1);
  });

  it('keeps the latest prompt scheduled when another state update arrives before display', () => {
    update([prompt(1)]);
    const latest = prompt(1);
    update([latest]);
    flush();
    expect(component.prompt).toBe(latest);
    expect(detectChanges.calls.count()).toBe(1);
  });

  it('replaces a displayed board prompt when a subsequent card prompt reuses its ID', () => {
    const boardPrompt = { ...prompt(1), type: 'Choose pokemon' };
    update([boardPrompt]);
    flush();
    expect(component.prompt).toBe(boardPrompt);
    component.minimized = true;
    const cardPrompt = { ...prompt(1), type: 'Choose cards' };
    update([cardPrompt]);
    expect(component.prompt).toBeUndefined();
    flush();
    expect(component.prompt).toBe(cardPrompt);
    expect(component.minimized).toBe(false);
    expect(component.isPromptVisible).toBe(true);
    expect(detectChanges.calls.count()).toBe(2);
  });

  it('does not run a pending view callback after the prompt component is destroyed', () => {
    update([prompt(1)]);
    component.ngOnDestroy();
    flush();
    expect(component.prompt).toBeUndefined();
    expect(detectChanges).not.toHaveBeenCalled();
  });
});

describe('Prize card choices', () => {
  it('reads the requested player’s prizes, skips gaps in the wire indexes, and keeps choices during inspection', () => {
    const game = jasmine.createSpyObj('game', ['resolvePrompt', 'setPromptMinimized']);
    const component = new PromptChoosePrizeComponent(game);
    const state = new State();
    const player = new Player();
    const opponent = new Player();
    player.id = 8;
    opponent.id = 9;
    const privatePrize = Object.assign(new CardList(), { cards: [{}] });
    const publicPrize = Object.assign(new CardList(), { cards: [{}], isPublic: true });
    player.prizes = [publicPrize];
    opponent.prizes = [privatePrize, new CardList(), publicPrize];
    state.players = [player, opponent];
    component.gameState = { state, gameId: 3, localId: 1 } as any;
    component.prompt = new ChoosePrizePrompt(player.id, GameMessage.CHOOSE_PRIZE_CARD, {
      blocked: [0], useOpponentPrizes: true
    });
    component.prompt.id = 7;
    component.ngOnChanges({ prompt: {} } as any);

    const [blocked, empty, available] = component.slots;
    expect(blocked.prize).toBe(privatePrize);
    expect(blocked.faceDown).toBe(true);
    expect(empty.index).toBe(-1);
    expect(available.faceDown).toBe(false);
    component.toggle(blocked);
    component.toggle(empty);
    component.confirm();
    expect(game.resolvePrompt).not.toHaveBeenCalled();
    component.toggle(available);
    component.minimize();
    expect(game.setPromptMinimized).toHaveBeenCalledWith(1, true);
    component.ngOnChanges({ gameState: {} } as any);
    expect(component.isSelected(available)).toBe(true);
    component.confirm();
    expect(game.resolvePrompt).toHaveBeenCalledWith(3, 7, [1]);
  });
});

describe('Direct option prompts', () => {
  it('only dispatches enabled options or a cancellation the prompt allows', () => {
    const game = jasmine.createSpyObj('game', ['resolvePrompt']);
    const component = new PromptSelectOptionComponent(game, { instant: (key: string) => key } as any);
    component.gameState = { gameId: 5 } as any;
    const prompt = new SelectOptionPrompt(8, GameMessage.CHOOSE_OPTION, ['First', 'Second'], {
      allowCancel: false, disabled: [true, false]
    });
    prompt.id = 12;
    component.prompt = prompt;
    component.selectOption(0);
    component.cancel();
    expect(game.resolvePrompt).not.toHaveBeenCalled();
    component.selectOption(1);
    expect(game.resolvePrompt).toHaveBeenCalledWith(5, 12, 1);
    prompt.options.allowCancel = true;
    component.prompt = prompt;
    component.cancel();
    expect(game.resolvePrompt).toHaveBeenCalledWith(5, 12, null);
  });
});


describe('Choose Energy prompt lifecycle', () => {
  it('clears the selection and disables confirmation for each unpaid cost', () => {
    const game = { resolvePrompt: jasmine.createSpy('resolvePrompt') };
    const component = new PromptChooseEnergyComponent(game as any);
    component.gameState = { gameId: 99 } as any;
    const energy = [{ card: { fullName: 'Luminous Energy PAL' } as any, provides: [CardType.ANY] }];
    const prompt = new ChooseEnergyPrompt(1, GameMessage.CHOOSE_ENERGIES_TO_DISCARD, energy, [CardType.WATER]);
    prompt.id = 101;
    component.prompt = prompt;
    expect(component.isInvalid).toBe(true);
    component.onChange([0]);
    expect(component.isInvalid).toBe(false);
    component.confirm();
    expect(game.resolvePrompt).toHaveBeenCalledWith(99, 101, [0]);

    const next = new ChooseEnergyPrompt(1, GameMessage.CHOOSE_ENERGIES_TO_DISCARD, energy, [CardType.DARK]);
    next.id = 102;
    component.prompt = next;
    expect(component.isInvalid).toBe(true);
    component.cancel();
    expect(game.resolvePrompt).toHaveBeenCalledWith(99, 102, null);
  });
});
