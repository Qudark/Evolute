import {
  ensureGame, isFed, isFull, isHibernating, normalizeSpecies,
  getPropertyKey, rollFoodBase, setFoodBase,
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

export function canReceive(room, player, sp){
  if (isFull(room,sp)) return false;
  return !sp.props.some(c => {
    if (getPropertyKey(c) !== 'symbiosis' || c.symbiont !== false) return false;
    const partner = player?.table.find(s => s.card.uid === c.pairWith);
    return partner && !isFed(room,partner);
  });
}

// Одна полученная фишка. Синие приходят извне и базу не расходуют.
// Возвращаем цвет реально положенной фишки или null, если места нет.
export function feed(room, species, color){
  if (!species || (color !== 'red' && color !== 'blue')) return null;
  ensureGame(room);
  normalizeSpecies(species);
  const owner = room.players.find(p => p.table.includes(species));
  if (!canReceive(room, owner, species)) return null;
  if (color === 'red'){
    if (!room.game.foodBase) return null;
    setFoodBase(room, room.game.foodBase - 1);
  }
  const storeFat = isFed(room, species);
  if (storeFat){
    species.fat++;
  } else {
    species.food++;
    if (color === 'blue') species.blueFood++;
  }
  if (owner && room.game.autoTurns){
    for (const card of species.props){
      if (getPropertyKey(card) !== 'cooperation' || room.game.cooperationUsed.includes(card.uid)) continue;
      const partner = owner.table.find(s => s.card.uid === card.pairWith);
      if (!partner || !canReceive(room,owner,partner)) continue;
      // Обе копии карты имеют один uid. Отмечаем до рекурсивной передачи.
      room.game.cooperationUsed.push(card.uid);
      feed(room,partner,'blue');
    }
  }
  return storeFat ? 'yellow' : color;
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
