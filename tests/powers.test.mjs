import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRoom, setFoodBase, isFed } from '../js/rules/evolution.js';
import { pairChoices, canReceive } from '../js/rules/feeding.js';
import { mealPowers, pirateTargets } from '../js/rules/powers.js';
import { usePower, takeFood, playHunt, transitionAt, tick } from '../js/rules/turns.js';

let seq = 0;
const prop = (typeId,face=0) => ({typeId,face,uid:'c'+ ++seq});
const animal = (uid,...props) => ({card:{uid},props});
function fixture(...props){
  const sp = animal('x',...props);
  const victim = animal('v',prop('parasite_fat'));
  victim.food = 2;
  victim.blueFood = 1;
  const r = normalizeRoom({
    players:[{id:'a',table:[sp,animal('y'),animal('z')]},{id:'b',table:[victim,animal('w')]}],
    game:{phase:2,autoTurns:true,step:4,activePlayerId:'a',feedingFirstId:'a',foodBase:6},
  });
  const [a,b] = r.players;
  return {r,a,b,sp,y:a.table[1],z:a.table[2],victim};
}
function pair(a,b,type){
  const card = prop(type);
  a.props.push({...card,pairWith:b.card.uid});
  b.props.push({...card,pairWith:a.card.uid});
  return card.uid;
}
const use = (r,action,id='a') => usePower(r,id,r.game.step,action,100);
const meal = (r,id='a',uid='x') => takeFood(r,id,uid,r.game.step,120);
const pirate = (uid,color) => ({kind:'piracy',uid,ownerId:'b',targetUid:'v',color});

test('Красная и синяя кража сохраняют цвет, базу и основное действие', () => {
  for (const color of ['red','blue']){
    const p = prop('piracy');
    const {r,sp,y,victim} = fixture(p,prop('big_fat'));
    pair(sp,y,'interaction');
    assert.ok(use(r,pirate(p.uid,color)));
    assert.deepEqual([sp.food,sp.blueFood,victim.food,victim.blueFood],[1,+(color==='blue'),1,+(color==='red')]);
    assert.deepEqual([r.foodCount,y.food,r.game.activePlayerId],[6,0,'a']);
    assert.equal(use(r,pirate(p.uid,color)),false);
    assert.ok(meal(r));
    assert.deepEqual([sp.food,y.food,r.foodCount],[2,1,4]);
  }
});
test('Нельзя обокрасть сытое животное, себя, пустую цель или забрать жир', () => {
  const p = prop('piracy');
  const {r,sp,victim} = fixture(p,prop('big_fat'));
  victim.food = 3;
  sp.food = 1;
  assert.deepEqual(pirateTargets(r,sp),[]);
  assert.equal(use(r,pirate(p.uid,'red')),false);
  victim.food = victim.blueFood = 0;
  victim.fat = 1;
  assert.deepEqual(pirateTargets(r,sp),[]);
});
test('Топотуны используются по одному или вместе, сброс лимита по кругу', () => {
  const stomp = prop('stomper');
  const {r,y} = fixture(stomp);
  y.props.push(prop('stomper'));
  const action = {kind:'stomper',uid:stomp.uid};
  assert.equal(use(r,action,'b'),false);
  assert.ok(use(r,action));
  assert.equal(use(r,action),false);
  assert.ok(use(r,{kind:'stompAll'}));
  assert.equal(r.foodCount,4);
  assert.ok(meal(r));
  assert.ok(meal(r,'b','w'));
  assert.equal(r.game.round,2);
  assert.ok(use(r,action));
  assert.equal(r.foodCount,1);
});
test('Спячка с первого хода и запреты на повтор и последний ход', () => {
  const c = prop('hibernation');
  const {r,a,sp} = fixture(c,prop('big_fat',1));
  const action = {kind:'hibernation',uid:c.uid};
  assert.ok(use(r,action));
  assert.ok(isFed(r,sp));
  assert.equal(canReceive(r,a,sp),false);
  assert.equal(meal(r),false);
  setFoodBase(r,1);
  assert.ok(meal(r,'a','y'));
  tick(r,r.game.step,transitionAt(r));
  assert.ok(a.table.includes(sp));
  assert.equal(sp.sleptTurn,1);
  Object.assign(r.game,{phase:2,activePlayerId:'a',foodBase:3});
  assert.equal(use(r,action),false);
  r.game.turn = 3;
  r.game.isLastTurn = true;
  assert.equal(use(r,action),false);
  r.game.isLastTurn = false;
  assert.equal(mealPowers(r,a)[0].reason,'');
});
test('Порядок двух пар меняет расход базы, решение сохраняется в комнате', () => {
  for (const red of [true,false]){
    const {r,sp,y} = fixture();
    const interaction = pair(sp,y,'interaction');
    const cooperation = pair(sp,y,'cooperation_fat');
    assert.ok(meal(r));
    const saved = normalizeRoom(JSON.parse(JSON.stringify(r)));
    assert.equal(pairChoices(saved).length,2);
    assert.equal(transitionAt(saved),null);
    assert.equal(meal(saved,'a','z'),false);
    const action = {kind:'pair',uid:red?interaction:cooperation,targetUid:'y'};
    assert.equal(use(saved,action,'b'),false);
    assert.ok(use(saved,action));
    assert.equal(saved.foodCount,red ? 4 : 5);
    assert.equal(saved.players[0].table[1].blueFood,red ? 0 : 1);
    assert.equal(saved.game.activePlayerId,'b');
    assert.equal(use(saved,action),false);
  }
});
test('Цепочка красная → синяя, синяя не запускает Взаимодействие', () => {
  const {r,sp,y,z,a} = fixture();
  const end = animal('end');
  a.table.push(end);
  pair(sp,y,'interaction');
  pair(y,z,'cooperation_fat');
  pair(z,end,'interaction');
  assert.ok(meal(r));
  assert.deepEqual([sp.food,y.food,z.blueFood,end.food,r.foodCount],[1,1,1,0,4]);
});
test('Пустая база не даёт лишней красной, пас завершает доступные действия', () => {
  const {r,sp,y} = fixture(prop('hibernation'));
  pair(sp,y,'interaction');
  setFoodBase(r,1);
  assert.ok(meal(r,'a','y'));
  assert.equal(r.game.phase,2);
  assert.equal(sp.food,0);
  assert.ok(playHunt(r,'a',r.game.step,{kind:'pass'},130,1));
  tick(r,r.game.step,transitionAt(r));
  assert.equal(r.game.turn,2);
});
test('Сброс цели в песочнице не оставляет вечного выбора', () => {
  const {r,sp,y,z,a} = fixture();
  pair(sp,y,'interaction');
  pair(sp,z,'cooperation_fat');
  meal(r);
  a.table.pop();
  tick(r,r.game.step,400);
  assert.equal(y.food,1);
  assert.equal(r.game.pendingPairs.length,0);
  assert.equal(r.game.activePlayerId,'b');
});
