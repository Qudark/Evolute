import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRoom, isFull, isFed, setFoodBase } from '../js/rules/evolution.js';
import { applyRoll, prepareRoll, feed, convertFat, clearFood } from '../js/rules/feeding.js';

const fat = { typeId: 'big_fat', face: 1 };
const big = { typeId: 'big_fat', face: 0 };
function fixture(props = [], fields = {}){
  const sp = { props, ...fields };
  const room = normalizeRoom({ players: [{ id:'a', table:[sp] }, { id:'b' }], foodCount:3 });
  return { room, sp };
}

test('Старые фишки красные, нормализация повторяема', () => {
  const {room, sp} = fixture([fat], { food:1, fat:3 });
  assert.equal(sp.blueFood, 0);
  assert.equal(sp.fat, 1);
  sp.blueFood = 5;
  normalizeRoom(room);
  assert.equal(sp.blueFood, 1);
  const snapshot = structuredClone(room);
  assert.deepEqual(normalizeRoom(room), snapshot);
});

test('Бросок и остаток базы сохраняются отдельно', () => {
  const {room, sp} = fixture();
  applyRoll(room, prepareRoll(room, () => 0.99));
  assert.deepEqual(room.game.dice, [6]);
  assert.equal(room.game.diceBonus, 2);
  assert.equal(room.game.diceSum, 6);
  feed(room, sp, 'red');
  assert.equal(room.foodCount, 7);
  assert.equal(room.game.foodBase, 7);
  assert.equal(room.game.diceTotal, 8);
});

test('Смешанное питание, заполнение двух запасов и предел', () => {
  const {room, sp} = fixture([big, fat, fat]);
  assert.equal(feed(room, sp, 'red'), 'red');
  assert.equal(isFed(room, sp), false);
  assert.equal(feed(room, sp, 'blue'), 'blue');
  assert.equal(isFed(room, sp), true);
  assert.equal(feed(room, sp, 'red'), 'yellow');
  assert.equal(feed(room, sp, 'blue'), 'yellow');
  assert.equal(isFull(room, sp), true);
  assert.equal(feed(room, sp, 'red'), null);
  assert.equal(feed(room, sp, 'blue'), null);
  assert.deepEqual([sp.food, sp.blueFood, sp.fat, room.foodCount], [2,1,2,1]);
});

test('При пустой базе доступна дополнительная еда', () => {
  const {room, sp} = fixture();
  setFoodBase(room, 0);
  assert.equal(feed(room, sp, 'red'), null);
  assert.equal(feed(room, sp, 'blue'), 'blue');
  assert.equal(room.foodCount, 0);
});

test('Обмен любого количества жира не берёт еду из базы и сохраняет поля хода', () => {
  const {room, sp} = fixture([big, fat, fat, fat], { food:2, blueFood:1, fat:3, usedProps:['p'], sleptTurn:3 });
  clearFood(sp);
  for (const n of [0, -1, 4, 1.5]) assert.equal(convertFat(room, sp, n), false);
  assert.equal(convertFat(room, sp, 1), true);
  assert.deepEqual([sp.food, sp.blueFood, sp.fat], [1,1,2]);
  assert.equal(convertFat(room, sp, 2), true);
  assert.deepEqual([sp.food, sp.blueFood, sp.fat, room.foodCount], [3,3,0,3]);
  assert.deepEqual(sp.usedProps, ['p']);
  assert.equal(sp.sleptTurn, 3);
});

test('Спячка исключает получение еды даже при незаполненном запасе', () => {
  const {room, sp} = fixture([fat], { sleptTurn:1 });
  assert.equal(feed(room, sp, 'red'), null);
  assert.equal(feed(room, sp, 'blue'), null);
  assert.deepEqual([room.foodCount, sp.food, sp.fat], [3,0,0]);
});
