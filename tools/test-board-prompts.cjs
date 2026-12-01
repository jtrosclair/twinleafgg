#!/usr/bin/env node
'use strict';

// Exercise the exact immutable package selected for deployment, without network
// puzzle downloads or card artwork. The fixtures reproduce the reported flows.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium } = require('playwright');
const { dragCard } = require('./test-card-selector.cjs');
const { verifyDeploy } = require('../ptcg-play/scripts/build-attestation.cjs');
const root = path.resolve(__dirname, '..');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');
const cases = [
  { name: 'Crobat counters under Battle Cage', fixture: 'revenge-of-the-assassin.snapshot.json.gz',
    card: "Team Rocket's Crobat ex", evolve: 1, targets: [1, 2], expectedDamage: 0, message: 'Choose Pokémon to deal damage to.' },
  { name: 'Prime Catcher', fixture: 'skymonster-prime-catcher.snapshot.json.gz',
    card: 'Prime Catcher', targets: [2], message: 'Choose Pokémon to switch with the Active Pokémon.' },
  { name: 'Prime Catcher, eight opposing Pokémon', fixture: 'skymonster-prime-catcher-eight.snapshot.json.gz',
    card: 'Prime Catcher', targets: [2], message: 'Choose Pokémon to switch with the Active Pokémon.', opponentCount: 8 }
];

function browserOptions() {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE) return { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE };
  if (fs.existsSync(chromium.executablePath())) return {};
  const system = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/opt/google/chrome/chrome'].find(file => fs.existsSync(file));
  assert(system, 'Release checks need Chromium. Run: cd tools && npx playwright install chromium; or set PLAYWRIGHT_CHROMIUM_EXECUTABLE.');
  return { executablePath: system };
}

async function serve(release) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
    catch { res.writeHead(400).end(); return; }
    if (pathname === '/theme-test') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<iframe title="Puzzle board" style="width:100%;height:100vh"></iframe>');
      return;
    }
    let file = path.resolve(release, '.' + pathname);
    if (file !== release && !file.startsWith(release + path.sep)) { res.writeHead(403).end(); return; }
    if (!path.extname(file)) file = path.join(release, 'index.html');
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

function decodeState(data) {
  const parsed = JSON.parse(Buffer.from(data, 'base64').toString());
  const deref = value => value?._type === 'Ref'
    ? value.path.split('.').map(Number).reduce((object, key) => object[key], parsed) : value;
  return { ...parsed[1], players: parsed[1].players.map(value => {
    const player = deref(value); return { ...player, bench: player.bench.map(deref) };
  }) };
}

async function boardGeometry(page) {
  return page.locator('.ptcg-board-bench, .ptcg-board-active, .zone-rail, .shared-stadium, .player-deck-count')
    .evaluateAll(elements => elements.map(element => {
      const r = element.getBoundingClientRect(); return [r.x, r.y, r.width, r.height];
    }));
}

async function verifyStackedBoard(browser, origin, theme) {
  const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', cases[2].fixture))));
  const viewports = [
    { width: 320, height: 568 }, { width: 390, height: 844 },
    { width: 667, height: 375 }, { width: 844, height: 390 },
    { width: 989, height: 499 }, { width: 990, height: 390 },
    { width: 820, height: 1180 }, { width: 1024, height: 1366 }, { width: 1280, height: 900 },
    { width: 1920, height: 1080 }, { width: 1600, height: 500 },
    { width: 1170, height: 240 }
  ];
  const page = await browser.newPage({ viewport: viewports[0], isMobile: true, hasTouch: true });
  try {
    await page.addInitScript(theme => localStorage.setItem('prizemap:theme', theme), theme);
    await page.goto(origin + '/sandbox-viewer#' + fixture.stateData, { waitUntil: 'domcontentloaded' });
    await page.locator('.ptcg-board-player').first().waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      // Give ResizeObserver time to update the board's sizing after rotation.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const geometry = await page.locator('ptcg-board').evaluate(board => {
        const [opponent, player] = board.querySelectorAll('.ptcg-board-player');
        const box = element => element.getBoundingClientRect().toJSON();
        const slots = ['.ptcg-board-bench', '.ptcg-board-active'];
        const [opponentBench, opponentActive] = slots.map(slot => box(opponent.querySelector(slot)));
        const [playerBench, playerActive] = slots.map(slot => box(player.querySelector(slot)));
        return { board: box(board), opponent: box(opponent), player: box(player),
          opponentBench, opponentActive, playerBench, playerActive,
          playerBenchRows: Number(player.querySelector('.ptcg-board-bench').style.getPropertyValue('--bench-rows')),
          activeArtwork: box(player.querySelector('.ptcg-board-active .ptcg-board-card > ptcg-card img.base-image')),
          benchArtwork: box(opponent.querySelector('.ptcg-board-bench .ptcg-board-card > ptcg-card img.base-image')),
          stadium: box(board.querySelector('.shared-stadium')),
          hand: document.querySelector('ptcg-hand .hand-card')?.getBoundingClientRect().toJSON(),
          scrollable: getComputedStyle(board).overflowY === 'auto', scrollHeight: board.scrollHeight };
      });
      const { board, opponent, player, opponentBench, opponentActive, playerBench, playerActive, hand } = geometry;
      const label = `${viewport.width}×${viewport.height} (${theme})`;
      assert(Math.abs(opponent.left - player.left) <= 1 && Math.abs(opponent.width - player.width) <= 1,
        label + ' must render the player fields in one column.');
      const center = slot => slot.left + slot.width / 2;
      assert([opponentActive, playerActive].every(active => Math.abs(center(active) - center(board)) <= 1),
        label + ' must keep both Active Pokémon on the board centerline.');
      assert(opponentBench.bottom <= opponentActive.top + 1
        && opponentActive.bottom <= playerActive.top + 1
        && playerActive.bottom <= playerBench.top + 1,
      label + ' must stack the opposing Active above the player Active, between the Benches.');
      assert(geometry.activeArtwork.width > geometry.benchArtwork.width,
        label + ' must render Active card faces larger than Bench card faces.');
      if (viewport.width >= 700 && viewport.height > viewport.width) {
        assert.equal(geometry.playerBenchRows, 2, label + ' wraps the portrait Bench into two rows.');
        assert(geometry.activeArtwork.width > 124 && geometry.benchArtwork.width > 90,
          label + ' uses portrait height to enlarge both card types.');
      }
      if (viewport.width === 1920) {
        assert.equal(geometry.playerBenchRows, 1, label + ' must fit a full Bench in a single row.');
        assert(geometry.activeArtwork.width > 140 && geometry.benchArtwork.width > 130,
          label + ' must grow the visible card faces, including the Active artwork.');
      }
      if ([820, 1024, 1280, 1920].includes(viewport.width)) {
        const stadium = geometry.stadium;
        assert(Math.abs(stadium.width - geometry.benchArtwork.width) <= 1,
          label + ' sizes the Stadium zone with the Bench cards.');
        assert(stadium.right < playerActive.left && stadium.top >= opponentBench.bottom
          && stadium.bottom <= playerBench.top, label + ' keeps the Stadium clear of both fields.');
      }
      if (viewport.height >= 300) {
        assert(opponentBench.top >= board.top && playerBench.bottom <= (hand?.top ?? board.bottom) + 1,
          label + ' must fit both benches above the hand.');
      } else {
        assert(geometry.scrollable && geometry.scrollHeight > board.height, label + ' must make a very short board scrollable.');
        const visible = await page.locator('ptcg-board').evaluate(board => {
          board.scrollTop = board.scrollHeight;
          return board.querySelector('.ptcg-board-player:not(.upside-down) .ptcg-board-bench').getBoundingClientRect().bottom
            <= board.getBoundingClientRect().bottom;
        });
        assert(visible, label + ' must allow the bottom bench to scroll fully into view.');
      }
    }
    return { theme, viewports, stackedBoard: true };
  } finally { await page.close(); }
}

async function assertBanner(page) {
  const geometry = await page.locator('.ptcg-overlay-message').evaluate(message => {
    const range = document.createRange(); range.selectNodeContents(message.querySelector('p'));
    const rect = message.getBoundingClientRect();
    const bench = document.querySelector('.ptcg-board-player.upside-down .ptcg-board-bench').getBoundingClientRect();
    const style = getComputedStyle(message);
    return { lines: range.getClientRects().length, left: rect.left, right: rect.right,
      top: rect.top, benchMiddle: bench.top + bench.height / 2, width: innerWidth,
      zIndex: style.zIndex, opacity: style.opacity };
  });
  assert.equal(geometry.lines, 1, 'The board instruction must stay on one line.');
  assert(geometry.left >= 0 && geometry.right <= geometry.width, 'The banner must fit inside the screen.');
  assert(Math.abs(geometry.top - geometry.benchMiddle) < 1, 'The banner must start in the middle of the opposing bench.');
  assert.equal(geometry.zIndex, '1500', 'Keep the banner layering while allowing taps through it.');
  assert.equal(geometry.opacity, '1', 'The instruction must remain visible.');
}

async function selectCoveredCard(page, index, touch) {
  const card = page.locator('.ptcg-board-player.upside-down .ptcg-board-bench ptcg-board-card').nth(index);
  const message = await page.locator('.ptcg-overlay-message').boundingBox(), bounds = await card.boundingBox();
  const left = Math.max(message.x, bounds.x), right = Math.min(message.x + message.width, bounds.x + bounds.width);
  const top = Math.max(message.y, bounds.y), bottom = Math.min(message.y + message.height, bounds.y + bounds.height);
  assert(right > left && bottom > top, 'The regression test must tap an area covered by the banner.');
  const point = { x: (left + right) / 2, y: (top + bottom) / 2 };
  assert(await card.evaluate((element, point) =>
    document.elementFromPoint(point.x, point.y)?.closest('ptcg-board-card') === element, point),
  'The banner blocked the card beneath it.');
  if (touch) await page.touchscreen.tap(point.x, point.y); else await page.mouse.click(point.x, point.y);
  const selected = card.locator('.selected');
  await selected.waitFor();
  const { border, theme } = await selected.evaluate(element => ({
    border: getComputedStyle(element, '::after').borderColor,
    theme: document.documentElement.dataset.theme,
  }));
  assert.equal(border, theme === 'light' ? 'rgb(109, 40, 217)' : 'rgb(196, 181, 253)',
    'A selected board card must show the PrizeMap purple outline.');
}

async function confirm(page, touch) {
  const button = page.locator('.confirm-button');
  assert(await button.isEnabled(), 'Selecting a covered card must enable OK.');
  if (touch) await button.tap(); else await button.click();
}

function activate(locator, touch) {
  return touch ? locator.tap() : locator.click();
}

async function verifyCase(browser, origin, scenario, touch, theme, negativeControls,
  viewport = { width: 393, height: 660 }) {
  const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', scenario.fixture))));
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch });
  try {
    await context.addInitScript(theme => {
      localStorage.setItem('language', 'en');
      localStorage.setItem('prizemap:theme', theme);
      window.__boardPromptMessages = [];
      window.ReactNativeWebView = { postMessage: text => window.__boardPromptMessages.push(JSON.parse(text)) };
    }, theme);
    // Scans do not determine card geometry. Keep this release gate independent
    // of third-party image hosts and verify the actual packaged UI/engine.
    await context.route('**/*', route => {
      if (route.request().url().startsWith(origin + '/')) return route.continue();
      if (route.request().resourceType() === 'image') return route.fulfill({ contentType: 'image/png', body: pixel });
      return route.abort();
    });
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/sandbox-viewer#' + fixture.stateData, { waitUntil: 'domcontentloaded' });
    const source = page.locator(`.hand-card[aria-label^=${JSON.stringify(scenario.card)}]`);
    await source.waitFor();
    await page.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('ptcg-board')).getPropertyValue('--card-size')) > 0);
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    const before = await boardGeometry(page);
    const bench = page.locator('.ptcg-board-player:not(.upside-down) .ptcg-board-bench');
    const destination = scenario.evolve === undefined ? page.locator('.ptcg-board-container')
      : bench.locator('ptcg-board-card').nth(scenario.evolve);
    await dragCard(page, source, destination, touch, true, '.ptcg-card-preview');
    if (scenario.evolve !== undefined) await page.locator('ptcg-prompt-confirm .ptcg-prompt-actions button').last().click();
    const message = page.locator('.ptcg-overlay-message'); await message.waitFor();
    assert.equal(await message.innerText(), scenario.message);
    await assertBanner(page);
    assert.deepEqual(await boardGeometry(page), before, 'Showing the prompt must not move the board.');
    if (scenario.opponentCount) assert.equal(await page.locator('.ptcg-board-player.upside-down .ptcg-board-bench > ptcg-board-card:not(.bench-slot-empty)').count(), scenario.opponentCount);

    if (negativeControls) {
      // Prove the checks catch each historical failure, rather than merely
      // passing the current build. These styles affect only this test page.
      let style = await page.addStyleTag({ content: '.ptcg-overlay-message { width: 100px !important; white-space: normal !important; } .ptcg-overlay-message p { width: auto !important; }' });
      await assert.rejects(() => assertBanner(page), /must stay on one line/); await style.evaluate(node => node.remove());
      style = await page.addStyleTag({ content: '.ptcg-overlay-message { pointer-events: auto !important; }' });
      await assert.rejects(() => selectCoveredCard(page, scenario.targets[0], touch), /blocked the card/); await style.evaluate(node => node.remove());
      style = await page.addStyleTag({ content: '.ptcg-overlay-message { top: 0 !important; }' });
      await assert.rejects(() => assertBanner(page), /middle of the opposing bench/); await style.evaluate(node => node.remove());
    }
    for (const index of scenario.targets) await selectCoveredCard(page, index, touch);
    await confirm(page, touch);
    if (scenario.evolve === undefined) {
      await message.waitFor(); await page.waitForFunction(() => document.querySelector('.confirm-button')?.disabled);
      await assertBanner(page);
      const own = page.locator('.ptcg-board-player:not(.upside-down) .ptcg-board-bench ptcg-board-card').nth(7).locator('.ptcg-board-card > ptcg-card').last();
      if (touch) await own.tap(); else await own.click();
      await confirm(page, touch);
    }
    await page.locator('.ptcg-board-selection-overlay').waitFor({ state: 'detached' });
    if (scenario.evolve !== undefined) {
      const latest = await page.evaluate(() => window.__boardPromptMessages.filter(message => message.type === 'StateUpdate').at(-1).data.stateData);
      const initial = decodeState(fixture.stateData), after = decodeState(latest);
      for (const index of scenario.targets) {
        // The saved puzzle opens with Battle Cage. The prompt still accepts
        // the targets, then the Stadium prevents the counters.
        assert.equal(after.players[1].bench[index].damage ?? 0,
          (initial.players[1].bench[index].damage ?? 0) + scenario.expectedDamage);
      }
    }
    assert.deepEqual(errors, []);
    return { scenario: scenario.name, viewport, theme, input: touch ? 'touch' : 'mouse', passed: true };
  } finally { await context.close(); }
}

async function verifyHandActions(browser, origin, viewport, touch, theme) {
  const page = await browser.newPage({ viewport, isMobile: touch, hasTouch: touch });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(15000);
  await page.addInitScript(theme => {
    localStorage.setItem('language', 'en');
    localStorage.setItem('prizemap:theme', theme);
  }, theme);
  try {
    const open = async name => {
      const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', name + '.snapshot.json.gz'))));
      const stateData = fixture.stateData || Buffer.from(JSON.stringify(fixture)).toString('base64');
      await page.goto(origin + '/sandbox-viewer?fixture=' + name + '#' + stateData, { waitUntil: 'domcontentloaded' });
      await page.locator('.hand-card').first().waitFor();
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    };
    const own = page.locator('.ptcg-board-player:not(.upside-down)');
    const active = own.locator('.ptcg-board-active');
    const activeCard = active.locator('.ptcg-board-card > ptcg-card').last();
    const play = page.getByRole('button', { name: 'Play card', exact: true });
    const close = page.getByRole('button', { name: 'Close', exact: true });
    const retreat = page.getByRole('button', { name: 'Retreat', exact: true });
    const attachments = page.getByRole('button', { name: 'Attached Cards', exact: true });
    const energy = page.locator('.hand-card[aria-label^="Psychic Energy"]');
    const bench = own.locator('.ptcg-board-bench');
    const screenshot = async name => {
      if (process.env.TWINLEAF_ACTION_SCREENSHOTS) {
        await page.screenshot({ path: path.join(process.env.TWINLEAF_ACTION_SCREENSHOTS,
          `twinleaf-${name}-${theme}-${viewport.width}.png`), animations: 'disabled' });
      }
    };
    await open('hide-n-sneak-attack');
    await activate(activeCard, touch);
    await attachments.waitFor();
    assert(await retreat.isDisabled(), 'Retreat is visible and disabled when the cost cannot be paid.');
    await activate(close, touch);
    await close.waitFor({ state: 'detached' });
    const before = await boardGeometry(page);
    await activate(energy, touch);
    await close.waitFor();
    assert.equal(await play.count(), 0);
    assert.equal(await attachments.count(), 0);
    assert.equal(await page.locator('.hand-controls button').count(), 1);
    assert(await close.locator('.hand-close-icon').isVisible());
    assert(await page.locator('.hand-inspector-art').isVisible());
    assert.equal(await page.locator('.ptcg-card-info-text').count(), 0, 'The hand preview has no second copy of the card text.');
    await screenshot('hand-preview');
    await activate(close, touch);
    await close.waitFor({ state: 'detached' });
    assert.deepEqual(await boardGeometry(page), before, 'Closing the inspector preserves the traditional board layout.');
    const activeEnergy = active.locator('.ptcg-energy-cards ptcg-card[data-name="Psychic Energy"]');
    assert.equal(await activeEnergy.count(), 1, 'Closing the hand preview leaves Energy in place.');
    await dragCard(page, energy, activeCard, touch, true, '.ptcg-card-preview', async () => {
      assert.equal(await activeEnergy.count(), 1, 'Dragging preserves the existing Energy layer until drop.');
      assert(await active.locator('.ptcg-card-hp').isVisible());
    });
    await energy.waitFor({ state: 'detached' });
    assert.equal(await activeEnergy.count(), 2);

    const basic = page.locator('.hand-card[aria-label^="Spiritomb"]');
    await dragCard(page, basic, bench, touch, true, '.ptcg-card-preview');
    await basic.waitFor({ state: 'detached' });
    assert.equal(await bench.locator('.ptcg-board-drop-target:not(.bench-slot-empty)').count(), 2);

    await open('exact-change');
    const tool = active.locator('.tool-overlap[data-name="Air Balloon"]');
    await activate(tool, touch);
    await page.locator('mat-dialog-container').getByText('Air Balloon', { exact: true }).first().waitFor();
    assert.equal(await retreat.count(), 0, 'The Pokémon Tool has its own inspector.');
    await activate(close, touch);
    await close.waitFor({ state: 'detached' });
    await activate(activeCard, touch);
    await retreat.waitFor();
    const accent = theme === 'light' ? 'rgb(109, 40, 217)' : 'rgb(124, 58, 237)';
    assert.equal(await retreat.evaluate(button => getComputedStyle(button).backgroundColor), accent);
    await screenshot('retreat-inspector');
    await activate(retreat, touch);
    await page.locator('.ptcg-board-selection-overlay').waitFor();
    await activate(bench.locator('ptcg-board-card .ptcg-board-card > ptcg-card').last(), touch);
    await confirm(page, touch);
    await page.locator('.ptcg-board-selection-overlay').waitFor({ state: 'detached' });
    assert.equal(await active.locator('.ptcg-energy-cards ptcg-card').count(), 0, 'Retreat paid the original Active’s Energy.');
    assert.deepEqual(errors, []);
    return { scenario: 'Inspect, play Energy, bench a Basic, and retreat', viewport, theme, input: touch ? 'touch' : 'mouse' };
  } finally { await page.close(); }
}

async function assertEnergyPreview(page, point) {
  const visible = await page.locator('ptcg-prompt dnd-preview-renderer').evaluate((renderer, point) => {
    const previous = renderer.style.pointerEvents;
    try {
      // The preview normally ignores hit testing. Temporarily enable it to
      // verify the actual paint order over the Pokémon under the finger.
      renderer.style.pointerEvents = 'auto';
      return document.elementFromPoint(point.x, point.y)?.closest('dnd-preview-renderer') === renderer;
    } finally { renderer.style.pointerEvents = previous; }
  }, point);
  assert(visible, 'The dragged Energy must render above the attachment dialog.');
  assert.equal(await page.locator('ptcg-prompt dnd-preview-renderer').evaluate(element =>
    getComputedStyle(element).pointerEvents), 'none', 'The preview must not block the drop target.');
}

async function verifyEnergyAttachment(browser, origin, touch, fixtureName, theme, useTap = false) {
  const beatScales = fixtureName === 'beat-scales';
  const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', fixtureName + '.snapshot.json.gz'))));
  const stateData = Buffer.from(JSON.stringify(fixture)).toString('base64');
  const context = await browser.newContext({ viewport: { width: 393, height: 844 }, hasTouch: touch, isMobile: touch });
  try {
    await context.addInitScript(theme => {
      localStorage.setItem('language', 'en');
      localStorage.setItem('prizemap:theme', theme);
      window.__boardPromptMessages = [];
      window.ReactNativeWebView = { postMessage: text => window.__boardPromptMessages.push(JSON.parse(text)) };
    }, theme);
    await context.route('**/*', route => {
      if (route.request().url().startsWith(origin + '/')) return route.continue();
      if (route.request().resourceType() === 'image') return route.fulfill({ contentType: 'image/png', body: pixel });
      return route.abort();
    });
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/sandbox-viewer#' + stateData, { waitUntil: 'domcontentloaded' });
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
    const board = page.locator('.ptcg-board-player:not(.upside-down)');
    const pokemon = beatScales ? board.locator('.ptcg-board-active ptcg-board-card').first()
      : board.locator('.ptcg-board-bench ptcg-board-card').nth(2);
    if (touch) await pokemon.tap(); else await pokemon.click();
    const ability = page.locator('.pokemon-inspector-move').filter({ hasText: 'Once during your turn' });
    if (touch) await ability.tap(); else await ability.click();
    if (beatScales) await page.locator('ptcg-prompt-show-cards').getByRole('button', { name: 'OK', exact: true }).click();
    const prompt = page.locator('ptcg-prompt-attach-energy'); await prompt.waitFor();
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.ptcg-prompt-container')).opacity === '1');
    const cards = prompt.locator('ptcg-choose-cards-panes ptcg-card');
    if (beatScales) {
      // Removing the Trainer in slot three leaves Lightning there in the visible list.
      const opacity = await cards.evaluateAll(elements => elements.map(card => getComputedStyle(card).opacity));
      assert.deepEqual(opacity, Array(5).fill('1'), 'Every Basic Energy must appear available before the first drag.');
    }
    const source = beatScales ? cards.nth(2) : prompt.locator('ptcg-choose-cards-panes ptcg-card:not(.unavailable)').first();
    const rows = prompt.locator('.ptcg-pokemon-row');
    const target = (beatScales ? rows.first() : rows.last()).locator('ptcg-board-card').first();
    if (useTap) {
      const choose = prompt.locator('button.touch-choice').nth(2);
      await choose.tap();
      assert.equal(await choose.getAttribute('aria-pressed'), 'true', 'Tapping Select must mark the Energy for attachment.');
      await prompt.getByRole('button', { name: 'Inspect board', exact: true }).tap();
      await prompt.waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: 'Return to selection', exact: true }).tap();
      assert.equal(await choose.getAttribute('aria-pressed'), 'true', 'Inspecting the board preserves the selected Energy.');
      await target.tap();
    } else {
      const from = await source.boundingBox(), to = await target.boundingBox();
      const start = { x: from.x + from.width / 2, y: from.y + 25 };
      const end = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
      let cdp;
      if (touch) {
        cdp = await context.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
        for (let i = 1; i <= 18; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
            x: start.x + (end.x - start.x) * i / 18, y: start.y + (end.y - start.y) * i / 18
          }] });
        }
      } else {
        await page.mouse.move(start.x, start.y); await page.mouse.down();
        await page.mouse.move(end.x, end.y, { steps: 18 });
      }
      await page.locator('ptcg-prompt dnd-preview-renderer').waitFor();
      await assertEnergyPreview(page, end);
      if (theme === 'dark' && !touch && !beatScales) {
        const style = await page.addStyleTag({ content: 'ptcg-prompt dnd-preview-renderer { z-index: 100 !important; }' });
        await assert.rejects(() => assertEnergyPreview(page, end), /above the attachment dialog/);
        await style.evaluate(node => node.remove());
        await assertEnergyPreview(page, end);
      }
      if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.mouse.up();
    }
    const method = useTap ? 'tap' : touch ? 'touch drag' : 'mouse drag';
    assert(await prompt.getByRole('button', { name: 'Reset', exact: true }).isEnabled(),
      `${fixtureName} ${theme} ${method} must record the attachment before confirmation.`);
    const ok = prompt.getByRole('button', { name: 'OK', exact: true });
    if (touch) await ok.tap(); else await ok.click();
    await prompt.waitFor({ state: 'detached' });
    const latest = await page.evaluate(() => window.__boardPromptMessages.filter(message => message.type === 'StateUpdate').at(-1).data.stateData);
    const before = decodeState(stateData).players[0], after = decodeState(latest).players[0];
    assert.equal(after.deck.cards.length, before.deck.cards.length - 1,
      `${fixtureName} ${theme} ${method} must attach Energy from the deck.`);
    if (beatScales) {
      const lightning = before.deck.cards.find(id => fixture[1].cardNames[id] === 'Lightning Energy SVE');
      assert.deepEqual(after.active.energies.cards, [lightning], 'Lightning must attach directly to Kommo-o on the first drag.');
    } else {
      assert.equal(after.bench[0].damage, before.bench[0].damage + 20);
      assert.equal(after.bench[0].energies.cards.length, before.bench[0].energies.cards.length + 1);
    }
    assert.deepEqual(errors, []);
    return { scenario: useTap ? 'Beat Scales tap to attach Lightning Energy' : beatScales ? 'Beat Scales Lightning Energy availability' : 'Exact Change Sinister Surge attachment and preview',
      theme, input: touch ? 'touch' : 'mouse', passed: true };
  } finally { await context.close(); }
}

async function verifyEmbeddedTheme(browser, origin) {
  const host = origin.replace('127.0.0.1', 'localhost') + '/theme-test';
  const fixture = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures', cases[1].fixture))));
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.addInitScript(() => localStorage.setItem('prizemap:theme', 'dark'));
    await page.goto(host);
    const iframe = page.locator('iframe');
    await iframe.evaluate((element, src) => element.src = src, origin + '/sandbox-viewer?prizemapTheme=light#' + fixture.stateData);
    const frame = await (await iframe.elementHandle()).contentFrame();
    await frame.locator('ptcg-board').waitFor();
    assert.equal(await frame.locator('html').getAttribute('data-theme'), 'light', 'The embed theme takes precedence over saved simulator storage');
    const board = await boardGeometry(frame);
    const url = frame.url();
    await iframe.evaluate((element, targetOrigin) => {
      element.contentWindow.postMessage({ type: 'SetPrizeMapTheme', theme: 'dark' }, targetOrigin);
    }, origin);
    await frame.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    assert.equal(frame.url(), url, 'Live theme changes must not navigate the frame');
    assert.deepEqual(await boardGeometry(frame), board, 'Switching themes must not move the cards or pile controls');
    return { themeSync: true, geometryStable: true };
  } finally { await page.close(); }
}

async function verifyBoardPrompts() {
  const attestation = verifyDeploy();
  const release = path.join(root, 'ptcg-play/cloudflare-public/releases', attestation.packageHash);
  const server = await serve(release); let browser;
  try {
    browser = await chromium.launch({ headless: true, ...browserOptions() });
    const results = [];
    const layouts = [];
    for (const theme of ['dark', 'light']) {
      layouts.push(await verifyStackedBoard(browser, server.origin, theme));
      for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
        results.push(await verifyHandActions(browser, server.origin, viewport, viewport.width < 1000, theme));
      }
      results.push(await verifyCase(browser, server.origin, cases[0], true, theme, false, { width: 390, height: 844 }));
      results.push(await verifyCase(browser, server.origin, cases[1], false, theme, false, { width: 1280, height: 900 }));
      results.push(await verifyCase(browser, server.origin, cases[2], true, theme, false, { width: 844, height: 390 }));
      for (const touch of [false, true]) {
        for (const scenario of cases) {
          results.push(await verifyCase(browser, server.origin, scenario, touch, theme, theme === 'dark' && !touch && scenario === cases[0]));
        }
        for (const fixture of ['exact-change', 'beat-scales']) {
          results.push(await verifyEnergyAttachment(browser, server.origin, touch, fixture, theme));
        }
      }
      results.push(await verifyEnergyAttachment(browser, server.origin, true, 'beat-scales', theme, true));
    }
    const embedTheme = await verifyEmbeddedTheme(browser, server.origin);
    return { ok: true, packageHash: attestation.packageHash, negativeControls: 4, layouts, embedTheme, results };
  } finally { if (browser) await browser.close(); await server.close(); }
}

if (require.main === module) {
  verifyBoardPrompts().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
    console.error(error.message.replace(/#[A-Za-z0-9+/=]+/g, '#[snapshot]')); process.exitCode = 1;
  });
}
module.exports = { verifyBoardPrompts };
