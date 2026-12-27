import {
  ensureGame, isFed, isFull, isHibernating, normalizeSpecies,
  rollFoodBase, setFoodBase,
} from './evolution.js';

// Бросок вычисляется до транзакции, чтобы повтор Firebase не менял кубики.
export function prepareRoll(room, rng = Math.random){
  return rollFoodBase(room.players.length, { mode: room.game.mode, rng });
}

export function applyRoll(room, roll){
  if (!roll) return;
  setFoodBase(room, roll.total);
  Object.assign(room.game, {
    dice: roll.dice, diceSum: roll.diceSum,
    diceBonus: roll.bonus, diceTotal: roll.total,
  });
}

// Одна полученная фишка. Синие приходят извне и базу не расходуют.
// Возвращаем цвет реально положенной фишки или null, если места нет.
export function feed(room, species, color){
  if (!species || (color !== 'red' && color !== 'blue')) return null;
  ensureGame(room);
  normalizeSpecies(species);
  if (isFull(room, species)) return null;
  if (color === 'red'){
    if (!room.game.foodBase) return null;
    setFoodBase(room, room.game.foodBase - 1);
  }
  if (isFed(room, species)){
    species.fat++;
    return 'yellow';
  }
  species.food++;
  if (color === 'blue') species.blueFood++;
  return color;
}

// Обмен не считается получением еды и не вызывает эффекты свойств.
export function convertFat(room, species, count){
  if (!species || !Number.isInteger(count) || count < 1) return false;
  normalizeSpecies(species);
  if (count > species.fat || isHibernating(room, species)) return false;
  species.fat -= count;
  species.food += count;
  species.blueFood += count;
  return true;
}

export function clearFood(species){
  species.food = 0;
  species.blueFood = 0;
}
