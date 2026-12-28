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
    for (const [width, height] of [[390,844],[360,640],[844,390],[568,320],[1366,768],[320,568]]) {
      await active.setViewportSize({ width, height });
      await active.waitForTimeout(400);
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
    }
  } finally {
    await browser.close();
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
