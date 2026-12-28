// Запускать явно. Нужны playwright-core, Chromium и доступ к Firebase.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const emulator = process.env.EVO_EMULATOR_PORT;
const url = process.env.EVO_URL || 'http://127.0.0.1:8765/';

async function turns(a,b){
  const pages = [a,b];
  const phase = n => Promise.all(pages.map(p => p.waitForSelector('#turnChip[data-phase="' + n + '"]')));
  const current = async () => await a.locator('#turnChip').evaluate(e => e.classList.contains('my-turn')) ? a : b;
  const shot = async name => {
    if (process.env.EVO_SHOT) await a.screenshot({path:process.env.EVO_SHOT.replace('.png','-' + name + '.png')});
  };
  await phase(0);
  const first = await current();
  for (const p of [first, first === a ? b : a]){
    await p.waitForSelector('#readyTurn');
    // У каждого заведомо хватит голодных животных на любой бросок.
    await p.evaluate(async () => {
      const {myPlayer} = await import('./js/board/state.js');
      const {handleDrop} = await import('./js/board/drop-handlers.js');
      const me = myPlayer();
      for (const card of me.hand.slice(0,5)){
        handleDrop({kind:'hand', uid:card.uid}, {type:'newspecies', playerId:me.id});
      }
    });
    await p.waitForFunction(() => document.querySelectorAll('.player-species').length === 5);
    if (p === a) await shot('development');
    await p.click('#readyTurn');
  }
  await phase(1);
  await a.waitForSelector('#rollTray span');
  await shot('roll');
  await phase(2);
  const count = await a.locator('#foodPool i').count();
  assert.ok(count >= 3 && count <= 8);
  assert.equal(await b.locator('#foodPool i').count(), count);
  console.log('Rolled', count);
  await a.waitForTimeout(500);
  await shot('pool');
  let previous;
  for (let n = count; n > 0; n--){
    const active = await current();
    assert.notEqual(active, previous);
    previous = active;
    assert.ok(await (active === a ? b : a).isDisabled('#foodPool'));
    if (n === count - 1){
      await active.click('.player-species .food-badge');
      await active.click('#takeRed');
    } else {
      await active.click('#foodPool');
      assert.equal(await active.locator('dialog, #inlineActions:visible').count(),0);
      await active.locator('.needs-food .minicard').first().click();
    }
    await Promise.all(pages.map(p => p.waitForFunction(left =>
      document.querySelectorAll('#foodPool i').length === left, n - 1)));
  }
  await phase(3);
  await shot('extinction');
  await phase(0);
  assert.notEqual(await current(), first);
  for (const p of pages){
    assert.equal(await p.getAttribute('#turnChip', 'data-turn'), '2');
    assert.equal(await p.locator('.species').count(),count);
    const hands = await p.evaluate(() => window.testRoomState().players.map(p => [p.hand.length,p.table.length]));
    for (const [hand,table] of hands) assert.equal(hand,table+2);
    assert.equal(await p.textContent('#bankTotal'),'0');
  }
  await shot('next');
  for (const p of pages){
    const events = await p.evaluate(() => window.motions);
    assert.equal(events.filter(e => e === 'red').length,count);
    assert.ok(events.includes('extinction'));
    assert.equal(events.filter(e => e === 'deal').length,12 + count + 2);
  }
}

async function hunt(a,b){
  const shot = async (p,name) => {
    if (process.env.EVO_SHOT) await p.screenshot({path:process.env.EVO_SHOT.replace('.png','-' + name + '.png')});
  };
  await a.evaluate(async () => {
    const {mutate} = await import('./js/board/state.js');
    const {buildDeck} = await import('./js/data/deck.js');
    const {setPhase, setFoodBase} = await import('./js/rules/evolution.js');
    await mutate(r => {
      const deck = buildDeck();
      const card = (typeId,face = 0) => ({
        ...deck.splice(deck.findIndex(c => c.typeId === typeId),1)[0], face,
      });
      const [p,q] = r.players;
      p.table = Array.from({length:3}, () => ({card:deck.pop(),props:[card('parasite_predator',1)]}));
      q.table = [
        {card:deck.pop(),props:[card('taildrop'),card('poisonous')]},
        {card:deck.pop()}, {card:deck.pop()},
      ];
      p.hand = []; q.hand = []; r.deck = deck;
      setPhase(r,2);
      setFoodBase(r,1);
      Object.assign(r.game,{activePlayerId:p.id, feedingFirstId:p.id, diceTotal:1, step:4});
    });
  });
  const wait = (step, page) => page.waitForFunction(n => window.testRoomState().game.step === n,step);
  await wait(4,b);
  await a.tap('#huntButton');
  const predators = a.locator('.player-species[data-hunt="hunter"]');
  const prey = a.locator('.opponent-species[data-hunt="prey"]');
  assert.equal(await predators.count(),3);
  await predators.first().tap();
  assert.equal(await prey.count(),3);
  assert.equal(await prey.first().locator('.minicard').evaluate(c => getComputedStyle(c).animationName),'hungryShake');
  await shot(a,'targets');
  await a.tap('#backHunt');
  await a.tap('#huntSelection [data-cancel]');
  assert.equal(await a.locator('[data-hunt]').count(),0);
  await a.tap('#huntButton');
  await predators.first().tap();
  await prey.first().tap();
  await b.waitForSelector('#defense');
  await shot(b,'defense');
  await b.locator('#huntOptions button').filter({hasText:'Отбрасывание хвоста'}).first().click();
  await wait(6,a);
  assert.equal(await a.textContent('#bankTotal'),'1');
  await a.waitForSelector('.player-species .token.blue');
  await b.click('#foodPool');
  await b.locator('.needs-food .minicard').last().click();
  await wait(7,a);
  assert.equal(await a.textContent('#bankTotal'),'0');
  await a.tap('#huntButton');
  assert.equal(await predators.count(),2);
  await predators.first().tap();
  await prey.nth(1).tap();
  await wait(8,b);
  await shot(a,'result');
  const state = await b.evaluate(async () => {
    const {getRoom} = await import('./js/board/state.js');
    const {players:[p,q],game:g} = getRoom();
    return [p.table[0].blueFood,p.table[1].blueFood,q.table.length,q.discard.length,g.foodBase,g.phase];
  });
  assert.deepEqual(state,[1,2,2,2,0,2]);
  await a.tap('#huntButton');
  assert.equal(await predators.count(),0);
  assert.equal(await prey.count(),2);
  await a.tap('#huntSelection [data-cancel]');
  await a.tap('#passHunt');
  await b.waitForSelector('#turnChip[data-turn="2"]');
  for (const p of [a,b]){
    const events = await p.evaluate(() => window.motions);
    assert.equal(events.filter(e => e === 'attack').length,2);
    for (const kind of ['defense','discard','blue','red']) assert.ok(events.includes(kind),kind);
  }
}

async function powers(a,b){
  await a.evaluate(async () => {
    const {mutate} = await import('./js/board/state.js');
    const {buildDeck} = await import('./js/data/deck.js');
    const {setPhase,setFoodBase} = await import('./js/rules/evolution.js');
    await mutate(r => {
      const deck = buildDeck();
      const card = (typeId,face=0) => ({...deck.splice(deck.findIndex(c => c.typeId === typeId),1)[0],face});
      const [p,q] = r.players;
      const animal = (...props) => ({card:card('fast'),props});
      const x = animal(), y = animal(card('big_predator'),card('stomper'));
      for (const type of ['interaction','cooperation_predator']){
        const pair = card(type);
        x.props.push({...pair,pairWith:y.card.uid});
        y.props.push({...pair,pairWith:x.card.uid});
      }
      p.table = [x,y,animal(card('hibernation'),card('stomper')),animal(card('piracy'),card('big_fat',1))];
      q.table = [{card:deck.pop(),props:[card('big_predator')],food:1}];
      p.hand = []; q.hand = []; r.deck = deck;
      setPhase(r,2);
      setFoodBase(r,7);
      Object.assign(r.game,{activePlayerId:p.id,feedingFirstId:p.id,diceTotal:7,step:4});
    });
  });
  const wait = async step => Promise.all([a,b].map(page =>
    page.waitForFunction(n => window.testRoomState().game.step === n,step)));
  const choose = text => a.locator('#powerOptions button').filter({hasText:text}).first().tap();
  const shot = async name => {
    if (process.env.EVO_SHOT) await a.screenshot({path:process.env.EVO_SHOT.replace('.png','-' + name + '.png')});
  };
  await wait(4);
  const sizes = () => a.evaluate(() =>
    ['#opponentStrip', '#playerTable', '.opponent-species .minicard',
     '.player-species .minicard', '#drawPile'].map(selector => {
      const el = document.querySelector(selector);
      const style = getComputedStyle(el);
      return [parseFloat(style.width), parseFloat(style.height)];
    }));
  const before = await sizes();
  assert.ok(before[0].every((n,i) => Math.abs(n - before[1][i]) < 0.02));
  assert.deepEqual(before[2], before[3]);
  await a.tap('#powerButton');
  await a.waitForSelector('#powerActions');
  assert.deepEqual(await sizes(), before, 'Меню свойств изменило размеры стола');
  await shot('menu');
  await choose('Пиратство');
  await choose('EvoB');
  await wait(5);
  await a.tap('#powerButton');
  await choose('Все топотуны');
  await wait(6);
  await a.tap('#powerButton');
  await choose('Спячка');
  await wait(7);
  assert.equal(await b.textContent('#bankTotal'),'5');
  assert.equal(await a.locator('.player-species .power-used').count(),4);
  await a.tap('#foodPool');
  assert.equal(await a.locator('dialog, #inlineActions:visible').count(),0);
  assert.equal(await a.locator('.needs-food').count(),2);
  assert.equal(await a.locator('.stores-fat').count(),1);
  assert.equal(await a.locator('.needs-food .minicard').first().evaluate(e=>getComputedStyle(e).animationName),'hungryShake');
  await shot('select');
  await a.tap('#foodPool');
  assert.equal(await a.locator('.meal-target').count(),0);
  assert.equal(await a.textContent('#bankTotal'),'5');
  await a.tap('#foodPool');
  await a.locator('.needs-food').first().tap();
  await wait(8);
  await shot('chain');
  assert.equal(await a.locator('#pairActions button').count(),2);
  await a.tap('#pairActions .blue');
  await wait(9);
  const result = await b.evaluate(() => {
    const {game:g,players:[p,q]} = window.testRoomState();
    return [g.activePlayerId === q.id,g.foodBase,p.table[1].food,p.table[1].blueFood,
      p.table[2].sleptTurn,p.table[3].food,q.table[0].food,g.pendingPairs.length];
  });
  assert.deepEqual(result,[true,3,2,1,1,1,0,0]);
}

async function endgame(a,b,testRoom){
  const pages = [a,b];
  const phase = n => Promise.all(pages.map(p => p.waitForSelector('#turnChip[data-phase="' + n + '"]')));
  const shot = async name => {
    if (process.env.EVO_SHOT) await a.screenshot({path:process.env.EVO_SHOT.replace('.png','-' + name + '.png')});
  };
  // Подготовить только предпоследнее кормление с тремя картами в колоде.
  await a.evaluate(async () => {
    const {mutate} = await import('./js/board/state.js');
    const {buildDeck} = await import('./js/data/deck.js');
    const {setPhase,setFoodBase} = await import('./js/rules/evolution.js');
    await mutate(r => {
      const deck = buildDeck();
      const [p,q] = r.players;
      const fast = deck.splice(deck.findIndex(c => c.typeId === 'fast'),1)[0];
      p.table = [{card:deck.pop(),props:[fast]}, {card:deck.pop()}];
      q.table = [{card:deck.pop(),food:1}];
      p.hand = []; q.hand = [];
      r.deck = deck.splice(0,3);
      p.discard = deck.splice(0,38);
      q.discard = deck;
      setPhase(r,2);
      setFoodBase(r,1);
      Object.assign(r.game,{firstPlayerId:q.id,activePlayerId:p.id,feedingFirstId:p.id,diceTotal:1,step:40});
    });
  });
  await phase(2);
  await a.tap('#foodPool');
  await a.locator('.needs-food').first().tap();
  await phase(3);
  assert.equal(await b.locator('.opponent-species.dying').count(),1);
  await shot('extinction');
  await phase(0);
  for (const p of pages){
    const data = await p.evaluate(() => {
      const {game:g,deck,players:[a,b]} = window.testRoomState();
      return [g.turn,g.isLastTurn,g.firstPlayerId === a.id,deck.length,a.hand.length,b.hand.length,a.discard.length];
    });
    assert.deepEqual(data,[2,true,true,0,1,2,39]);
    await p.waitForSelector('#turnChip.last-turn');
  }
  await shot('last');
  await a.tap('#readyTurn');
  await b.click('#readyTurn');
  await phase(1);
  await phase(2);
  for (let i=0;i<2;i++){
    const active = await a.locator('#turnChip.my-turn').count() ? a : b;
    const step = await active.evaluate(() => window.testRoomState().game.step);
    await active.click('#foodPool');
    await active.click('.needs-food');
    await Promise.all(pages.map(p => p.waitForFunction(s => window.testRoomState().game.step > s,step)));
  }
  await phase(3);
  for (const p of pages){
    await p.waitForSelector('#scoreScreen:not([hidden])');
    assert.equal(await p.textContent('#winnerName'),'EvoA');
    assert.deepEqual(await p.locator('#scoreList b').allTextContents(),['3','2']);
    assert.ok(await p.evaluate(() => document.querySelector('#scoreScreen').scrollWidth <= innerWidth));
  }
  await shot('scores');
  await a.tap('#backToTable');
  await a.tap('#showScores');
  await a.waitForSelector('#scoreScreen:not([hidden])');
  const raw = await b.evaluate(async code =>
    (await firebase.database().ref('evo_room_' + code).get()).val(),testRoom.code);
  assert.equal(raw.game.finished,true);
  assert.deepEqual(raw.game.winners,[raw.players[0].id]);
  assert.deepEqual(raw.game.scores.map(row => row.total),[3,2]);
  await b.reload({waitUntil:'domcontentloaded',timeout:90000});
  await b.fill('#joinCode',testRoom.code);
  await b.fill('#joinName','EvoB');
  await b.click('#btnJoin');
  await b.waitForSelector('#scoreScreen:not([hidden])');
  assert.deepEqual(await b.locator('#scoreList b').allTextContents(),['3','2']);
  await b.evaluate(async () => {
    const {mutate} = await import('./js/board/state.js');
    await mutate(r => { r.players[0].table = []; });
  });
  assert.equal(await b.evaluate(async () =>
    (await import('./js/board/state.js')).getRoom().players[0].table.length),1);
}

async function run(){
  const browser = await chromium.launch({ executablePath: process.env.EVO_BROWSER });
  const errors = [];
  const a = await browser.newPage({ viewport:{ width:390, height:844 }, hasTouch:true });
  const b = await browser.newPage();
  let testRoom;
  try {
    // Оба клиента используют одну и ту же версию SDK с CDN.
    const sdk = new Map();
    for (const p of [a,b]){
      p.setDefaultTimeout(35000);
      if (emulator) {
        assert.ok(/^\d+$/.test(emulator) && +emulator > 0 && +emulator < 65536);
        await p.route('**/js/config.js*', route => route.fulfill({
          contentType:'text/javascript',
          body:"export const FIREBASE_CONFIG={projectId:'demo-evolute',apiKey:'demo',databaseURL:'https://demo-evolute.firebaseio.com'};",
        }));
        await p.route('**/js/storage/backend-firebase.js*', async route => {
          const source = await (await route.fetch()).text();
          const init = 'db = firebase.database();';
          assert.ok(source.includes(init));
          await route.fulfill({contentType:'text/javascript',
            body:source.replace(init, init + " db.useEmulator('127.0.0.1'," + Number(emulator) + ");")});
        });
      }
      await p.route('https://fonts.googleapis.com/**', route => route.fulfill({contentType:'text/css',body:''}));
      await p.route('https://telegram.org/js/**', route => route.fulfill({contentType:'text/javascript',body:''}));
      await p.route('https://www.gstatic.com/firebasejs/**', async route => {
        const src = route.request().url();
        if (process.env.EVO_SDK_DIR) {
          const path = require('node:path');
          return route.fulfill({path:path.join(process.env.EVO_SDK_DIR, path.basename(new URL(src).pathname))});
        }
        for (let i = 0; i < 3 && !sdk.has(src); i++){
          try {
            const response = await route.fetch({timeout:18000});
            if (response.ok()) sdk.set(src, await response.body());
          } catch (err) { console.warn('Firebase CDN', err.message.split('\n')[0]); }
        }
        if (!sdk.has(src)) return route.continue();
        await route.fulfill({contentType:'text/javascript', body:sdk.get(src)});
      });
      p.on('pageerror', e => errors.push(e.stack || e.message));
      p.on('console', msg => {
        if (msg.type() === 'warning' && msg.text().includes('FIREBASE')) console.warn(msg.text().slice(0,450));
      });
      p.on('requestfailed', req => console.warn(req.url().split('?')[0], req.failure().errorText));
      await p.addInitScript(() => {
        window.motions = [];
        new MutationObserver(records => {
          for (const record of records) for (const node of record.addedNodes){
            if (node.dataset?.motion && node.getAnimations().length) window.motions.push(node.dataset.motion);
          }
        }).observe(document,{childList:true,subtree:true});
      });
      await p.goto(url, {waitUntil:'domcontentloaded', timeout:90000});
      console.log('Loaded', url);
      await p.waitForSelector('#rollFood', {state:'attached'});
      // Playwright опрашивает синхронный предикат. Загружаем модуль заранее.
      await p.evaluate(async () => {
        window.testRoomState = (await import('./js/board/state.js')).getRoom;
      });
      assert.equal(await p.evaluate(() => window.firebase?.apps.length), 1);
    }
    if (process.argv.includes('--race')){
      assert.ok(emulator, 'Для проверки гонок нужен локальный эмулятор');
      for (let i = 0; i < 100; i++){
        const maxPlayers = i % 2 ? 2 : 3;
        const code = await a.evaluate(async limit => {
          const storage = await import('./js/storage/index.js');
          const {genCode} = await import('./js/lobby/codegen.js');
          const code = genCode();
          const room = {code, maxPlayers:limit, status:'lobby', players:[{name:'Host', id:'host'}]};
          if (!await storage.createRoom(code,room) || await storage.createRoom(code,room)){
            throw Error('Коллизия кода комнаты');
          }
          return code;
        },maxPlayers);
        const joined = await Promise.all([a,b].map((page,index) => page.evaluate(async args => {
          const {onJoin} = await import('./js/lobby/actions.js');
          return new Promise(resolve => onJoin({...args,
            onSuccess:() => resolve(args.name), onError:() => resolve(null)}));
        },{code,name:'Guest' + index})));
        const names = await a.evaluate(async code => {
          const storage = await import('./js/storage/index.js');
          const room = await storage.getRoom(code);
          return room.players.map(p => p.name);
        },code);
        assert.equal(names.length,maxPlayers);
        assert.deepEqual(names.sort(), ['Host', ...joined.filter(Boolean)].sort());
      }
      assert.deepEqual(errors, []);
      console.log('PASS 100 concurrent joins and code collisions');
      return;
    }
    // Создаём только по свободному ключу, без перезаписи чужой комнаты.
    testRoom = await a.evaluate(async () => {
      const {genCode, genId} = await import('./js/lobby/codegen.js');
      const code = genCode(), id = genId();
      const ref = firebase.database().ref('evo_room_' + code);
      const result = await ref.transaction(current => current === null ? {
        code, maxPlayers:2, status:'lobby', players:[{id, name:'EvoA'}],
        createdAt:Date.now(), phase:0, foodCount:0,
      } : undefined);
      if (!result.committed) throw Error('Код уже занят');
      return {code, id};
    });
    console.log('Test room', testRoom.code);
    for (const [p, name] of [[a,'EvoA'], [b,'EvoB']]){
      await p.fill('#joinCode', testRoom.code);
      await p.fill('#joinName', name);
      await p.click('#btnJoin');
      await p.waitForSelector('#lobbyCodeBig');
    }
    await a.click('#btnStart');
    await b.waitForSelector('#turnChip');
    await a.waitForSelector('#turnChip');
    if (process.argv.includes('--endgame')){
      await endgame(a,b,testRoom);
      assert.deepEqual(errors, []);
      console.log('PASS extinction, deal, last turn, results, Firebase');
      return;
    }
    if (process.argv.includes('--powers')){
      await powers(a,b);
      assert.deepEqual(errors, []);
      console.log('PASS powers, direct feeding, animation, pair order, sync');
      return;
    }
    if (process.argv.includes('--hunt')){
      await hunt(a,b);
      assert.deepEqual(errors, []);
      console.log('PASS predator, defense, empty base, meal and pass');
      return;
    }
    if (process.argv.includes('--turns')){
      await turns(a,b);
      assert.deepEqual(errors, []);
      console.log('PASS Firebase, mobile, evolution, roll, round-robin feeding, next turn');
      return;
    }
    // Совместимость с комнатами этапа 1, где игроки сами меняют фазу.
    await a.evaluate(async () => {
      const {mutate} = await import('./js/board/state.js');
      await mutate(r => { delete r.game.autoTurns; });
    });
    await a.evaluate(async () => {
      const {myPlayer} = await import('./js/board/state.js');
      const {handleDrop} = await import('./js/board/drop-handlers.js');
      const p = myPlayer();
      handleDrop({kind:'hand', uid:p.hand[0].uid}, {type:'newspecies', playerId:p.id});
    });
    await b.waitForSelector('.opponent-species .food-badge');
    const initial = await b.evaluate(async code =>
      (await firebase.database().ref('evo_room_' + code).get()).val().players[0].table[0], testRoom.code);
    assert.deepEqual([initial.food, initial.blueFood, initial.fat, initial.sleptTurn], [0,0,0,0]);
    await a.evaluate(async () => {
      const {mutate} = await import('./js/board/state.js');
      await mutate(r => {
        const sp = r.players[0].table[0];
        for (let i = 0; i < 2; i++){
          const pile = [r.deck, ...r.players.map(p => p.hand)].find(cards => cards.some(c => c.typeId.endsWith('_fat')));
          const index = pile.findIndex(c => c.typeId.endsWith('_fat'));
          const [card] = pile.splice(index, 1);
          sp.props.push({...card, face:1});
        }
      });
    });
    await a.tap('#menuDots');
    await a.selectOption('#phaseSelect', '2');
    await b.waitForSelector('#turnChip[data-phase="2"]');
    await a.tap('#rollFood');
    await b.waitForFunction(() => Number(document.querySelector('#bankTotal').textContent) >= 3);
    const start = Number(await b.textContent('#bankTotal'));
    const wait = (food, blue, fat, base) => b.waitForFunction(expected => {
      const room = window.testRoomState(), sp = room.players[0].table[0];
      return [sp.food, sp.blueFood, sp.fat, room.game.foodBase, room.foodCount]
        .every((value, i) => value === expected[i]);
    }, [food, blue, fat, base, base]);
    await a.tap('.player-species .food-badge');
    await a.tap('#takeRed');
    await wait(1,0,0,start-1);
    await a.tap('#takeBlue');
    await wait(1,0,1,start-1);
    await a.tap('#takeRed');
    await wait(1,0,2,start-2);
    await a.tap('#clearFood');
    await wait(0,0,2,start-2);
    await a.selectOption('#fatAmount', '2');
    await a.tap('#useFat');
    await wait(2,2,0,start-2);
    await b.waitForSelector('.opponent-species .token.blue');
    await a.tap('#feeding [data-cancel]');
    await a.waitForSelector('#feeding', {state:'hidden'});
    assert.ok(await a.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (process.env.EVO_SHOT) await a.screenshot({path:process.env.EVO_SHOT});
    const raw = await b.evaluate(async code => (await firebase.database().ref('evo_room_' + code).get()).val(), testRoom.code);
    const sp = raw.players[0].table[0];
    assert.deepEqual([sp.food, sp.blueFood, sp.fat, sp.sleptTurn], [2,2,0,0]);
    assert.equal(raw.game.diceTotal, start);
    // Два клиента претендуют на последнюю красную фишку.
    await b.evaluate(async () => {
      const {mutate} = await import('./js/board/state.js');
      const {setFoodBase} = await import('./js/rules/evolution.js');
      await mutate(r => {
        const player = r.players[1];
        player.table.push({card:player.hand.pop()});
        r.players[0].table[0].food = 0;
        r.players[0].table[0].blueFood = 0;
        setFoodBase(r, 1);
      });
    });
    await a.waitForSelector('.opponent-species .food-badge');
    await Promise.all([a,b].map(p => p.click('.player-species .food-badge')));
    await Promise.all([a,b].map(p => p.click('#takeRed')));
    for (const p of [a,b]){
      await p.waitForFunction(() => {
        const r = window.testRoomState();
        return r.game.foodBase === 0 && r.foodCount === 0 &&
          r.players.reduce((sum, player) => sum + player.table[0].food, 0) === 1;
      });
    }
    assert.deepEqual(errors, []);
    console.log('PASS Firebase, mobile, sync, feeding, fat');
  } catch (error) {
    console.error(error, errors);
    throw error;
  } finally {
    try {
      if (testRoom) {
        const removed = await a.evaluate(async ({code,id}) => {
          const ref = firebase.database().ref('evo_room_' + code);
          // До подписки первый вызов transaction может получить null из кеша.
          const result = await ref.transaction(r => !r || r.players?.[0]?.id === id ? null : undefined);
          return result.committed && !(await ref.get()).exists();
        }, testRoom);
        assert.ok(removed, 'Проверьте очистку тестовой комнаты');
        console.log('Removed', testRoom.code);
      }
    } finally { await browser.close(); }
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
