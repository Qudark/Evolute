import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRoom, setFoodBase } from '../js/rules/evolution.js';
import { defenses, protection, canHunt, hunterReason } from '../js/rules/predation.js';
import { playHunt, takeFood, transitionAt, tick } from '../js/rules/turns.js';

let id = 0;
const card = (typeId,face = 0) => ({ typeId, face, uid:'p' + (++id) });
const predator = () => card('big_predator',1);
const fat = () => card('big_fat',1);
const animal = (uid,...props) => ({card:{uid},props});
function fixture(...props){
  const hunter = animal('h',predator());
  const prey = animal('v',...props);
  const room = normalizeRoom({
    players:[{id:'a',name:'A',table:[hunter,animal('other')]},
      {id:'b',name:'B',table:[prey,animal('second')]}],
    game:{autoTurns:true,phase:2,step:4,feedingFirstId:'a',activePlayerId:'a',foodBase:3},
  });
  const [a,b] = room.players;
  return {room, hunter, prey, a,b};
}
const attack = {kind:'attack',hunterUid:'h',ownerId:'b',targetUid:'v'};
const play = (r, action = attack, player = 'a', die = 2) => playHunt(r,player,r.game.step,action,5000,die);

test('Две синие вместо красной, сброс жертвы и обеих половин пары', () => {
  const pair = {...card('interaction'),pairWith:'second'};
  const {room,hunter,b} = fixture(pair,card('piracy'));
  b.table[1].props.push({...pair,pairWith:'v'});
  assert.equal(play(room),true);
  assert.deepEqual([hunter.food,hunter.blueFood,room.foodCount],[2,2,3]);
  assert.deepEqual([b.discard.length,b.table.length,b.table[0].props.length],[3,1,0]);
  assert.equal(room.game.activePlayerId,'b');
  assert.equal(playHunt(room,'a',4,attack,5000,5),false);
});

test('Очередь, фаза и повторное использование свойства', () => {
  const {room,hunter,a} = fixture(card('fast'));
  assert.equal(play(room,attack,'b'),false);
  room.game.phase = 0;
  assert.equal(play(room),false);
  room.game.phase = 2;
  assert.ok(play(room,attack,'a',4));
  assert.equal(hunter.food,0);
  assert.ok(hunterReason(room,a,hunter));
  assert.equal(takeFood(room,'b','second',room.game.step,5100),true);
  assert.equal(play(room),false);
  assert.equal(room.game.round,2);
});

test('Своя цель, другой хищник и запрет на самоатаку', () => {
  const {room,a} = fixture();
  a.table[1].props.push(predator());
  assert.equal(play(room,{...attack,ownerId:'a',targetUid:'h'}),false);
  assert.equal(play(room,{...attack,ownerId:'a',targetUid:'other'}),true);
  assert.equal(a.discard.length,2);
});

test('Камуфляж, зрение, размер, обе среды, сытое норное, симбиоз', () => {
  const {room,hunter,prey,b} = fixture(card('camouflage'));
  const blocked = () => !!protection(room,hunter,b,prey);
  assert.ok(blocked());
  hunter.props.push(card('sharpvision'));
  assert.ok(!blocked());
  prey.props.push(card('big_fat'));
  assert.ok(blocked());
  hunter.props.push(card('big_fat'),card('aquatic'));
  assert.ok(blocked());
  prey.props.push(card('aquatic'));
  assert.ok(!blocked());
  hunter.props.pop();
  assert.ok(blocked());
  prey.props = [card('burrow'),fat()];
  prey.fat = 1;
  assert.ok(!blocked());
  prey.food = 1;
  assert.ok(blocked());
  prey.props = [{...card('symbiosis'),symbiont:false,pairWith:'second'}];
  assert.ok(blocked());
  b.table.pop();
  assert.ok(!blocked());
});

test('Сытый без резерва не атакует, излишек еды попадает в жир', () => {
  const {room,hunter} = fixture();
  hunter.food = 2;
  assert.equal(play(room),false);
  hunter.props.push(fat());
  assert.ok(play(room));
  assert.deepEqual([hunter.food,hunter.fat,hunter.blueFood],[2,1,0]);
});

test('Мимикрия переживает синхронизацию, выбор только у владельца', () => {
  const {room} = fixture(card('mimicry'));
  assert.ok(play(room));
  const r = normalizeRoom(JSON.parse(JSON.stringify(room)));
  const redirect = {kind:'redirect',uid:'second'};
  assert.deepEqual(defenses(r),[redirect]);
  assert.equal(transitionAt(r),null);
  assert.equal(takeFood(r,'a','h',r.game.step,5200),false);
  assert.equal(play(r,redirect,'a'),false);
  assert.ok(play(r,redirect,'b'));
  assert.equal(r.players[1].table[0].usedProps.length,1);
  assert.equal(r.players[1].discard[0].uid,'second');
});

test('Быстрое не спасло, хвост сбрасывает парную карту, яд не действует', () => {
  const pair = {...card('interaction'),pairWith:'second'};
  const {room,hunter,b} = fixture(card('fast'),card('taildrop'),card('poisonous'),pair);
  b.table[1].props.push({...pair,pairWith:'v'});
  play(room);
  assert.ok(play(room,{kind:'fast'},'b',3));
  assert.equal(room.game.hunt.die,3);
  assert.ok(play(room,{kind:'tail',uid:pair.uid},'b'));
  assert.equal(hunter.blueFood,1);
  assert.ok(!hunter.poisoned);
  assert.equal(b.table.length,2);
  assert.equal(b.table[1].props.length,0);
  assert.equal(b.discard.length,1);
});

test('Отравленный хищник погибает при смене хода, падальщик только один', () => {
  const {room,hunter,a,b} = fixture(card('poisonous'));
  a.table[1].props.push(card('scavenger'));
  b.table[1].props.push(card('scavenger'));
  play(room);
  assert.ok(hunter.poisoned);
  assert.equal(a.table[1].blueFood,1);
  assert.equal(b.table[0].blueFood,0);
  takeFood(room,'b','second',room.game.step,6000);
  tick(room,room.game.step,transitionAt(room));
  assert.equal(room.game.turn,2);
  assert.equal(a.table.length,1);
  assert.equal(a.discard.length,2);
});

test('После последней фишки можно охотиться или спасовать', () => {
  for (const action of [attack,{kind:'pass'}]){
    const {room,a} = fixture();
    room.game.activePlayerId = 'b';
    setFoodBase(room,1);
    takeFood(room,'b','second',room.game.step,5100);
    assert.equal(room.game.phase,2);
    assert.equal(room.game.activePlayerId,'a');
    assert.ok(canHunt(room,a));
    assert.equal(transitionAt(room),null);
    assert.ok(play(room,action));
    tick(room,room.game.step,transitionAt(room));
    assert.equal(room.game.turn,2);
  }
});

test('Удалённая цель не меняется на нового соседа, очередь продолжится', () => {
  const {room,b,hunter} = fixture(card('taildrop'));
  play(room);
  b.table.shift();
  tick(room,room.game.step,5500);
  assert.equal(room.game.hunt,null);
  assert.equal(room.game.activePlayerId,'b');
  assert.equal(hunter.food,0);
  assert.equal(b.table[0].card.uid,'second');
});

test('Сотрудничество срабатывает один раз при двух синих', () => {
  const {room,a,hunter} = fixture();
  const pair = {...card('cooperation_fat'),pairWith:'other'};
  hunter.props.push(pair);
  a.table[1].props.push({...pair,pairWith:'h'},card('big_fat'));
  play(room);
  assert.equal(a.table[1].blueFood,1);
  assert.equal(hunter.blueFood,2);
});
