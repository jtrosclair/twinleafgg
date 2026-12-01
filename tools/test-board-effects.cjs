#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const { dragCard, fixture, serveRelease, source } = require('./test-card-selector.cjs');
const { StateSerializer } = source('game/serializer/state-serializer');
const { Munkidori } = source('sets/set-twilight-masquerade/munkidori');
const { Dragapultex } = source('sets/set-twilight-masquerade/dragapult-ex');
const { RagingBoltex } = source('sets/set-temporal-forces/raging-bolt-ex');
const { ArceusVSTAR } = source('sets/set-brilliant-stars/arceus-vstar');
const { Squirtle } = source('sets/set-base-set/squirtle');
const { Charmander } = source('sets/set-base-set/charmander');
const { Snorlax } = source('sets/set-pokemon-151/snorlax');
const { DarknessEnergy } = source('sets/set-scarlet-and-violet-energy/darkness-energy');
const { FireEnergy } = source('sets/set-base-set-energy/fire-energy');
const { PsychicEnergy } = source('sets/set-base-set-energy/psychic-energy');
const { LightningEnergy } = source('sets/set-base-set-energy/lightning-energy');
const { FightingEnergy } = source('sets/set-base-set-energy/fighting-energy');
const { JetEnergy } = source('sets/set-paldea-evolved/jet-energy');
const { UltraBall } = source('sets/set-scarlet-and-violet/ultra-ball');
const { WaterEnergy } = source('sets/set-base-set-energy/water-energy');
const { GrassEnergy } = source('sets/set-base-set-energy/grass-energy');
const { Drakloak } = source('sets/set-twilight-masquerade/drakloak');
const { Dreepy } = source('sets/set-twilight-masquerade/dreepy');
const { Budew } = source('sets/set-prismatic-evolution/budew');
const { Dusknoir } = source('sets/set-shrouded-fable/dusknoir');
const { Charizardex } = source('sets/set-obsidian-flames/charizard-ex');
const { Pidgeotex } = source('sets/set-obsidian-flames/pidgeot-ex');
const { GravityMountain } = source('sets/set-surging-sparks/gravity-mountain');
const { CardList } = source('game/store/state/card-list');
const { MegaKangaskhanex3MEG } = source('sets/set-mega-evolution/other-prints');
const { MegaLopunnyex3PFL } = source('sets/set-phantasmal-flames/other-prints');
const { AirBalloon } = source('sets/set-sword-and-shield/air-balloon');
const { Latiasex } = source('sets/set-surging-sparks/latias-ex');
const { BuddyBuddyPoffin } = source('sets/set-temporal-forces/buddy-buddy-poffin');
const { BuddyBuddyPoffinHR } = source('sets/set-twilight-masquerade/other-prints');
const { RareCandy } = source('sets/set-scarlet-and-violet/rare-candy');
const { Switch } = source('sets/set-scarlet-and-violet/switch');
const { LilliesDetermination } = source('sets/set-mega-evolution/lillies-determination');
const { Gengar } = source('sets/set-lost-origin/gengar');
const { SpecialCondition } = source('game/store/card/card-types');
const { ATTACK_RETREAT_LOCK_UNTIL_TARGET_END_TURN } = source('game/store/prefabs/retreat-lock-until-target-end-turn');

StateSerializer.setKnownCards([
  Munkidori, Dragapultex, RagingBoltex, ArceusVSTAR, Squirtle, Charmander, Snorlax, DarknessEnergy, FireEnergy,
  PsychicEnergy, LightningEnergy, FightingEnergy, JetEnergy, UltraBall, WaterEnergy, GrassEnergy,
  Drakloak, Dreepy, Budew, Dusknoir, Charizardex, Pidgeotex, GravityMountain,
  MegaKangaskhanex3MEG, MegaLopunnyex3PFL, AirBalloon, Latiasex,
  BuddyBuddyPoffin, BuddyBuddyPoffinHR, RareCandy, Switch, LilliesDetermination, Gengar
].map(Type => new Type()));

const viewports = [
  { width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 320, height: 568 }
];
function place(slot, Pokemon, energies, add) {
  slot.energies.cards = energies.map(add);
  slot.cards = [add(Pokemon), ...slot.energies.cards];
}

const stack = (fixtureCard, energies, fullBench = false) => fixture(false, ([player, opponent], add) => {
  place(player.active, fixtureCard, energies, add);
  place(player.bench[0], Snorlax, [FireEnergy, FireEnergy, JetEnergy], add);
  place(player.bench[1], Charmander, [JetEnergy], add);
  player.bench[0].damage = 50;
  opponent.active.cards = [add(ArceusVSTAR)];
  opponent.bench[0].cards = [add(Squirtle)];
  opponent.bench[1].cards = [add(Charmander)];
  if (fullBench) {
    place(player.bench[2], Munkidori, [DarknessEnergy], add);
    place(player.bench[3], ArceusVSTAR, [], add);
    place(player.bench[4], RagingBoltex, [], add);
    place(opponent.bench[2], Snorlax, [], add);
    place(opponent.bench[3], Munkidori, [DarknessEnergy], add);
    place(opponent.bench[4], RagingBoltex, [], add);
  }
});

async function currentState(page) {
  const state = await page.evaluate(() => window.__effectMessages.filter(message => message.type === 'StateUpdate').at(-1)
    .data.stateData);
  return new StateSerializer().deserialize(Buffer.from(state, 'base64').toString());
}

async function fromCard(page, click, action) {
  const active = page.locator('.ptcg-board-player:not(.upside-down) .ptcg-board-active .ptcg-board-card > ptcg-card').last();
  await click(active);
  const actionName = page.locator('.power-name, .attack-name').getByText(action, { exact: true });
  await click(actionName);
}

async function verifyPiles(browser, origin, viewport, theme) {
  const touch = viewport.width < 1000;
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(theme => {
    localStorage.setItem('prizemap:theme', theme);
    localStorage.setItem('language', 'en');
    window.__effectMessages = [];
    window.ReactNativeWebView = { postMessage: message => window.__effectMessages.push(JSON.parse(message)) };
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      if (window.__pileMotion && this.matches('.hand-inspector-art, .pokemon-inspector-art, .pokemon-inspector-sheet')) {
        animation.pause();
        animation.currentTime = 0;
        window.__pileMotion.push(animation);
      }
      return animation;
    };
  }, theme);
  const click = locator => touch ? locator.tap() : locator.click();
  const pile = page.locator('.pile-view');
  const filters = pile.getByRole('group', { name: 'Card type' });
  const cards = pile.locator('.pile-card');
  const content = pile.locator('.pile-content');
  const close = pile.getByRole('button', { name: 'Close', exact: true });
  const details = page.locator('ptcg-card-info-popup');
  const abilityDrawer = details.locator('.pokemon-inspector-sheet');
  const previewArt = details.locator('.hand-inspector-art, .pokemon-inspector-art');
  const settlePreview = () => page.waitForFunction(() => {
    const popup = document.querySelector('ptcg-card-info-popup');
    return popup && !popup.classList.contains('pokemon-inspector-awaiting-motion')
      && [...popup.querySelectorAll('.hand-inspector-art, .pokemon-inspector-art, .pokemon-inspector-sheet')]
        .every(part => part.getAnimations().length === 0);
  });
  const readDrawerType = ability => ability.evaluate(button => {
    const title = getComputedStyle(button.querySelector('.power-name'));
    const label = getComputedStyle(button.querySelector('.inspector-move-kind'));
    const description = getComputedStyle(button.querySelector('.inspector-move-text'));
    return { title: parseFloat(title.fontSize), label: parseFloat(label.fontSize),
      description: parseFloat(description.fontSize), lineHeight: parseFloat(description.lineHeight) };
  });
  const openPreview = async (thumbnail, hasDrawer = false) => {
    await thumbnail.scrollIntoViewIfNeeded();
    const source = await thumbnail.boundingBox();
    await page.evaluate(() => { window.__pileMotion = []; });
    await click(thumbnail);
    await page.waitForFunction(count => window.__pileMotion?.length === count, hasDrawer ? 2 : 1);
    assert.equal(await details.locator('.ptcg-card-info-text').count(), 0);
    assert.equal(await abilityDrawer.count(), hasDrawer ? 1 : 0);
    assert(await pile.locator('.pile-close').isHidden());
    const art = await previewArt.boundingBox();
    assert(Math.abs(art.x - source.x) < 1 && Math.abs(art.y - source.y) < 1 && Math.abs(art.width - source.width) < 1,
      'The preview zoom starts at the selected pile thumbnail.');
    if (hasDrawer) {
      const sheet = await abilityDrawer.boundingBox();
      assert(sheet.y >= viewport.height - 1, 'The discard Ability drawer slides up from the bottom.');
    }
    await page.evaluate(() => {
      for (const animation of window.__pileMotion) animation.play();
      delete window.__pileMotion;
    });
    await settlePreview();
  };
  const closePreview = async () => {
    await click(details.getByRole('button', { name: 'Close', exact: true }));
    await details.waitFor({ state: 'detached' });
  };
  const select = async name => {
    const filter = filters.getByRole('button', { name, exact: true });
    await click(filter);
    assert.equal(await filter.getAttribute('aria-pressed'), 'true');
  };
  const open = async (locator, title) => {
    await click(locator);
    await pile.getByRole('heading', { name: title, exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('.ptcg-pile-dialog .mat-dialog-container.ng-animating'));
    assert.equal(await filters.locator('[aria-pressed="true"]').count(), 1);
    assert.match(await filters.locator('[aria-pressed="true"]').innerText(), /^All/);
  };
  const capture = async name => {
    const dir = process.env.TWINLEAF_ACTION_SCREENSHOTS;
    if (!dir) return;
    await content.evaluate(async element => {
      const clip = element.getBoundingClientRect();
      const visibleImages = [...element.querySelectorAll('img.base-image')].filter(image => {
        const rect = image.getBoundingClientRect();
        return rect.top < clip.bottom && rect.bottom > clip.top;
      });
      await Promise.all(visibleImages.map(image => image.decode()));
    });
    await page.screenshot({ path: path.join(dir, `pile-${name}-${theme}-${viewport.width}.jpg`), quality: 90 });
  };
  const capturePreview = async name => {
    const dir = process.env.TWINLEAF_ACTION_SCREENSHOTS;
    if (!dir) return;
    await previewArt.evaluate(async art => {
      await Promise.all([...art.querySelectorAll('img.base-image')].map(image => image.decode()));
    });
    await page.screenshot({ path: path.join(dir, `pile-${name}-${theme}-${viewport.width}.jpg`), quality: 90 });
  };
  try {
    const state = fixture(false, ([player, opponent], add) => {
      place(player.active, Drakloak, [], add);
      player.discard.cards = [RareCandy, LilliesDetermination, BuddyBuddyPoffinHR, Switch, UltraBall,
        Gengar, Budew, BuddyBuddyPoffin].map(add);
      player.deck.cards.push(...Array.from({ length: 22 }, () => add(FireEnergy)));
      opponent.discard.cards = [add(Gengar), add(PsychicEnergy)];
    });
    await page.goto(origin + '/sandbox-viewer#' + state);
    await page.locator('.player-deck-count').waitFor();
    await page.waitForFunction(() => window.__effectMessages.some(message => message.type === 'StateUpdate'));
    const initial = await currentState(page);
    const yourDiscard = page.getByRole('button', { name: /^Your discard/ });
    const opponentDiscard = page.getByRole('button', { name: /^Opponent discard/ });
    const poffinCopies = cards.filter({ has: page.locator('img[alt="Buddy-Buddy Poffin"]') });

    await click(page.locator('.ptcg-board-player:not(.upside-down) .ptcg-board-active .ptcg-board-card > ptcg-card').last());
    await settlePreview();
    const boardType = await readDrawerType(abilityDrawer.getByRole('button', { name: /^Recon Directive/ }));
    assert(boardType.title >= 20 && boardType.label >= 13 && boardType.description >= 16);
    assert(boardType.lineHeight >= boardType.description * 1.35);
    await capturePreview('in-play-ability');
    await closePreview();

    await open(yourDiscard, 'Discard pile');
    assert.equal(await pile.locator('.pile-owner').innerText(), 'Player');
    assert.equal(await cards.count(), 8);
    assert.equal(await poffinCopies.count(), 2);
    assert.deepEqual(await cards.evaluateAll(elements => elements.map(button => button.getAttribute('aria-label'))),
      initial.players[0].discard.cards.map(card => card.name));
    const gridColumns = await pile.locator('.pile-grid').evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
    assert.equal(gridColumns, viewport.width < 650 ? 3 : 5);
    await capture('discard-all');

    await select('Trainers 6');
    assert.equal(await cards.count(), 5);
    const copies = pile.getByRole('button', { name: 'Buddy-Buddy Poffin, 2 copies', exact: true });
    assert.equal(await copies.locator('.pile-copy-count').innerText(), '2');
    await capture('discard-trainers');
    await openPreview(copies);
    assert(await previewArt.getByAltText('Buddy-Buddy Poffin', { exact: true }).isVisible());
    assert.equal(await details.getByRole('button').count(), 1);
    await capturePreview('poffin-preview');
    await closePreview();
    assert.equal(await filters.getByRole('button', { name: 'Trainers 6', exact: true }).getAttribute('aria-pressed'), 'true');
    await select('Pokémon 2');
    assert.equal(await cards.count(), 2);
    await select('Energy 0');
    assert.equal(await cards.count(), 0);
    assert(await pile.getByRole('status').getByText('No cards in this category.').isVisible());
    await capture('discard-empty');
    await select('All 8');
    assert.equal(await cards.count(), 8);
    await click(close);
    await pile.waitFor({ state: 'detached' });

    await open(opponentDiscard, 'Discard pile');
    assert.equal(await pile.locator('.pile-owner').innerText(), 'Opponent');
    await openPreview(pile.getByRole('button', { name: 'Gengar', exact: true }), true);
    assert(await abilityDrawer.getByRole('button', { name: /^Netherworld Gate/ }).isDisabled());
    await capturePreview('opponent-ability');
    await closePreview();
    await select('Energy 1');
    assert.equal(await cards.count(), 1);
    await click(close);
    await pile.waitFor({ state: 'detached' });
    assert.equal(await page.getByRole('button', { name: /^Opponent deck/ }).count(), 0);

    await open(page.locator('.player-deck-count'), 'Deck');
    assert.equal(await cards.count(), 33);
    const header = pile.locator('.pile-header');
    const [headerBox, closeBox] = await Promise.all([header.boundingBox(), close.boundingBox()]);
    assert(headerBox.y >= 0 && closeBox.y + closeBox.height <= viewport.height);
    await content.evaluate(element => { element.scrollTop = element.scrollHeight; });
    assert(await content.evaluate(element => element.scrollTop > 0));
    assert.deepEqual(await header.boundingBox(), headerBox);
    assert.deepEqual(await close.boundingBox(), closeBox);
    await select('Energy 30');
    assert.equal(await content.evaluate(element => element.scrollTop), 0);
    assert.equal(await cards.count(), 1);
    assert.equal(await pile.getByRole('button', { name: 'Fire Energy, 30 copies' }).locator('.pile-copy-count').innerText(), '30');
    await capture('deck-energy');
    await openPreview(pile.getByRole('button', { name: 'Fire Energy, 30 copies' }));
    assert(await previewArt.getByAltText('Fire Energy', { exact: true }).isVisible());
    await closePreview();
    await click(close);
    await pile.waitFor({ state: 'detached' });
    const after = await currentState(page);
    for (const zone of ['deck', 'discard']) {
      assert.deepEqual(after.players[0][zone].cards.map(card => card.id), initial.players[0][zone].cards.map(card => card.id));
    }

    await open(yourDiscard, 'Discard pile');
    await select('Pokémon 2');
    await openPreview(pile.getByRole('button', { name: 'Gengar', exact: true }), true);
    const ability = abilityDrawer.getByRole('button', { name: /^Netherworld Gate/ });
    assert(await ability.isEnabled());
    assert.deepEqual(await readDrawerType(ability), boardType, 'Discard and in-play abilities use the same typography.');
    await capturePreview('discard-ability');
    await click(ability);
    await pile.waitFor({ state: 'detached' });
    await page.locator('.ptcg-board-player:not(.upside-down) .ptcg-board-bench .ptcg-card-damage').getByText('30').waitFor();
    assert((await currentState(page)).players[0].bench.some(slot => slot.getPokemonCard()?.name === 'Gengar'));

    if (viewport.width === 390 && theme === 'dark') {
      const blocked = fixture(false, ([player], add) => {
        player.discard.cards = [add(Gengar)];
        for (const slot of player.bench) place(slot, Charmander, [], add);
      });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(origin + '/sandbox-viewer?discard-full=1#' + blocked);
      await open(yourDiscard, 'Discard pile');
      await page.evaluate(() => { window.__pileMotion = []; });
      await click(pile.getByRole('button', { name: 'Gengar', exact: true }));
      await abilityDrawer.waitFor();
      assert.equal(await page.evaluate(() => window.__pileMotion.length), 0);
      assert(await ability.isDisabled(), 'Gengar cannot use Netherworld Gate when its Bench is full.');
      await closePreview();
    }
    assert.deepEqual(errors, []);
    return { scenario: 'Deck and discard filters, grouping and card inspection', viewport, theme };
  } finally {
    await page.close();
  }
}

async function verifyInspectors(browser, origin, viewport, theme, reducedMotion = 'no-preference') {
  const touch = viewport.width < 1000;
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch, reducedMotion });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(theme => {
    localStorage.setItem('prizemap:theme', theme);
    localStorage.setItem('language', 'en');
    window.__effectMessages = [];
    window.ReactNativeWebView = { postMessage: message => window.__effectMessages.push(JSON.parse(message)) };
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      if (window.__inspectorMotion && this.matches('.pokemon-inspector-art, .pokemon-inspector-sheet')) {
        animation.pause();
        animation.currentTime = 0;
        window.__inspectorMotion.push(animation);
      }
      return animation;
    };
  }, theme);
  const click = locator => touch ? locator.tap() : locator.click();
  const capture = async name => {
    const dir = process.env.TWINLEAF_ACTION_SCREENSHOTS;
    if (!dir) return;
    if (name !== 'failed') {
      await page.waitForFunction(() => {
        const images = [...document.querySelectorAll(
          '.pokemon-inspector-art .ptcg-board-card > ptcg-card img.base-image, .pokemon-inspector-art .tool-overlap img.base-image, ' +
          '.pokemon-inspector-selected-art img.base-image, .hand-inspector-art img.base-image'
        )];
        const list = document.querySelector('.pokemon-inspector-attachment-list');
        if (list) {
          const rail = list.getBoundingClientRect();
          for (const image of list.querySelectorAll('img.base-image')) {
            const card = image.getBoundingClientRect();
            if (card.right > rail.left && card.left < rail.right) images.push(image);
          }
        }
        return images.length && images.every(image => image.complete && image.naturalWidth > 0);
      });
    }
    await page.screenshot({ path: path.join(dir, `inspector-${name}-${theme}-${viewport.width}.jpg`),
      animations: 'disabled', quality: 86 });
  };
  const popup = page.locator('ptcg-card-info-popup');
  const owner = page.locator('.ptcg-board-player:not(.upside-down)');
  const close = async () => {
    await click(popup.getByRole('button', { name: 'Close', exact: true }));
    await popup.waitFor({ state: 'detached' });
  };
  const open = async (locator, animatedCard) => {
    const origin = animatedCard && await animatedCard.boundingBox();
    if (origin) await page.evaluate(() => { window.__inspectorMotion = []; });
    await click(locator);
    await popup.waitFor();
    if (origin) {
      await page.waitForFunction(() => !document.querySelector('.pokemon-inspector-awaiting-motion'));
      const frame = time => popup.evaluate((element, time) => {
        const animations = window.__inspectorMotion;
        for (const animation of animations) animation.currentTime = time * animation.effect.getTiming().duration;
        const box = selector => element.querySelector(selector).getBoundingClientRect().toJSON();
        return {
          animations: animations.map(animation => animation.effect.getTiming().duration),
          art: box('.pokemon-inspector-art .ptcg-board-card'),
          sheet: box('.pokemon-inspector-sheet'),
          height: document.documentElement.clientHeight
        };
      }, time);
      const start = await frame(0);
      if (reducedMotion === 'reduce') {
        assert.deepEqual(start.animations, [], 'Reduced motion opens the Pokémon inspector without a transition.');
        assert(await animatedCard.isVisible());
        assert(start.art.width > origin.width && start.sheet.top < start.height);
      } else {
        assert.equal(start.animations.length, 2);
        assert.equal(start.animations[0], start.animations[1], 'Card and drawer use the same opening duration.');
        assert(Math.abs(start.art.left - origin.x) < 1 && Math.abs(start.art.top - origin.y) < 1
          && Math.abs(start.art.width - origin.width) < 1 && Math.abs(start.art.height - origin.height) < 1,
        `The enlarged artwork starts at the tapped card: ${JSON.stringify({ start: start.art, origin })}`);
        assert(start.sheet.top >= start.height - 1, 'The drawer starts below the bottom of the viewport.');
        assert(await animatedCard.isHidden(), 'Only the moving copy is visible during the transition.');
        const middle = await frame(.35);
        assert(middle.art.width > start.art.width && middle.sheet.top < start.sheet.top,
          'The card grows while the drawer rises.');
        if (process.env.TWINLEAF_ACTION_SCREENSHOTS && [390, 844, 1280].includes(viewport.width)) {
          await popup.locator('.pokemon-inspector-art .ptcg-board-card > ptcg-card img.base-image').last()
            .evaluate(image => image.decode());
          const side = await animatedCard.evaluate(card => card.closest('.ptcg-board-player').classList.contains('upside-down'))
            ? 'opponent' : 'own';
          await page.screenshot({ path: path.join(process.env.TWINLEAF_ACTION_SCREENSHOTS,
            `inspector-motion-${side}-${theme}-${viewport.width}.jpg`), quality: 88 });
        }
      }
      await page.evaluate(() => {
        for (const animation of window.__inspectorMotion) animation.play();
        delete window.__inspectorMotion;
      });
    }
    await page.waitForFunction(() => {
      const container = document.querySelector('.ptcg-card-inspector-dialog mat-dialog-container');
      return container && !container.classList.contains('ng-animating')
        && !container.querySelector('.pokemon-inspector-awaiting-motion')
        && new DOMMatrix(getComputedStyle(container).transform).isIdentity
        && [...container.querySelectorAll('.pokemon-inspector-art, .pokemon-inspector-sheet')]
          .every(part => !part.getAnimations().some(animation => animation.playState === 'running'));
    });
    if (origin) assert(await animatedCard.isVisible(), 'The board card is restored after the opening animation.');
    const dialog = await popup.boundingBox();
    assert(dialog && dialog.x >= -1 && dialog.y >= -1 && dialog.x + dialog.width <= viewport.width + 1
      && dialog.y + dialog.height <= viewport.height + 1, `Inspector fits ${viewport.width}×${viewport.height}`);
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
  };
  const action = name => popup.getByRole('button', { name, exact: false });
  const retreat = popup.getByRole('button', { name: 'Retreat', exact: true });
  const assertNoBenchRetreat = async () => {
    assert.equal(await popup.getByText('Retreat Cost', { exact: true }).count(), 0);
    assert.equal(await retreat.count(), 0);
  };
  const header = button => button.locator('.pokemon-inspector-move-header').evaluate(node => getComputedStyle(node).backgroundColor);
  const attachments = popup.getByRole('button', { name: 'Attached Cards', exact: true });
  const attachmentList = popup.getByRole('group', { name: 'Attached Cards', exact: true });
  const pokemonDetails = popup.getByRole('button', { name: 'Pokémon details', exact: true });
  const artFrame = popup.locator('.pokemon-inspector-art');
  const artwork = popup.locator('.pokemon-inspector-art .ptcg-board-card');
  const selectAttachment = async name => {
    const card = attachmentList.getByRole('button', { name, exact: true });
    const cardFrame = await artFrame.boundingBox();
    const drawer = popup.locator('.pokemon-inspector-sheet');
    const drawerFrame = await drawer.boundingBox();
    await click(card);
    await artFrame.locator('.pokemon-inspector-selected-art').getByAltText(name, { exact: true }).waitFor();
    assert.equal(await card.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await artFrame.boundingBox(), cardFrame, 'Selecting a thumbnail keeps the art frame in place.');
    assert.deepEqual(await drawer.boundingBox(), drawerFrame, 'Selecting a thumbnail keeps the attachment drawer in place.');
  };
  const layerPositions = (card, layers) => card.evaluate((element, selectors) => {
    const frame = element.getBoundingClientRect();
    return selectors.flatMap(selector => [...element.querySelectorAll(selector)].map(layer => {
      const box = layer.getBoundingClientRect();
      return [(box.left - frame.left) / frame.width, (box.top - frame.top) / frame.width,
        box.width / frame.width, box.height / frame.width];
    }));
  }, layers);
  const assertScaledLayers = async (card, layers) => {
    const board = await layerPositions(card, layers);
    const preview = await layerPositions(artwork, layers);
    assert.equal(preview.length, board.length);
    for (const [index, position] of board.entries()) {
      assert(position.every((value, coordinate) => Math.abs(value - preview[index][coordinate]) < .015),
        `Layer ${index} must keep the same placement and proportions in the enlarged board card`);
    }
  };
  try {
    const state = fixture(false, ([player, opponent], add) => {
      place(player.active, Dragapultex, [FireEnergy], add);
      place(player.bench[0], Drakloak, [FireEnergy, PsychicEnergy], add);
      player.bench[0].cards.unshift(add(Dreepy));
      place(player.bench[1], Munkidori, [DarknessEnergy], add);
      player.bench[0].damage = 20;
      player.hand.cards.unshift(add(MegaLopunnyex3PFL));
      place(opponent.active, MegaKangaskhanex3MEG, [FireEnergy, FireEnergy, FireEnergy], add);
      const tool = add(AirBalloon);
      opponent.active.cards.push(tool);
      opponent.active.tools.push(tool);
      opponent.bench[0].cards = [add(Budew)];
    });
    await page.goto(origin + '/sandbox-viewer#' + state);
    const bench = owner.locator('.ptcg-board-bench ptcg-board-card');
    const drakloakBoard = bench.nth(0).locator('.ptcg-board-card');
    const drakloak = drakloakBoard.locator(':scope > ptcg-card').last();
    await drakloak.waitFor();
    const damageFace = locator => locator.evaluate(element => {
      const style = getComputedStyle(element);
      return ['background-image', 'border-color', 'color', 'font-family', 'font-weight', 'text-shadow']
        .map(property => style.getPropertyValue(property));
    });
    const boardDamageFace = await damageFace(drakloakBoard.locator('.ptcg-card-damage'));
    const boardBadges = await drakloakBoard.evaluate(card => {
      const width = card.getBoundingClientRect().width;
      const damage = card.querySelector('.ptcg-card-damage').getBoundingClientRect();
      const hp = card.querySelector('.ptcg-card-hp');
      return { width, damage: damage.width, damageHeight: damage.height, hpSize: parseFloat(getComputedStyle(hp).fontSize) };
    });
    assert(Math.abs(boardBadges.damage - Math.max(boardBadges.width * .25, 13)) < 1);
    assert(Math.abs(boardBadges.damageHeight - boardBadges.damage) < 1);
    assert(Math.abs(boardBadges.hpSize - Math.max(9, Math.min(boardBadges.width * .155, 23))) < 1);
    await open(drakloak, drakloakBoard);
    if (touch) {
      await page.waitForFunction(portrait => {
        const sheet = document.querySelector('.pokemon-inspector-sheet')?.getBoundingClientRect();
        return sheet && Math.abs(sheet.bottom - innerHeight) <= 1
          && (!portrait || (sheet.left <= 1 && Math.abs(sheet.right - innerWidth) <= 1));
      }, viewport.height > viewport.width);
    }
    await artwork.waitFor();
    await page.waitForFunction(() => {
      const frame = document.querySelector('.pokemon-inspector-art');
      const card = frame?.querySelector('.ptcg-board-card');
      return card && Math.abs(card.getBoundingClientRect().width - frame.getBoundingClientRect().width) < 1;
    });
    await assertScaledLayers(drakloakBoard, ['.ptcg-card-hp', '.ptcg-card-damage', '.ptcg-energy-cards ptcg-card']);
    assert.deepEqual(await damageFace(artwork.locator('.ptcg-card-damage')), boardDamageFace,
      'Damage counters use the same appearance on the board and in the preview.');
    const recon = action(/^Recon Directive/);
    const headbutt = action(/^Dragon Headbutt/);
    assert(await recon.isEnabled());
    assert(await headbutt.isDisabled(), 'A Benched Pokémon cannot use a normal attack even with sufficient Energy.');
    const { labelColor, labelBackground, labelBorder } = await recon.locator('.inspector-ability-label').evaluate(label => {
      const style = getComputedStyle(label);
      return { labelColor: style.color, labelBackground: style.backgroundColor, labelBorder: style.borderTopWidth };
    });
    assert.equal(labelColor, theme === 'light' ? 'rgb(180, 35, 24)' : 'rgb(252, 165, 165)');
    assert.equal(labelBackground, 'rgba(0, 0, 0, 0)');
    assert.equal(labelBorder, '0px');
    const attackAlignment = await headbutt.evaluate(attack => {
      const title = attack.querySelector('.attack-name');
      const firstEnergy = attack.querySelector('.inspector-energy ptcg-energy');
      return title.getBoundingClientRect().left + parseFloat(getComputedStyle(title).paddingLeft)
        - firstEnergy.getBoundingClientRect().left;
    });
    assert(Math.abs(attackAlignment) < 1, 'Attack Energy starts at the same left edge as its name.');
    await assertNoBenchRetreat();
    assert.equal(await popup.locator('.pokemon-inspector').getAttribute('data-pokemon-type'), 'dragon');
    assert.equal(await artwork.locator('.ptcg-energy-cards ptcg-card').count(), 2);
    if (viewport.width === 588 && viewport.height === 1280) {
      const { drawer, art, stats, ability, attack, closeButton } = await popup.evaluate(element => {
        const box = selector => element.querySelector(selector).getBoundingClientRect().toJSON();
        return {
          drawer: box('.pokemon-inspector-sheet'),
          art: box('.pokemon-inspector-art'),
          stats: box('.pokemon-inspector-stats'),
          ability: box('.pokemon-inspector-move'),
          attack: box('.pokemon-inspector-move.has-damage'),
          closeButton: box('.pokemon-close-button')
        };
      });
      assert(drawer.top >= 805 && drawer.top <= 855, 'The full-size drawer begins near the reference’s lower third.');
      assert(drawer.top - art.bottom >= 35 && drawer.top - art.bottom <= 100, 'The card sits close above the drawer.');
      assert(stats.height >= 68 && stats.height <= 78, 'The matchup strip has its own full row.');
      assert(ability.height >= 140 && attack.height >= 76, 'The ability and attack use separate, roomy action cards.');
      assert(closeButton.width >= drawer.width - 2 && closeButton.height >= 68, 'Close spans the drawer footer.');
    }
    const dragon = await header(recon);
    const neutral = await header(headbutt);
    assert.notEqual(dragon, neutral);
    await capture('own-drakloak');
    const bounds = await popup.boundingBox();
    const drawerSurface = () => popup.locator('.pokemon-inspector-sheet').evaluate(node => getComputedStyle(node).backgroundColor);
    const originalSurface = await drawerSurface();
    const switchTheme = theme => page.evaluate(theme => {
      window.dispatchEvent(new CustomEvent('prizemap-theme-change', { detail: theme }));
    }, theme);
    await switchTheme(theme === 'light' ? 'dark' : 'light');
    assert.notEqual(await drawerSurface(), originalSurface);
    assert.deepEqual(await popup.boundingBox(), bounds, 'Changing theme must preserve inspector geometry.');
    await switchTheme(theme);
    if (!touch) {
      await recon.hover();
      const hovered = await header(recon);
      assert.notEqual(hovered, dragon);
      await capture('own-drakloak-hover');
      await page.mouse.down();
      assert.notEqual(await header(recon), hovered);
      await capture('own-drakloak-active');
      await headbutt.hover();
      await page.mouse.up();
    }
    await click(attachments);
    await attachmentList.waitFor();
    assert.equal(await page.locator('mat-dialog-container').count(), 1, 'Attachments stay in the existing inspector.');
    const drakloakThumbnail = attachmentList.getByRole('button', { name: 'Drakloak', exact: true });
    assert.equal(await drakloakThumbnail.getAttribute('aria-pressed'), 'true');
    assert.equal(await attachmentList.getByRole('button').count(), 4);
    assert.equal(await recon.count(), 0, 'The attachment list replaces the action drawer.');
    if (touch && viewport.height > viewport.width) {
      await page.waitForFunction(() => {
        const frame = document.querySelector('.pokemon-inspector-art');
        const card = frame.querySelector('.ptcg-board-card');
        return Math.abs(frame.getBoundingClientRect().width - card.getBoundingClientRect().width) < 1;
      });
      const badgeLeft = await artwork.locator('.ptcg-energy-cards ptcg-card').first().evaluate(badge => {
        const { left, width, height } = badge.getBoundingClientRect();
        const radius = parseFloat(getComputedStyle(badge).clipPath.replace('circle(', '')) / 100;
        return left + width / 2 - radius * Math.hypot(width, height) / Math.SQRT2;
      });
      assert(badgeLeft >= 0, 'The enlarged Pokémon leaves room for the Energy badge at the screen edge.');
    }
    await capture('attachments-pokemon');
    await selectAttachment('Dreepy');
    await capture('attachment-evolution');
    await selectAttachment('Fire Energy');
    await click(drakloakThumbnail);
    await artwork.waitFor();
    assert.equal(await drakloakThumbnail.getAttribute('aria-pressed'), 'true');
    await click(pokemonDetails);
    await attachmentList.waitFor({ state: 'detached' });
    assert(await recon.isEnabled());
    await close();

    if (viewport.width === 390 && theme === 'dark' && reducedMotion !== 'reduce') {
      await page.evaluate(() => { window.__inspectorMotion = []; });
      await click(drakloak);
      await page.waitForFunction(() => window.__inspectorMotion.length === 2);
      assert(await drakloakBoard.isHidden());
      await page.touchscreen.tap(2, 2);
      await popup.waitFor({ state: 'detached' });
      assert(await drakloakBoard.isVisible(), 'Dismissing mid-transition restores the board card.');
      await page.evaluate(() => { delete window.__inspectorMotion; });
    }

    await open(bench.nth(1).locator('.ptcg-board-card > ptcg-card').last());
    assert(await action(/^Adrena-Brain/).isEnabled());
    assert.notEqual(await header(action(/^Adrena-Brain/)), dragon, 'A Psychic Pokémon uses a distinct header color.');
    await capture('own-psychic');
    if (viewport.width === 320) {
      const drawer = popup.locator('.pokemon-inspector-sheet');
      const drawerBefore = await drawer.boundingBox();
      await action(/^Mind Bend/).scrollIntoViewIfNeeded();
      assert(await drawer.locator('.pokemon-inspector-details').evaluate(details => details.scrollTop > 0));
      assert.deepEqual(await drawer.boundingBox(), drawerBefore, 'Scrolling choices keeps the drawer and footer anchored.');
    }
    await close();

    await open(owner.locator('.ptcg-board-active .ptcg-board-card > ptcg-card').last());
    assert(await action(/^Phantom Dive/).isDisabled(), 'An attack with an unpaid cost is disabled on the Active as well.');
    await close();

    const opponent = page.locator('.ptcg-board-player.upside-down');
    const opponentActive = opponent.locator('.ptcg-board-active .ptcg-board-card');
    const balloon = '.tool-overlap[data-name="Air Balloon"]';
    if (viewport.width === 588 && process.env.TWINLEAF_ACTION_SCREENSHOTS) {
      await opponentActive.scrollIntoViewIfNeeded();
      await opponentActive.locator(`${balloon} img.base-image`).evaluate(image => image.decode());
      const box = await opponentActive.boundingBox();
      await page.screenshot({ path: path.join(process.env.TWINLEAF_ACTION_SCREENSHOTS, `air-balloon-on-board-${theme}.png`),
        clip: { x: box.x - 11, y: box.y - 8, width: box.width + 22, height: box.height + 34 }, animations: 'disabled' });
    }
    await open(opponentActive.locator(':scope > ptcg-card').last(), opponentActive);
    assert(await action(/^Run Errand/).isDisabled());
    assert(await action(/^Rapid-Fire Combo/).isDisabled());
    assert(await retreat.isDisabled());
    assert.equal(await retreat.locator('.ptcg-energy[type="colorless"]').count(), 1, 'Air Balloon reduces the displayed cost.');
    assert.equal(await header(action(/^Run Errand/)), neutral);
    await assertScaledLayers(opponentActive, [balloon, '.ptcg-energy-cards ptcg-card', '.ptcg-card-hp']);
    const toolFace = card => card.locator(balloon).evaluate(tool => ({
      clip: getComputedStyle(tool).clipPath,
      image: tool.querySelector('img.base-image').getAttribute('src')
    }));
    assert.deepEqual(await toolFace(artwork), await toolFace(opponentActive), 'The preview uses the on-board Tool artwork and crop.');
    await capture('opponent');
    await click(attachments);
    await attachmentList.waitFor();
    assert.equal(await attachmentList.getByRole('button', { name: 'Fire Energy', exact: true }).count(), 3);
    assert.equal(await attachmentList.getByRole('button', { name: 'Air Balloon', exact: true }).count(), 1);
    assert.equal(await retreat.count(), 0);
    await selectAttachment('Air Balloon');
    if (viewport.width === 320) {
      assert(await attachmentList.evaluate(list => list.scrollLeft > 0), 'The rail scrolls to reveal the last attachment.');
    }
    await capture('attachment-tool');
    await close();

    await open(opponent.locator('.ptcg-board-bench .ptcg-board-card > ptcg-card').first());
    await assertNoBenchRetreat();
    await close();

    await open(page.locator('.hand-card[aria-label^="Mega Lopunny ex"]'));
    assert(await popup.locator('.hand-inspector-art img[alt="Mega Lopunny ex"]').isVisible());
    assert.equal(await popup.locator('.pokemon-inspector-sheet, .board-card-preview, .ptcg-card-info-text').count(), 0);
    assert.equal(await popup.getByRole('button').count(), 1, 'A hand preview with no playable actions only shows Close.');
    assert(await popup.getByRole('button', { name: 'Close', exact: true }).locator('.hand-close-icon').isVisible());
    await capture('hand-lopunny');
    await close();

    const before = await currentState(page);
    assert.equal(before.players[0].deck.cards.length, 11, 'Opening inspectors must leave the original state intact.');
    assert.equal(before.prompts.filter(prompt => prompt.result === undefined).length, 0);
    await open(drakloak);
    await click(recon);
    await popup.waitFor({ state: 'detached' });
    const prompt = page.locator('ptcg-prompt-choose-cards');
    await prompt.waitFor();
    await dragCard(page, prompt.getByRole('button', { name: /^Inspect Squirtle/ }), prompt.locator('.selection-slot'), touch);
    await click(prompt.getByRole('button', { name: 'Confirm', exact: true }));
    await prompt.waitFor({ state: 'detached' });
    await open(drakloak);
    assert(await recon.isDisabled(), 'Using Recon Directive disables it for the rest of the turn.');
    await capture('own-spent-ability');
    if (touch && viewport.height > viewport.width) {
      await page.touchscreen.tap(2, 2);
      await popup.waitFor({ state: 'detached' });
    } else {
      await close();
    }
    assert.deepEqual(errors, []);
    return { scenario: 'Board and hand card inspectors', viewport, theme, reducedMotion };
  } catch (error) {
    await capture('failed').catch(screenshotError => console.warn(screenshotError.message));
    throw error;
  } finally { await page.close(); }
}

async function verifyRetreatActions(browser, origin, theme) {
  const page = await browser.newPage({ viewport: { width: 588, height: 1280 }, hasTouch: true, isMobile: true });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(theme => {
    localStorage.setItem('prizemap:theme', theme);
    localStorage.setItem('language', 'en');
    window.__effectMessages = [];
    window.ReactNativeWebView = { postMessage: message => window.__effectMessages.push(JSON.parse(message)) };
  }, theme);

  const cases = [
    { name: 'skyliner', latias: true, energy: 0, cost: 0, enabled: true },
    { name: 'locked', latias: true, energy: 0, cost: 0, enabled: false },
    { name: 'asleep', latias: true, energy: 0, cost: 0, enabled: false },
    { name: 'insufficient-energy', energy: 2, cost: 3, enabled: false },
    { name: 'enough-energy', energy: 3, cost: 3, enabled: true },
    { name: 'empty-bench', energy: 3, cost: 3, enabled: false }
  ];
  const playerBoard = page.locator('.ptcg-board-player:not(.upside-down)');
  const artwork = playerBoard.locator('.ptcg-board-active .ptcg-board-card > ptcg-card').last();
  const popup = page.locator('ptcg-card-info-popup');
  const retreat = popup.getByRole('button', { name: 'Retreat', exact: true });
  const capture = async name => {
    const dir = process.env.TWINLEAF_ACTION_SCREENSHOTS;
    if (!dir) return;
    await popup.locator('.pokemon-inspector-art .ptcg-board-card > ptcg-card img.base-image')
      .evaluate(image => image.decode());
    await page.screenshot({ path: path.join(dir, `retreat-${name}-${theme}.jpg`), animations: 'disabled', quality: 86 });
  };
  try {
    for (const scenario of cases) {
      const state = fixture(false, ([player, opponent], add) => {
        place(player.active, MegaKangaskhanex3MEG, Array(scenario.energy).fill(FireEnergy), add);
        if (scenario.name !== 'empty-bench') {
          place(player.bench[0], scenario.latias ? Latiasex : Budew, [], add);
        }
        if (scenario.name === 'locked') {
          player.active.marker.addMarker(ATTACK_RETREAT_LOCK_UNTIL_TARGET_END_TURN, opponent.active.getPokemonCard(), 'attack', 'pokemon');
        }
        if (scenario.name === 'asleep') player.active.addSpecialCondition(SpecialCondition.ASLEEP);
      });
      await page.goto(`${origin}/sandbox-viewer?retreat=${scenario.name}#${state}`);
      await artwork.tap();
      await retreat.waitFor();
      assert.equal(await retreat.locator('.ptcg-energy[type="colorless"]').count(), scenario.cost, scenario.name);
      assert.equal(await retreat.getAttribute('aria-description'), `Retreat Cost ${scenario.cost}`);
      assert.equal(await retreat.isEnabled(), scenario.enabled, scenario.name);
      assert.equal(await popup.getByText('Retreat Cost', { exact: true }).count(), 0);
      if (['skyliner', 'insufficient-energy', 'enough-energy'].includes(scenario.name)) await capture(scenario.name);

      if (scenario.name === 'skyliner') {
        await retreat.tap();
        const selection = page.locator('.ptcg-board-selection-overlay');
        await selection.waitFor();
        await playerBoard.locator('.ptcg-board-bench .ptcg-board-card > ptcg-card').first().tap();
        await selection.locator('.confirm-button').tap();
        await selection.waitFor({ state: 'detached' });
        const settled = await currentState(page);
        assert.equal(settled.players[0].active.getPokemonCard().name, 'Latias ex');
        assert.equal(settled.players[0].discard.cards.length, 0, 'Free retreat spends no Energy.');
        await artwork.tap();
        assert(await retreat.isDisabled(), 'A free retreat still counts as the retreat for the turn.');
        assert.equal(await retreat.getAttribute('aria-description'), 'Retreat Cost 0');
        await capture('already-used');
      }
    }
    assert.deepEqual(errors, []);
    return { scenario: 'Effective retreat cost and eligibility', theme, checks: cases.length + 1 };
  } finally {
    await page.close();
  }
}

async function verify(browser, origin, viewport, theme, flow) {
  const touch = viewport.width < 1000;
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const click = locator => touch ? locator.tap() : locator.click();
  const dock = page.locator('.effect-dock');
  const target = (opponent, name) => page.locator(opponent ? '.ptcg-board-player.upside-down' : '.ptcg-board-player:not(.upside-down)')
    .getByRole('button', { name: 'Select ' + name, exact: true });
  const inspect = () => dock.getByRole('button', { name: 'Inspect board', exact: true });
  const capture = async name => {
    const dir = process.env.TWINLEAF_ACTION_SCREENSHOTS;
    if (dir) await page.screenshot({ path: path.join(dir, `effect-${name}-${theme}-${viewport.width}.png`), animations: 'disabled' });
  };
  await page.addInitScript(theme => {
    localStorage.setItem('prizemap:theme', theme);
    localStorage.setItem('language', 'en');
    window.__effectMessages = [];
    window.ReactNativeWebView = { postMessage: message => window.__effectMessages.push(JSON.parse(message)) };
  }, theme);

  try {
    await page.goto(origin + '/sandbox-viewer#' + flow.state);
    await fromCard(page, click, flow.action);
    await dock.waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    assert.equal(await page.locator('ptcg-hand').count(), 0);
    assert.equal(await page.locator('.ptcg-prompt-container-wrapper').count(), 0);
    const geometry = async () => page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return [...document.querySelectorAll('.ptcg-board-bench, .ptcg-board-active, .effect-dock')]
        .map(element => element.getBoundingClientRect().toJSON());
    });
    const [panel, opposingActive, opposingBench, ownActive, ownBench] = await geometry();
    const center = ({ left, width }) => left + width / 2;
    assert(Math.abs(center(opposingActive) - center(ownActive)) <= 1,
      'Both Actives stay on the same centerline during effects');
    assert(opposingBench.bottom <= opposingActive.top + 1 && opposingActive.bottom <= ownActive.top + 1
      && ownActive.bottom <= ownBench.top + 1, 'Both Actives stay vertically stacked between the Benches during effects');
    if (viewport.width >= 700 && viewport.height > viewport.width) {
      const cardFaceWidths = zone => page.locator(`${zone} .ptcg-board-card > ptcg-card img.base-image`)
        .evaluateAll(cards => cards.map(card => card.getBoundingClientRect().width));
      const [activeFaces, benchFaces] = await Promise.all([
        cardFaceWidths('.ptcg-board-active'), cardFaceWidths('.ptcg-board-bench')
      ]);
      assert.equal(activeFaces.length, 2);
      assert(benchFaces.length > 0 && Math.min(...activeFaces) > Math.max(...benchFaces),
        'Both Active card faces stay larger than Bench card faces');
      assert(ownBench.bottom <= panel.top + 1, 'The effect tray leaves the full player Bench visible');
    }
    assert(panel.x >= 0 && panel.right <= viewport.width && panel.bottom <= viewport.height, 'Effect dock fits the viewport');
    const effectButton = page.locator('button.effect-target').first();
    const targetBox = await effectButton.boundingBox();
    assert(targetBox.width >= 30 && targetBox.height >= 40, 'A target uses the card face as the tap area');
    const initial = await geometry();
    async function switchTheme(to) {
      await page.evaluate(to => window.dispatchEvent(new CustomEvent('prizemap-theme-change', { detail: to })), to);
      assert.equal(await page.locator('html').getAttribute('data-theme'), to);
      assert.deepEqual(await geometry(), initial, 'Switching theme must not move the playmat or dock');
      const border = await effectButton.evaluate(button => getComputedStyle(button).borderColor);
      assert.equal(border, to === 'light' ? 'rgb(109, 40, 217)' : 'rgb(196, 181, 253)');
    }
    await switchTheme(theme === 'dark' ? 'light' : 'dark');
    await switchTheme(theme);
    if (!touch) {
      await effectButton.hover();
      assert.equal(await effectButton.evaluate(button => getComputedStyle(button).borderStyle), 'solid');
      await page.keyboard.press('Tab');
      await effectButton.focus();
      assert.equal(await effectButton.evaluate(button => getComputedStyle(button).outlineStyle), 'solid');
      await effectButton.blur();
    }

    const inspectAndReturn = async () => {
      await click(inspect());
      await dock.waitFor({ state: 'detached' });
      assert.equal(await page.locator('.effect-target,.preview-damage,.phantom-instruction').count(), 0);
      assert(await page.locator('ptcg-hand .hand-card').first().isVisible(), 'Inspect exposes the read-only hand');
      assert.equal(await page.locator('ptcg-hand .playable-arrow').count(), 0);
      await click(page.getByRole('button', { name: 'Return to selection', exact: true }));
      await dock.waitFor();
    };

    const token = value => dock.getByRole('button', { name: String(value), exact: true }).first();
    const bank = async () => (await dock.locator('button.counter-handle').allTextContents()).map(Number);
    const playerBench = page.locator('.ptcg-board-player:not(.upside-down) .ptcg-board-bench');
    const opponentBench = page.locator('.ptcg-board-player.upside-down .ptcg-board-bench');
    const damage = async (board, index = 0) => Number((await board.locator('ptcg-board-card').nth(index)
      .locator('.ptcg-card-damage').allTextContents())[0] || 0);
    const focusedDamage = () => damage(dock.locator('.counter-focus'));
    const assertFocusFits = async () => {
      if (viewport.width < 700 || viewport.height > 500) return;
      const [panel, , , , ownBench] = await geometry();
      assert(ownBench.bottom <= panel.top + 1, 'The preview must leave the lower Bench visible in landscape');
    };
    const undo = dock.getByRole('button', { name: 'Undo last placement', exact: true });
    const opponentActive = page.locator('.ptcg-board-player.upside-down .ptcg-board-active .ptcg-board-card');
    const drag = (value, to, valid = true, snapshot) => dragCard(page, token(value), to, touch, true,
      '.damage-token-preview', async preview => {
        assert.equal(await preview.innerText(), String(value));
        const style = await preview.evaluate(element => ({
          hitTest: getComputedStyle(element).pointerEvents,
          layer: getComputedStyle(element.closest('dnd-preview-renderer')).zIndex
        }));
        assert.equal(style.hitTest, 'none');
        assert.equal(style.layer, '1600');
        if (valid) {
          const hovered = to.and(page.locator('.effect-target-over'));
          await hovered.waitFor();
          const alpha = await hovered.evaluate(element => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 1;
            const context = canvas.getContext('2d');
            context.fillStyle = getComputedStyle(element).backgroundColor;
            context.fillRect(0, 0, 1, 1);
            return context.getImageData(0, 0, 1, 1).data[3];
          });
          assert(alpha > 0 && alpha < 96, 'The drop highlight must keep the Pokémon artwork visible');
        } else {
          assert.equal(await page.locator('.effect-target-over').count(), 0);
        }
        if (snapshot) await capture(snapshot);
      });

    if (flow.action === 'Adrena-Brain') {
      const ok = dock.getByRole('button', { name: 'OK', exact: true });
      assert(await ok.isDisabled());
      assert.equal(await page.locator('button.effect-target').count(), 1, 'Only the damaged source is eligible');
      await capture('transfer-source');
      await click(target(false, 'Snorlax'));
      assert.deepEqual(await bank(), [10, 20]);
      assert.equal(await focusedDamage(), 50);
      await assertFocusFits();
      await click(token(10));
      assert.equal(await token(10).getAttribute('aria-pressed'), 'true');
      await click(target(true, 'Arceus VSTAR'));
      assert.deepEqual(await bank(), [10, 10], 'Spending 10 splits the remaining 20');
      assert.equal(await focusedDamage(), 40);
      assert.equal(Number(await opponentActive.locator('.ptcg-card-damage').innerText()), 10);
      assert(await ok.isEnabled(), 'One placed counter is enough to confirm');
      await click(undo);
      assert.deepEqual(await bank(), [10, 20]);
      assert.equal(await focusedDamage(), 50);
      assert(await ok.isDisabled());
      await drag(20, target(true, 'Squirtle'), true, 'transfer-drag');
      assert.equal(await target(true, 'Arceus VSTAR').count(), 0, 'A transfer has one destination');
      assert.deepEqual(await bank(), [10]);
      assert.equal(await focusedDamage(), 30);
      await drag(10, opponentActive, false);
      assert.deepEqual(await bank(), [10]);
      assert.equal(await damage(opponentBench), 20);
      await drag(10, target(true, 'Squirtle'));
      assert.deepEqual(await bank(), []);
      assert.equal(await focusedDamage(), 20);
      assert.equal(await damage(opponentBench), 30);
      await click(undo);
      assert.equal(await damage(playerBench), 30);
      await capture('transfer-destination');
      await inspectAndReturn();
      assert.deepEqual(await bank(), [10]);
      assert.equal(await focusedDamage(), 30);
      assert(await ok.isEnabled());
      await click(ok);
      await dock.waitFor({ state: 'detached' });
      const state = await currentState(page);
      assert.equal(state.players[0].bench[0].damage, 30);
      assert.equal(state.players[1].active.damage, 0);
      assert.equal(state.players[1].bench[0].damage, 20);
    } else if (flow.action === 'Phantom Dive') {
      assert(await undo.isDisabled());
      assert.equal(await page.locator('button.effect-target').count(), 5);
      assert.equal(await dock.getByRole('button', { name: /^(OK|Done)$/ }).count(), 0);
      assert.deepEqual(await bank(), [10, 20, 30]);
      const portrait = viewport.width <= 650 && viewport.width < viewport.height;
      if (portrait) {
        const attacker = await page.locator('.ptcg-board-player:not(.upside-down) .ptcg-board-active ptcg-board-card').boundingBox();
        const instruction = await page.locator('.phantom-instruction').boundingBox();
        const inspectRect = await inspect().boundingBox();
        const bankRect = await dock.locator('.counter-bank').boundingBox();
        const tokenRect = await token(10).locator('.damage-token').boundingBox();
        assert(await dock.locator('.counter-focus').isHidden(), 'The portrait tray contains only controls');
        assert(Math.abs(attacker.x + attacker.width / 2 - (ownActive.left + ownActive.width / 2)) <= 2
          && attacker.y >= ownActive.top && attacker.y + attacker.height <= ownActive.bottom + 1,
          'The attacking card stays in its normal Active slot');
        const playerCards = await playerBench.locator(':scope > .ptcg-board-drop-target:not(.bench-slot-empty)').evaluateAll(cards =>
          cards.map(card => card.getBoundingClientRect().toJSON()));
        const firstRowBottom = Math.max(...playerCards.filter(card => card.bottom < instruction.y + 1).map(card => card.bottom));
        const secondRowTop = Math.min(...playerCards.filter(card => card.top > instruction.y + instruction.height - 1).map(card => card.top));
        assert(Number.isFinite(firstRowBottom) && Number.isFinite(secondRowTop)
          && firstRowBottom <= instruction.y + 1 && instruction.y + instruction.height <= secondRowTop + 1
          && playerCards.every(card => card.bottom <= instruction.y + 1 || card.top >= instruction.y + instruction.height - 1),
          'The instruction sits between the two Bench rows without covering cards');
        const rails = await page.locator('.player-prizes,.player-discard').evaluateAll(elements =>
          elements.map(element => element.getBoundingClientRect().toJSON()));
        assert(rails.every(rail => rail.bottom <= instruction.y + 1), 'The instruction leaves both pile controls clear');
        assert(ownBench.bottom <= inspectRect.y + 1 && inspectRect.y + inspectRect.height <= bankRect.y + 1,
          'Inspect Board and the token tray sit below the board');
        assert(inspectRect.x < viewport.width / 4 && tokenRect.width >= Math.min(viewport.width * .22, viewport.height * .11)
          && bankRect.y >= viewport.height * .8,
          'Mobile has a left-aligned Inspect Board control and large draggable tokens at the bottom');
        const benchRows = await opponentBench.locator('button.effect-target').evaluateAll(buttons => {
          const rows = new Map();
          for (const button of buttons) {
            const top = Math.round(button.getBoundingClientRect().top);
            rows.set(top, (rows.get(top) || 0) + 1);
          }
          return [...rows.entries()].sort(([a], [b]) => a - b).map(([, count]) => count);
        });
        assert.deepEqual(benchRows, [2, 3], 'The opposing Bench places its fuller row nearest the Active');
      } else {
        assert(await dock.locator('.counter-focus img[alt="Dragapult ex"]').isVisible());
        await assertFocusFits();
      }
      await drag(30, opponentActive, false);
      assert.deepEqual(await bank(), [10, 20, 30]);
      assert(await undo.isDisabled());
      await drag(30, target(true, 'Squirtle'));
      assert.deepEqual(await bank(), [10, 20]);
      assert.equal(await damage(opponentBench), 30);
      await click(undo);
      assert.deepEqual(await bank(), [10, 20, 30]);
      await drag(10, target(true, 'Squirtle'), true, 'distribute-drag');
      assert.deepEqual(await bank(), [10, 20, 20]);
      await drag(20, target(true, 'Charmander'));
      assert.equal(await damage(opponentBench, 1), 20);
      await click(undo);
      assert.deepEqual(await bank(), [10, 20, 20]);
      assert.equal(await damage(opponentBench, 1), 0);
      await drag(20, target(true, 'Charmander'));
      await capture('distribute');
      await inspectAndReturn();
      await click(target(true, 'Squirtle'));
      assert.deepEqual(await bank(), [10, 10]);
      if (portrait) await capture('phantom-mobile-two-tokens');
      await drag(10, target(true, 'Charmander'));
      assert.deepEqual(await bank(), [10]);
      await drag(10, target(true, 'Charmander'));
      await dock.waitFor({ state: 'detached' });
      const state = await currentState(page);
      assert.equal(state.players[1].active.damage, 200);
      assert.equal(state.players[1].bench[0].damage, 20);
      assert.equal(state.players[1].bench[1].damage, 40);
    } else {
      const done = dock.getByRole('button', { name: 'Done', exact: true });
      const stage = name => dock.getByRole('button', { name: new RegExp('^Stage one ' + name) });
      const fire = stage('Fire Energy');
      await capture('discard-source');
      assert(await done.isEnabled(), 'Discarding zero is legal');
      assert.equal(await target(false, 'Charmander').count(), 0, 'Special Energy alone is ineligible');
      await click(target(false, 'Raging Bolt ex'));
      await click(stage('Lightning Energy'));
      await click(dock.getByRole('button', { name: 'Close Energy picker' }));
      await click(target(false, 'Snorlax'));
      assert.equal(await dock.getByRole('button', { name: /Jet Energy/ }).count(), 0);
      assert.match(await fire.getAttribute('aria-label'), /2 available/);
      await click(fire);
      await click(fire);
      assert(await fire.isDisabled());
      assert.equal(await page.locator('ptcg-board .ptcg-energy-cards [data-name="Fire Energy"]').count(), 2,
        'Staging does not mutate the underlying attachment stack');
      if (viewport.width > 700) {
        const picker = await dock.boundingBox();
        assert(picker.height <= (viewport.height < 500 ? 96 : 205), 'The Energy picker leaves the playmat available');
        const button = await done.boundingBox();
        assert(button.y + button.height <= picker.y + picker.height, 'Done stays inside the dock');
      }
      await capture('discard-picker');
      await inspectAndReturn();
      const unstage = dock.getByRole('button', { name: /^Return one Fire Energy to Snorlax/ });
      await click(unstage);
      assert.match(await fire.getAttribute('aria-label'), /1 available/);
      await click(fire);
      assert.equal(await unstage.getAttribute('aria-label'), 'Return one Fire Energy to Snorlax (2 staged)');
      await click(done);
      await dock.waitFor({ state: 'detached' });
      const state = await currentState(page);
      assert.equal(state.players[1].active.damage, 210);
      assert.deepEqual(state.players[0].discard.cards.map(card => card.name).sort(), ['Fire Energy', 'Fire Energy', 'Lightning Energy']);
      assert.deepEqual(state.players[0].bench[0].cards.map(card => card.name), ['Snorlax', 'Jet Energy']);
    }
    assert.deepEqual(errors, []);
    return { action: flow.action, viewport, theme };
  } catch (error) {
    await capture(flow.action + '-failed');
    throw error;
  } finally {
    await page.close();
  }
}

async function verifyEndTurn(browser, origin, viewport, theme) {
  const touch = viewport.width < 1000;
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch });
  const click = locator => touch ? locator.tap() : locator.click();
  const button = page.locator('.player-end-turn');
  const deck = page.locator('.player-deck-count');
  const dialog = page.getByRole('dialog', { name: 'End turn without attacking?' });
  const dir = process.env.TWINLEAF_ACTION_SCREENSHOTS;
  const errors = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(theme => {
    localStorage.setItem('language', 'en');
    localStorage.setItem('prizemap:theme', theme);
    window.__effectMessages = [];
    window.ReactNativeWebView = { postMessage: message => window.__effectMessages.push(JSON.parse(message)) };
  }, theme);
  try {
    await page.goto(origin + '/sandbox-viewer?puzzleBoardReview=1#' + stack(RagingBoltex, [LightningEnergy, FightingEnergy]));
    await button.waitFor();
    assert(await button.isEnabled());
    const above = await button.boundingBox(), below = await deck.boundingBox();
    assert(Math.abs(above.x - below.x) < 1 && above.y + above.height < below.y, 'End turn sits directly above Deck');
    assert(above.x >= 0 && above.y >= 0 && above.x + above.width <= viewport.width
      && above.y + above.height <= viewport.height, 'End turn fits on screen');
    const before = await currentState(page);
    if (!touch) { await button.hover(); }
    if (dir) { await page.screenshot({ path: path.join(dir, `end-turn-${theme}-${viewport.width}.png`) }); }
    await click(button);
    await dialog.waitFor();
    if (dir) { await page.screenshot({ path: path.join(dir, `end-turn-dialog-${theme}-${viewport.width}.png`) }); }
    await click(dialog.getByRole('button', { name: 'Keep playing', exact: true }));
    await dialog.waitFor({ state: 'detached' });
    assert(await button.isEnabled());
    assert.equal((await currentState(page)).turn, before.turn);
    assert.equal(await page.evaluate(() => window.__effectMessages.filter(message => message.type === 'TurnEnd').length), 0);
    await click(button);
    await click(dialog.getByRole('button', { name: 'End turn', exact: true }));
    await page.waitForFunction(() => window.__effectMessages.some(message => message.type === 'TurnEnd'));
    assert(await button.isDisabled());
    assert.equal((await currentState(page)).activePlayer, 1);
    assert.equal(await page.evaluate(() => window.__effectMessages.filter(message => message.type === 'TurnEnd').length), 1);
    assert.deepEqual(errors, []);
    return { scenario: 'End turn above Deck with confirmation', viewport, theme };
  } finally {
    await page.close();
  }
}

async function verifyEdges(browser, origin) {
  const page = await browser.newPage({ viewport: viewports[0] });
  page.setDefaultTimeout(12000);
  const click = locator => locator.click();
  const dock = page.locator('.effect-dock');
  await page.addInitScript(() => {
    localStorage.setItem('language', 'en');
    window.__effectMessages = [];
    window.ReactNativeWebView = { postMessage: message => window.__effectMessages.push(JSON.parse(message)) };
    window.__knockoutCount = 0;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      if (this.matches('.board-knockout-card')) window.__knockoutCount++;
      return animate.apply(this, args);
    };
  });
  try {
    await page.goto(origin + '/sandbox-viewer#' + fixture(false, ([player, opponent], add) => {
      place(player.active, Dragapultex, [FireEnergy, PsychicEnergy], add);
      opponent.active.cards = [add(ArceusVSTAR)];
    }));
    await fromCard(page, click, 'Phantom Dive');
    await page.waitForFunction(() => window.__effectMessages.some(message => message.type === 'TurnEnd'));
    assert.equal(await dock.count(), 0);
    assert.equal((await currentState(page)).players[1].active.damage, 200);
    assert.equal(await page.evaluate(() => window.__knockoutCount), 0);

    await page.goto(origin + '/sandbox-viewer#' + stack(RagingBoltex, [LightningEnergy, FightingEnergy]));
    await fromCard(page, click, 'Bellowing Thunder');
    await click(dock.getByRole('button', { name: 'Done', exact: true }));
    await dock.waitFor({ state: 'detached' });
    const state = await currentState(page);
    assert.equal(state.players[0].discard.cards.length, 0);
    assert.equal(state.players[1].active.damage, 0);
    assert.equal(await page.evaluate(() => window.__knockoutCount), 0);
  } finally {
    await page.close();
  }
}

async function verifyKnockout(browser, origin, viewport, theme, reducedMotion = 'no-preference', directAttack = false) {
  const touch = viewport.width < 1000;
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch, reducedMotion });
  const click = locator => touch ? locator.tap() : locator.click();
  const dock = page.locator('.effect-dock');
  const active = page.locator('.ptcg-board-player.upside-down .ptcg-board-active .ptcg-board-card');
  const bench = page.locator('.ptcg-board-player.upside-down .ptcg-board-bench .ptcg-board-card');
  const ghost = page.locator('.board-knockout-card');
  const promoting = page.locator('.board-promotion-card');
  const screenshotDir = process.env.TWINLEAF_KNOCKOUT_SCREENSHOTS;
  const errors = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(theme => {
    localStorage.setItem('prizemap:theme', theme);
    localStorage.setItem('language', 'en');
    window.__effectMessages = [];
    window.ReactNativeWebView = { postMessage: message => window.__effectMessages.push(JSON.parse(message)) };
    window.__knockouts = [];
    window.__promotions = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      const track = this.matches('.board-knockout-card') ? window.__knockouts
        : this.matches('.board-promotion-card') ? window.__promotions : null;
      if (track) {
        animation.pause();
        animation.currentTime = 0;
        track.push(animation);
      }
      return animation;
    };
  }, theme);
  try {
    const action = directAttack ? 'Jet Headbutt' : 'Bellowing Thunder';
    const data = directAttack ? fixture(false, ([player, opponent], add) => {
      place(player.active, Dragapultex, [FireEnergy], add);
      place(player.bench[0], Snorlax, [], add);
      place(opponent.active, ArceusVSTAR, [], add);
      opponent.active.damage = 230;
      place(opponent.bench[0], Squirtle, [], add);
      place(opponent.bench[1], Charmander, [], add);
    }) : stack(RagingBoltex, [LightningEnergy, FightingEnergy]);
    await page.goto(origin + '/sandbox-viewer?puzzleBoardReview=1#' + data);
    if (!directAttack) {
      await fromCard(page, click, action);
      await click(page.getByRole('button', { name: 'Select Raging Bolt ex' }));
      await click(dock.getByRole('button', { name: /^Stage one Lightning Energy/ }));
      await click(dock.getByRole('button', { name: /^Stage one Fighting Energy/ }));
      await click(page.getByRole('button', { name: 'Select Snorlax' }));
      const fire = dock.getByRole('button', { name: /^Stage one Fire Energy/ });
      await click(fire);
      await click(fire);
    }
    const scan = active.locator(':scope > ptcg-card img.base-image');
    await scan.evaluate(image => image.decode());
    const before = await active.boundingBox();
    assert(before);
    const previousBench = Object.fromEntries(await bench.evaluateAll(cards => cards.flatMap(card => {
      const image = card.querySelector(':scope > ptcg-card img.base-image');
      return image ? [[image.alt, card.getBoundingClientRect().toJSON()]] : [];
    })));
    if (directAttack) {
      await fromCard(page, click, action);
    } else {
      await click(dock.getByRole('button', { name: 'Done', exact: true }));
    }
    await page.waitForFunction(() => window.__effectMessages.some(message => message.type === 'TurnEnd'));
    await page.locator('ptcg-card-info-popup').waitFor({ state: 'detached' });
    const afterKnockout = await currentState(page);
    assert.equal(afterKnockout.players[0].discard.cards.length, directAttack ? 0 : 4);
    assert.equal(afterKnockout.players[0].prizes.filter(prize => prize.cards.length).length, 1);
    assert(afterKnockout.players[1].discard.cards.some(card => card.name === 'Arceus VSTAR'));
    const promoted = afterKnockout.players[1].active.getPokemonCard().name;
    assert(['Squirtle', 'Charmander'].includes(promoted));
    if (directAttack) assert.equal(promoted, 'Charmander');
    assert.equal(afterKnockout.prompts.filter(prompt => prompt.result === undefined).length, 0);
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);

    if (reducedMotion === 'reduce') {
      assert.equal(await page.evaluate(() => window.__knockouts.length), 0);
      assert.equal(await ghost.count(), 0);
      assert.equal(await promoting.count(), 0);
      assert(await scan.isVisible());
    } else {
      assert.equal(await page.evaluate(() => window.__knockouts.length), 1);
      assert.equal(await ghost.locator('.ptcg-board-card > ptcg-card img.base-image').getAttribute('alt'), 'Arceus VSTAR');
      assert.equal(await scan.getAttribute('alt'), promoted);
      assert(await scan.isHidden(), 'The new Active does not appear under the knockout');
      assert.equal(await promoting.locator('.ptcg-board-card > ptcg-card img.base-image').getAttribute('alt'), promoted);
      assert.equal(await page.evaluate(() => window.__promotions.length), 0, 'Promotion waits for the knockout to finish');
      assert.equal(await promoting.evaluate(card => getComputedStyle(card).transform), 'none',
        'The waiting card stays upright on the opposing Bench');
      const onBench = await promoting.boundingBox();
      for (const coordinate of ['x', 'y', 'width', 'height']) {
        assert(Math.abs(onBench[coordinate] - previousBench[promoted][coordinate]) <= 2,
          `The promoted card waits at its original Bench ${coordinate}`);
      }
      const start = await ghost.boundingBox();
      for (const key of ['x', 'y', 'width', 'height']) {
        assert(Math.abs(start[key] - before[key]) <= 2, `The knockout starts at the original card's ${key}`);
      }
      assert.deepEqual(await ghost.evaluate(element => ({
        pointerEvents: getComputedStyle(element).pointerEvents,
        hidden: element.parentElement.getAttribute('aria-hidden'),
        inert: element.parentElement.inert
      })), { pointerEvents: 'none', hidden: 'true', inert: true });
      const seek = (time, stage = 'knockout') => (stage === 'knockout' ? ghost : promoting).evaluate((card, time) => {
        const animation = card.getAnimations()[0];
        animation.currentTime = time;
        return getComputedStyle(card).transform;
      }, time);
      const turn = await seek(155);
      assert.match(turn, /^matrix\(/);
      assert(Math.abs(Number(turn.slice(7, -1).split(',')[1])) > 0.2, 'The card rotates on the board');
      await seek(420);
      const nearEnd = await ghost.boundingBox();
      assert(nearEnd.width * nearEnd.height < start.width * start.height / 4, 'The spinning artwork shrinks');

      const captureFrame = frame => page.screenshot({
        path: path.join(screenshotDir, `frame-${String(frame).padStart(2, '0')}.png`),
        clip: { x: 0, y: 0, width: viewport.width, height: Math.min(590, viewport.height) }
      });
      if (screenshotDir) {
        if (directAttack) {
          for (let frame = 0; frame < 26; frame++) {
            await seek(frame * 20);
            await captureFrame(frame);
          }
        } else {
          await seek(190);
          await page.screenshot({ path: path.join(screenshotDir, `knockout-${theme}-${viewport.width}.png`) });
        }
      }
      await page.evaluate(() => window.__knockouts[0].finish());
      await ghost.waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.querySelector('.board-promotion-card')?.getAnimations().length === 1);
      const destination = await active.evaluate(card => card.getBoundingClientRect().toJSON());
      assert(await scan.isHidden(), 'The Active waits until the Bench card arrives');
      await seek(120, 'promotion');
      const inTransit = await promoting.boundingBox();
      assert(onBench.y < inTransit.y && inTransit.y < destination.y, 'The card travels from Bench to Active');
      if (screenshotDir && !directAttack) {
        await page.screenshot({ path: path.join(screenshotDir, `promotion-${theme}-${viewport.width}.png`) });
      }
      await seek(320, 'promotion');
      const arrived = await promoting.boundingBox();
      for (const coordinate of ['x', 'y', 'width', 'height']) {
        assert(Math.abs(arrived[coordinate] - destination[coordinate]) <= 2,
          `The promoted card arrives at the Active ${coordinate}`);
      }
      if (screenshotDir && directAttack) {
        for (let frame = 0; frame < 16; frame++) {
          await seek(frame * 20, 'promotion');
          await captureFrame(26 + frame);
        }
      }
      await promoting.evaluate(card => card.getAnimations()[0].finish());
      await promoting.waitFor({ state: 'detached' });
      await scan.waitFor({ state: 'visible' });
      if (screenshotDir && directAttack) { await captureFrame(42); }
    }
    assert.deepEqual(errors, []);
    return { scenario: 'Knockout with automatic opponent promotion', action, viewport, theme, reducedMotion };
  } finally {
    await page.close();
  }
}

async function verifyGroupedKnockouts(browser, origin, viewport, theme, gravity) {
  const touch = viewport.width < 1000;
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch });
  const click = locator => touch ? locator.tap() : locator.click();
  const dir = process.env.TWINLEAF_GROUPED_KNOCKOUT_SCREENSHOTS;
  const scenario = gravity ? 'gravity-mountain' : 'cursed-blast';
  const player = page.locator('ptcg-board .ptcg-board-player:not(.upside-down)');
  const opponent = page.locator('ptcg-board .ptcg-board-player.upside-down');
  const ghost = page.locator('.board-knockout-card');
  const promotion = page.locator('.board-promotion-card');
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(theme => {
    localStorage.setItem('language', 'en');
    localStorage.setItem('prizemap:theme', theme);
    window.__effectMessages = [];
    window.ReactNativeWebView = { postMessage: message => window.__effectMessages.push(JSON.parse(message)) };
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      if (this.matches('.board-knockout-card, .board-promotion-card')) {
        animation.pause();
        animation.currentTime = 0;
      }
      return animation;
    };
  }, theme);
  const scan = '.ptcg-board-card > ptcg-card img.base-image';
  const names = locator => locator.locator(scan).evaluateAll(images => images.map(image => image.alt));
  const slots = () => page.locator('ptcg-board .ptcg-board-bench > :not(.bench-slot-empty)').evaluateAll(entries =>
    Object.fromEntries(entries.flatMap(entry => {
      const image = entry.querySelector('.ptcg-board-card > ptcg-card img.base-image');
      const side = entry.closest('.ptcg-board-player').classList.contains('upside-down') ? 'top' : 'bottom';
      return image ? [[side + ':' + image.alt, [entry.style.gridArea, entry.style.getPropertyValue('--bench-row-offset')]]] : [];
    })));
  const screenshot = (frame, name = scenario) => page.screenshot({
    path: path.join(dir, `${name}-${String(frame).padStart(2, '0')}.png`),
    clip: { x: 0, y: 0, width: viewport.width, height: Math.min(605, viewport.height) }
  });
  const seek = (locator, time) => locator.evaluateAll((cards, time) => {
    cards.forEach(card => card.getAnimations()[0].currentTime = time);
  }, time);
  try {
    const data = fixture(false, ([own, other], add) => {
      place(own.active, Dragapultex, [], add);
      place(own.bench[0], ArceusVSTAR, [], add);
      place(own.bench[1], gravity ? Charizardex : Dusknoir, [], add);
      place(own.bench[2], Snorlax, [], add);
      place(other.active, gravity ? Pidgeotex : ArceusVSTAR, [], add);
      place(other.bench[0], Charmander, [], add);
      place(other.bench[1], gravity ? Charizardex : Squirtle, [], add);
      place(other.bench[2], Snorlax, [], add);
      if (gravity) {
        own.hand.cards = [add(GravityMountain)];
        own.bench[1].damage = 310;
        other.active.damage = 260;
        other.bench[1].damage = 310;
        for (const side of [own, other]) {
          for (let index = 0; index < 3; index++) {
            const prize = new CardList();
            prize.isSecret = true;
            prize.cards = [add(FireEnergy)];
            side.prizes.push(prize);
          }
        }
      }
    });
    await page.goto(origin + '/sandbox-viewer#' + data);
    await player.locator('.ptcg-board-active').getByAltText('Dragapult ex').waitFor();
    const before = await slots();
    if (dir && theme === 'dark' && touch) {
      await page.locator('ptcg-board ' + scan).evaluateAll(images => Promise.all(images.map(image => image.decode())));
      await screenshot('before');
    }
    if (gravity) {
      const from = page.locator('ptcg-hand .hand-card').filter({ has: page.getByAltText('Gravity Mountain') });
      await dragCard(page, from, page.locator('.shared-stadium'), touch, true, '.ptcg-card-preview');
    } else {
      await click(player.locator('.ptcg-board-bench').getByAltText('Dusknoir'));
      await click(page.locator('.power-name').getByText('Cursed Blast', { exact: true }));
      await page.getByText('Choose Pokémon to deal damage to.', { exact: true }).waitFor();
      await click(opponent.locator('.ptcg-board-bench').getByAltText('Squirtle'));
      await click(page.locator('.confirm-button'));
    }
    await ghost.first().waitFor();
    const count = gravity ? 3 : 2;
    assert.equal(await ghost.count(), count);
    assert.deepEqual((await names(ghost)).sort(), gravity ? ['Charizard ex', 'Charizard ex', 'Pidgeot ex'] : ['Dusknoir', 'Squirtle']);
    const after = await currentState(page);
    assert.equal(after.players[0].discard.cards[0]?.name, gravity ? 'Charizard ex' : 'Dusknoir');
    assert.deepEqual(after.players[1].discard.cards.map(card => card.name).sort(),
      gravity ? ['Charizard ex', 'Pidgeot ex'] : ['Squirtle']);
    assert.equal(after.players[0].prizes.filter(prize => prize.cards.length).length, 2);
    assert.equal(after.players[1].prizes.filter(prize => prize.cards.length).length, gravity ? 4 : 2);
    assert.equal(after.players[0].active.getPokemonCard().name, 'Dragapult ex');
    assert.equal(after.prompts.filter(prompt => prompt.result === undefined).length, 0);
    if (gravity) {
      assert.equal(after.players[0].stadium.cards[0]?.name, 'Gravity Mountain');
      assert.equal(await player.locator('.ptcg-board-active .ptcg-card-hp-value').innerText(), '290');
      assert.equal(await promotion.count(), 1);
      assert(await opponent.locator('.ptcg-board-active').getByAltText(after.players[1].active.getPokemonCard().name).isHidden());
    } else {
      assert.equal(after.players[1].active.getPokemonCard().name, 'Arceus VSTAR');
      assert.equal(await promotion.count(), 0);
    }
    for (const [card, position] of Object.entries(await slots())) {
      assert.deepEqual(position, before[card], `${card} stays in its Bench position while knockouts animate`);
    }
    if (dir && theme === 'dark' && touch) {
      await ghost.locator(scan).evaluateAll(images => Promise.all(images.map(image => image.decode())));
      for (let frame = 0; frame < 26; frame++) {
        await seek(ghost, frame * 20);
        await screenshot(frame);
      }
    } else if (dir) {
      await seek(ghost, 150);
      await screenshot(0, `${scenario}-${theme}-${viewport.width}`);
    }
    await ghost.evaluateAll(cards => cards.forEach(card => card.getAnimations()[0].finish()));
    await ghost.first().waitFor({ state: 'detached' });
    if (gravity) {
      await page.waitForFunction(() => document.querySelector('.board-promotion-card')?.getAnimations().length === 1);
      if (dir && theme === 'dark' && touch) {
        for (let frame = 0; frame < 16; frame++) {
          await seek(promotion, frame * 20);
          await screenshot(26 + frame);
        }
      }
      await promotion.evaluate(card => card.getAnimations()[0].finish());
      await promotion.waitFor({ state: 'detached' });
    }
    if (dir && theme === 'dark' && touch) { await screenshot(gravity ? 42 : 26); }
    assert.deepEqual(errors, []);
    return { scenario, viewport, theme, knockouts: count, promotion: gravity };
  } finally {
    await page.close();
  }
}

async function verifyChosenPromotion(browser, origin) {
  const page = await browser.newPage({ viewport: viewports[1], hasTouch: true, isMobile: true });
  const click = locator => locator.tap();
  const field = page.locator('.ptcg-board-player:not(.upside-down)');
  const active = field.locator('.ptcg-board-active');
  const ghost = page.locator('.board-knockout-card');
  const promoting = page.locator('.board-promotion-card');
  page.setDefaultTimeout(12000);
  await page.addInitScript(() => {
    localStorage.setItem('language', 'en');
    window.__effectMessages = [];
    window.ReactNativeWebView = { postMessage: message => window.__effectMessages.push(JSON.parse(message)) };
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      if (this.matches('.board-promotion-card')) {
        animation.pause();
        animation.currentTime = 0;
      }
      return animation;
    };
  });
  try {
    await page.goto(origin + '/sandbox-viewer#' + fixture(false, ([player, opponent], add) => {
      place(player.active, Dusknoir, [], add);
      place(player.bench[0], Squirtle, [], add);
      place(player.bench[1], Charmander, [], add);
      place(opponent.active, ArceusVSTAR, [], add);
    }));
    await fromCard(page, click, 'Cursed Blast');
    await page.getByText('Choose Pokémon to deal damage to.', { exact: true }).waitFor();
    await click(page.locator('.ptcg-board-player.upside-down .ptcg-board-active').getByAltText('Arceus VSTAR'));
    await click(page.locator('.confirm-button'));
    await page.getByText('You have no Active Pokémon. Choose a new one.', { exact: true }).waitFor();
    await ghost.waitFor({ state: 'detached' });
    assert.equal(await promoting.count(), 0);
    assert.equal(await active.locator('.ptcg-board-card.empty').count(), 1);
    await click(field.locator('.ptcg-board-bench').getByAltText('Squirtle'));
    await click(page.locator('.confirm-button'));
    await page.waitForFunction(() => document.querySelector('.board-promotion-card')?.getAnimations().length === 1);
    assert.equal(await promoting.locator('.ptcg-board-card > ptcg-card img.base-image').getAttribute('alt'), 'Squirtle');
    assert(await active.getByAltText('Squirtle').isHidden());
    await promoting.evaluate(card => card.getAnimations()[0].finish());
    await active.getByAltText('Squirtle').waitFor();
    assert.equal((await currentState(page)).players[0].active.getPokemonCard().name, 'Squirtle');
    return { scenario: 'Chosen replacement after a self-knockout' };
  } finally {
    await page.close();
  }
}

(async () => {
  const server = await serveRelease();
  const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
  try {
    if (process.argv.includes('--end-turn')) {
      for (const viewport of viewports) {
        for (const theme of ['dark', 'light']) {
          console.log(JSON.stringify(await verifyEndTurn(browser, server.origin, viewport, theme)));
        }
      }
      return;
    }
    if (process.argv.includes('--grouped-knockouts')) {
      for (const viewport of viewports.slice(0, 2)) {
        for (const theme of ['dark', 'light']) {
          for (const gravity of [false, true]) {
            console.log(JSON.stringify(await verifyGroupedKnockouts(browser, server.origin, viewport, theme, gravity)));
          }
        }
      }
      return;
    }
    if (process.argv.includes('--knockout')) {
      for (const viewport of viewports.slice(0, 3)) {
        for (const theme of ['dark', 'light']) {
          console.log(JSON.stringify(await verifyKnockout(browser, server.origin, viewport, theme)));
        }
      }
      console.log(JSON.stringify(await verifyKnockout(browser, server.origin, viewports[1], 'dark', 'reduce')));
      console.log(JSON.stringify(await verifyKnockout(browser, server.origin, viewports[1], 'dark', 'no-preference', true)));
      console.log(JSON.stringify(await verifyChosenPromotion(browser, server.origin)));
      return;
    }
    if (process.argv.includes('--piles')) {
      for (const viewport of [{ width: 588, height: 1280 }, ...viewports]) {
        for (const theme of ['dark', 'light']) {
          console.log(JSON.stringify(await verifyPiles(browser, server.origin, viewport, theme)));
        }
      }
      return;
    }
    if (process.argv.includes('--inspectors')) {
      for (const theme of ['dark', 'light']) {
        console.log(JSON.stringify(await verifyRetreatActions(browser, server.origin, theme)));
      }
      for (const viewport of [{ width: 588, height: 1280 }, ...viewports]) {
        for (const theme of ['dark', 'light']) {
          console.log(JSON.stringify(await verifyInspectors(browser, server.origin, viewport, theme)));
        }
      }
      console.log(JSON.stringify(await verifyInspectors(browser, server.origin, viewports[1], 'dark', 'reduce')));
      return;
    }
    const flows = [
      { action: 'Adrena-Brain', state: stack(Munkidori, [DarknessEnergy]) },
      { action: 'Phantom Dive', state: stack(Dragapultex, [FireEnergy, PsychicEnergy], true) },
      { action: 'Bellowing Thunder', state: stack(RagingBoltex, [LightningEnergy, FightingEnergy]) }
    ];
    let scenarios = 0;
    const portraitOnly = process.argv.includes('--phantom-portrait');
    const screenshotViewport = { width: 588, height: 1280 };
    const portraitViewports = [screenshotViewport, viewports[3], { width: 820, height: 1180 }, { width: 1024, height: 1366 }];
    const selectedViewports = portraitOnly ? portraitViewports
      : process.argv.includes('--desktop') ? [viewports[0]] : [...viewports, screenshotViewport];
    for (const viewport of selectedViewports) {
      for (const theme of ['dark', 'light']) {
        for (const flow of flows) {
          if ((portraitOnly || viewport === screenshotViewport) && flow.action !== 'Phantom Dive') continue;
          console.log(JSON.stringify(await verify(browser, server.origin, viewport, theme, flow)));
          scenarios++;
        }
      }
    }
    if (portraitOnly) {
      console.log(JSON.stringify({ passed: scenarios }));
    } else {
      await verifyEdges(browser, server.origin);
      await verifyKnockout(browser, server.origin, viewports[0], 'dark');
      console.log(JSON.stringify({ passed: scenarios + 3, includes: ['Bench empty', 'discard zero', 'automatic opponent promotion'] }));
    }
  } finally {
    await browser.close();
    await server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
