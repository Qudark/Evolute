// Запуск из корня проекта с установленным playwright-core и Edge.
// Все комнаты существуют только в памяти процесса.
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');

async function run() {
  const browser = await chromium.launch(process.env.EVO_BROWSER
    ? { executablePath: process.env.EVO_BROWSER } : { channel: 'msedge' });
  const data = new Map();
  const root = process.cwd();
  function check(label, ok, details) {
    console.log(ok ? 'PASS' : 'FAIL', label, details);
    if (!ok) process.exitCode = 1;
  }
  async function open(width, height) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true });
    page.setDefaultTimeout(12000);
    await page.exposeFunction('readKV', key => data.get(key));
    await page.exposeFunction('writeKV', (key, value) => {
      data.set(key, { value });
      return true;
    });
    await page.addInitScript(() => {
      window.storage = { get: window.readKV, set: window.writeKV };
    });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
      if (url.origin !== 'http://localhost' || !file.startsWith(root + path.sep) ||
          !fs.existsSync(file)) return route.abort();
      return route.fulfill({ path: file });
    });
    await page.goto('http://localhost/');
    return page;
  }
  try {
    const a = await open(390, 844);
    const b = await open(1366, 768);
    await a.fill('#createName', 'Host');
    await a.click('#btnCreate');
    await a.waitForSelector('#lobbyCodeBig');
    const label = await a.textContent('#lobbyCodeBig');
    const code = label.replace(/\s/g, '');
    await b.fill('#joinCode', label);
    await b.fill('#joinName', 'Guest');
    await b.click('#btnJoin');
    await b.waitForSelector('#joinErr:not(:empty), #lobbyCodeBig:visible');
    const error = await b.textContent('#joinErr');
    check('Paste room code', !error, error);
    if (error) {
      await b.fill('#joinCode', code);
      await b.click('#btnJoin');
    }
    await b.waitForSelector('#lobbyCodeBig');
    await a.click('#btnStart');
    await b.waitForSelector('#turnChip');
    const active = await a.locator('#turnChip.my-turn').count() ? a : b;
    await active.setViewportSize({ width: 390, height: 844 });
    await active.evaluate(async () => {
      const { mutate } = await import('./js/board/state.js');
      await mutate(r => {
        for (const p of r.players) {
          p.table = Array.from({ length: 8 }, () => ({ card: r.deck.pop(), props: [] }));
        }
      });
    });
    // Дождаться первого опроса хранилища (2500 мс).
    await active.waitForTimeout(3000);
    const row = active.locator('.opponent-table');
    await row.evaluate(el => { el.scrollLeft = 250; });
    await active.waitForTimeout(250);
    const before = await row.evaluate(el => el.scrollLeft);
    await active.click('#readyTurn');
    await active.waitForSelector('#turnChip:not(.my-turn)');
    const after = await row.evaluate(el => el.scrollLeft);
    check('Opponent scroll', before > 0 && Math.abs(after - before) < 2, { before, after });
    for (const [width, height] of [[390,844],[360,640],[844,390],[568,320],[1366,768],[1536,730],[1920,880],[320,568]]) {
      await active.setViewportSize({ width, height });
      await active.waitForTimeout(400);
      const layout = await active.evaluate(() => {
        const size = el => {
          // offsetHeight округляет координаты обеих границ по отдельности.
          const style = getComputedStyle(el);
          return [parseFloat(style.width), parseFloat(style.height)];
        };
        const rows = ['opponentStrip', 'playerTable'].map(id => document.getElementById(id));
        const deck = document.getElementById('drawPile').getBoundingClientRect();
        const discard = getComputedStyle(document.getElementById('discardPile'));
        return {
          rows: rows.map(size),
          cards: [...new Set(rows.flatMap(row => [...row.querySelectorAll('.minicard')].map(el => size(el).join('×'))))],
          deckLeft: deck.left > 0 && deck.right < innerWidth / 2,
          discardHidden: discard.visibility === 'hidden',
        };
      });
      // При делении нечётного остатка flex допускает разницу 1/64 CSS-пикселя.
      const equalRows = layout.rows[0].every((n,i) => Math.abs(n - layout.rows[1][i]) < 0.02);
      check('Equal rows and cards', equalRows &&
        layout.cards.length === 1 && layout.deckLeft && layout.discardHidden, layout);
      const overflow = await active.evaluate(() =>
        ['opponentScroll', 'playerTable'].map(id => {
          const zone = document.getElementById(id);
          const rect = zone.getBoundingClientRect();
          const card = zone.querySelector('.minicard').getBoundingClientRect();
          return Math.ceil(Math.max(0, rect.top - card.top, card.bottom - rect.bottom));
        }));
      check(width + 'x' + height, overflow.every(px => px <= 1), overflow);
    }
    await active.setViewportSize({ width: 390, height: 844 });
    await active.waitForTimeout(400);
    const handSize = () => active.evaluate(async () =>
      (await import('./js/board/state.js')).myPlayer().hand.length);
    const pile = active.locator('#drawPile .minicard').first();
    const dragDeck = async y => {
      const source = await pile.boundingBox();
      await active.mouse.move(source.x + 15, source.y + 15);
      await active.mouse.down();
      await active.mouse.move(70, y, { steps: 10 });
      await active.mouse.up();
      await active.waitForTimeout(200);
    };
    const start = await handSize();
    await dragDeck((await active.locator('#handRow').boundingBox()).y + 22);
    check('Drag draws one card', await handSize() === start + 1, await handSize());
    await dragDeck(12);
    check('Drop outside hand draws nothing', await handSize() === start + 1, await handSize());
    await pile.click();
    await active.waitForTimeout(200);
    check('Click draws one card', await handSize() === start + 2, await handSize());

    const card = await active.locator('#handRow .hand-card').last().boundingBox();
    await active.mouse.move(card.x + 12, card.y + 12);
    await active.mouse.down();
    await active.mouse.move(card.x + 12, card.y - 100, {steps: 8});
    const discard = active.locator('#discardPile');
    await discard.waitFor({state: 'visible'});
    const drop = await discard.boundingBox();
    await active.mouse.move(drop.x + drop.width / 2, drop.y + drop.height / 2, {steps: 5});
    await active.mouse.up();
    await discard.waitFor({state: 'hidden'});
    await active.waitForTimeout(250);
    check('Discard appears only during a hand drag', await handSize() === start + 1, await handSize());

    const counts = await active.evaluate(async () => {
      const state = await import('./js/board/state.js');
      const storage = await import('./js/storage/index.js');
      const write = window.storage.set;
      window.storage.set = async () => { throw Error('offline'); };
      try {
        await state.mutate(r => { r.players[0].hand.pop(); });
      } finally {
        window.storage.set = write;
      }
      const room = state.getRoom();
      return [room.players[0].hand.length, (await storage.getRoom(room.code)).players[0].hand.length];
    });
    check('Failed write leaves hand unchanged', counts[0] === counts[1], counts);

    // Развилки розыгрыша и сброс занимают центр стола, карты остаются видны.
    await active.evaluate(async () => {
      const { mutate, myPlayer } = await import('./js/board/state.js');
      const { buildDeck } = await import('./js/data/deck.js');
      const id = myPlayer().id;
      await mutate(r => {
        const p = r.players.find(p => p.id === id);
        const deck = buildDeck();
        p.hand = ['parasite_predator','symbiosis'].map(t => deck.find(c => c.typeId === t));
      });
    });
    const play = type => active.evaluate(async type => {
      const { myPlayer } = await import('./js/board/state.js');
      const { handleDrop } = await import('./js/board/drop-handlers.js');
      const p = myPlayer();
      const [leftUid,rightUid] = p.table.map(s => s.card.uid);
      handleDrop({kind:'hand', ...p.hand[0]}, {type,playerId:p.id,speciesUid:leftUid,leftUid,rightUid});
    },type);
    await play('attach');
    await active.keyboard.press('Escape');
    check('Cancel keeps both cards', await handSize() === 2 && await active.isHidden('#inlineActions'));
    await play('attach');
    await active.locator('#cardOptions button').last().click();
    await active.waitForSelector('#handRow .hand-card:only-child');
    await play('pair');
    await active.locator('#cardOptions button').first().click();
    await active.waitForSelector('#playerTable .pair-connector');
    check('Choose face and symbiont inline', await handSize() === 0 && !await active.locator('dialog').count());
    const last = active.locator('.player-species .minicard').last();
    await last.scrollIntoViewIfNeeded();
    const rect = await last.boundingBox();
    await active.mouse.move(rect.x + rect.width/2,rect.y + rect.height/2);
    await active.mouse.down();
    await active.waitForTimeout(650);
    await active.mouse.up();
    await active.click('#cardOptions button');
    await active.waitForFunction(() => document.querySelectorAll('.player-species').length === 7);
    check('Discard via table', await active.isHidden('#inlineActions'));

    // Два кандидата читают один снимок отдельного лобби до первой записи.
    const lobby = await open(390, 844);
    await lobby.fill('#createName', 'Owner');
    await lobby.selectOption('#createMax', '3');
    await lobby.click('#btnCreate');
    await lobby.waitForSelector('#lobbyCodeBig');
    const key = [...data.keys()].find(k => k !== 'evo_room_' + code);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    let waiting = 0;
    const guests = await Promise.all([open(390, 844), open(390, 844)]);
    for (const p of guests) {
      await p.exposeFunction('barrier', async () => {
        if (++waiting === 2) release();
        await gate;
      });
      await p.evaluate(() => {
        const read = window.storage.get;
        window.storage.get = async k => {
          const v = await read(k);
          await window.barrier();
          return v;
        };
      });
    }
    const results = await Promise.all(guests.map((p, i) => p.evaluate(async args => {
      const { onJoin } = await import('./js/lobby/actions.js');
      return new Promise(resolve => onJoin({
        ...args, onSuccess: () => resolve('joined'), onError: resolve,
      }));
    }, { code: JSON.parse(data.get(key).value).code, name: 'Guest' + i })));
    const players = JSON.parse(data.get(key).value).players.map(p => p.name);
    check('Concurrent joins', players.length === 3 && results.every(x => x === 'joined'), { results, players });
    if (players.length === 3) {
      await lobby.click('#btnStart');
      const name = lobby.locator('#opponentNameFixed');
      await name.waitFor();
      const first = await name.textContent();
      await lobby.click('#oppArrowRight');
      const next = await name.textContent();
      await lobby.click('#oppArrowLeft');
      check('Carousel switches both ways', first !== next && await name.textContent() === first, [first, next]);
      await lobby.evaluate(async () => {
        const { mutate } = await import('./js/board/state.js');
        const { buildDeck } = await import('./js/data/deck.js');
        const { setPhase, setFoodBase } = await import('./js/rules/evolution.js');
        await mutate(r => {
          const deck = buildDeck();
          const [p,q,t] = r.players;
          const prop = (id,face=0) => ({...deck.find(c => c.typeId === id),face});
          p.table = [{card:deck.pop(),props:[prop('parasite_predator',1)]}];
          q.table = [{card:deck.pop(),props:[prop('camouflage')]}];
          t.table = [{card:deck.pop()}];
          setPhase(r,2);
          setFoodBase(r,1);
          Object.assign(r.game,{activePlayerId:p.id,step:4});
        });
      });
      await lobby.tap('#huntButton');
      check('Focus edible opponent', await name.textContent() === next &&
        await lobby.locator('[data-hunt="prey"]').count() === 1,await name.textContent());
      await lobby.emulateMedia({reducedMotion:'reduce'});
      const motion = await lobby.locator('[data-hunt="prey"] .minicard').evaluate(el => getComputedStyle(el).animationName);
      check('Reduced motion retains target without shaking',motion === 'none',motion);
      await lobby.click('#oppArrowLeft');
      await lobby.locator('.opponent-species:not([data-hunt])').tap();
      check('Explain protected target inline', (await lobby.textContent('#huntHint')).includes('Острое зрение'),
        await lobby.textContent('#huntHint'));
    }
  } finally {
    await browser.close();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
