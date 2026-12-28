import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRoom, PHASE } from '../js/rules/evolution.js';
import { tick, transitionAt, EXTINCTION_MS } from '../js/rules/turns.js';

let uid = 0;
const card = (typeId = 'fast',face = 0) => ({typeId,uid:'c'+ ++uid,face});
const animal = (food,...props) => ({card:card(),food,props});
const player = (id,...table) => ({id,name:id,table});
function fixture(players,n,final = false){
  return normalizeRoom({
    players, deck:Array.from({length:n},() => card()),
    game:{autoTurns:true,turn:4,phase:PHASE.EXTINCTION,step:39,phaseStartedAt:100,
      isLastTurn:final,firstPlayerId:players[0].id},
  });
}
function complete(r){
  tick(r,39,100 + EXTINCTION_MS);
}

test('Голод и яд, спячка, сброс пары один раз, пустая рука', () => {
  const dead = animal(0);
  const poisoned = {...animal(1,card('big_predator',1)),food:2,poisoned:true};
  const sleeper = {...animal(0,card('hibernation')),sleptTurn:4};
  const pair = card('interaction');
  dead.props.push({...pair,pairWith:sleeper.card.uid});
  sleeper.props.push({...pair,pairWith:dead.card.uid});
  const a = player('a',dead,sleeper,poisoned);
  const b = player('b',animal(0));
  const c = player('c');
  c.hand = [card()];
  const r = fixture([a,b,c],20);
  complete(r);
  assert.deepEqual(a.table,[sleeper]);
  assert.equal(sleeper.props.length,1);
  assert.equal(a.discard.length,4);
  assert.equal(a.discard.filter(p=>p.uid===pair.uid).length,1);
  assert.deepEqual(r.players.map(p=>p.hand.length),[2,6,2]);
  assert.equal(r.deck.length,11);
  assert.equal(r.game.firstPlayerId,'b');
  assert.equal(r.game.isLastTurn,false);
});

test('Последние карты раздаются по одной от первого игрока уходящего хода', () => {
  const players = ['a','b','c'].map(id=>player(id,animal(1)));
  const r = fixture(players,4);
  r.game.firstPlayerId = 'b';
  const [c1,c2,c3,c4] = [...r.deck].reverse();
  complete(r);
  assert.deepEqual(players.map(p=>p.hand),[[c3],[c1,c4],[c2]]);
  assert.equal(r.game.isLastTurn,true);
  assert.equal(r.game.firstPlayerId,'c');
  assert.equal(r.game.finished,false);
  assert.equal(r.game.turn,5);
  assert.equal(r.game.phase,PHASE.DEVELOPMENT);
});

test('Ровное исчерпание колоды и повтор таймера после синхронизации', () => {
  const r = fixture([player('a',animal(1)),player('b',animal(1))],4);
  tick(r,39,transitionAt(r)-1);
  assert.equal(r.deck.length,4);
  complete(r);
  assert.equal(r.game.isLastTurn,true);
  const copy = normalizeRoom(JSON.parse(JSON.stringify(r)));
  complete(copy);
  assert.deepEqual(copy,r);
});

test('Последний ход считает выживших, бонусы и парные свойства, без раздачи', () => {
  const x = animal(3,card('big_predator'),card('big_predator',1));
  const y = animal(3,card('parasite_fat'));
  const pair = card('cooperation_fat');
  x.props.push({...pair,pairWith:y.card.uid});
  y.props.push({...pair,pairWith:x.card.uid});
  const r = fixture([player('a',x,y),player('b',animal(0,card('big_fat')))],0,true);
  complete(r);
  const {scores,winners,finished,turn} = r.game;
  assert.ok(finished);
  assert.equal(turn,4);
  assert.deepEqual(winners,['a']);
  assert.deepEqual(scores.map(s => s.total),[12,0]);
  assert.equal(scores[1].discard,2);
  assert.equal(r.players[1].hand.length,0);
  assert.equal(transitionAt(r),null);
  const copy = normalizeRoom(JSON.parse(JSON.stringify(r)));
  tick(copy,copy.game.step,99999);
  assert.deepEqual(copy,r);
});

test('При равенстве сравнивается сброс, при полном равенстве победа общая', () => {
  for (const tie of [true,false]){
    const a = player('a',animal(1));
    const b = player('b',animal(1));
    if (!tie) b.table.push(animal(0));
    const r = fixture([a,b],0,true);
    complete(r);
    assert.deepEqual(r.game.winners,tie ? ['a','b'] : ['b']);
    assert.deepEqual(r.game.scores.map(s=>s.place),tie ? [1,1] : [1,2]);
  }
});
