import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRoom, PHASE, setFoodBase } from '../js/rules/evolution.js';
import { ready, startTurns, takeFood, tick, transitionAt, ROLL_MS, EMPTY_MS } from '../js/rules/turns.js';

function fixture(n = 3, rng = () => 0){
  const players = Array.from({length:n}, (_, i) => ({
    id:'p' + i, table:[{card:{uid:'v' + i}}],
  }));
  const deck = Array.from({length:84},(_,i) => ({uid:'deck'+i}));
  const room = normalizeRoom({players,deck});
  startTurns(room, 10, rng);
  return room;
}
function allReady(r){
  for (const player of r.players) ready(r, r.game.activePlayerId, r.game.step, 20, () => 0.99);
}
function roll(r, first = 0){
  allReady(r);
  tick(r, r.game.step, 20 + ROLL_MS, () => first);
}

test('Выбор первого игрока и ровно одна готовность с каждого', () => {
  const r = fixture(3, () => 0.5);
  assert.equal(r.game.firstPlayerId, 'p1');
  ready(r,'p0',1,20);
  assert.equal(r.game.step,1);
  ready(r,'p1',1,20);
  ready(r,'p1',1,20);
  assert.deepEqual(r.game.passed,['p1']);
  assert.equal(r.game.activePlayerId,'p2');
  ready(r,'p2',2,20);
  assert.equal(r.game.activePlayerId,'p0');
  ready(r,'p0',3,20);
  assert.equal(r.game.phase,PHASE.FOOD_BASE);
  assert.equal(r.game.foodBase,0);
});

test('Бросок для 2–8 игроков, восстановление и однократное завершение', () => {
  const totals = [8,12,14,20,22,26,28];
  for (let n = 2; n <= 8; n++){
    const r = fixture(n);
    allReady(r);
    const restored = normalizeRoom(JSON.parse(JSON.stringify(r)));
    const step = restored.game.step;
    tick(restored,step,19+ROLL_MS);
    assert.equal(restored.game.phase,PHASE.FOOD_BASE);
    tick(restored,step,20+ROLL_MS,() => 0.99);
    tick(restored,step,20+ROLL_MS,() => 0);
    assert.equal(restored.game.activePlayerId,'p' + (n-1));
    assert.equal(restored.game.phase,PHASE.FEEDING);
    assert.equal(restored.foodCount,totals[n-2]);
    assert.equal(restored.game.diceTotal,restored.foodCount);
  }
});

test('Ход по кругу, пропуск сытых и защита от повторного клика', () => {
  const r = fixture();
  r.players[1].table[0].props.push({typeId:'big_fat',face:0});
  roll(r,0.5);
  const step = r.game.step;
  assert.equal(takeFood(r,'p0','v0',step,5000),false);
  assert.equal(takeFood(r,'p1','v0',step,5000),false);
  assert.equal(takeFood(r,'p1','v1',step,5000),true);
  assert.equal(takeFood(r,'p1','v1',step,5000),false);
  assert.equal(r.game.activePlayerId,'p2');
  takeFood(r,'p2','v2',step+1,5100);
  takeFood(r,'p0','v0',step+2,5200);
  assert.equal(r.game.activePlayerId,'p1');
  assert.equal(r.game.round,2);
  assert.equal(r.foodCount,9);
  takeFood(r,'p1','v1',step+3,5300);
  assert.equal(r.game.phase,PHASE.EXTINCTION);
  tick(r,r.game.step,transitionAt(r));
  assert.equal(r.game.turn,2);
  assert.equal(r.game.phase,PHASE.DEVELOPMENT);
  assert.equal(r.game.foodBase,0);
  assert.deepEqual(r.game.passed,[]);
});

test('Последняя фишка, вымирание, сохранение жира и смена первого', () => {
  const r = fixture(2);
  const sp = r.players[0].table[0];
  sp.props.push({typeId:'big_fat',face:1});
  sp.fat = 1;
  sp.usedProps = ['abc'];
  roll(r);
  setFoodBase(r,1);
  takeFood(r,'p0','v0',r.game.step,5000);
  tick(r,r.game.step,transitionAt(r));
  assert.equal(r.game.activePlayerId,'p1');
  assert.equal(r.game.turn,2);
  assert.equal(sp.food,0);
  assert.equal(sp.fat,1);
  assert.deepEqual(sp.usedProps,[]);
  assert.equal(r.players[1].table.length,0);
  assert.equal(r.players[1].discard[0].uid,'v1');
  assert.equal(r.foodCount,0);
  roll(r);
  assert.equal(r.game.phase,PHASE.FEEDING);
});

test('Жир расходуется вместо красной, очередь сдвигается', () => {
  const r = fixture(2);
  const sp = r.players[0].table[0];
  sp.props.push({typeId:'big_fat',face:1});
  sp.fat = 1;
  roll(r);
  assert.equal(takeFood(r,'p0','v0',r.game.step,5000,1),true);
  assert.equal(sp.blueFood,1);
  assert.equal(r.game.activePlayerId,'p1');
  assert.equal(r.foodCount,8);
});

test('Пустой стол и ручной сброс активного животного не блокируют игру', () => {
  const r = fixture(2);
  roll(r);
  r.players[0].table = [];
  tick(r,r.game.step,transitionAt(r));
  assert.equal(r.game.activePlayerId,'p1');
  r.players[1].table = [];
  tick(r,r.game.step,transitionAt(r));
  tick(r,r.game.step,transitionAt(r));
  assert.equal(r.game.turn,2);
  roll(r);
  assert.equal(transitionAt(r),20 + ROLL_MS + EMPTY_MS);
  tick(r,r.game.step,transitionAt(r));
  tick(r,r.game.step,transitionAt(r));
  assert.equal(r.game.turn,3);
});
