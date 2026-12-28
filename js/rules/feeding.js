import {
  ensureGame, isFed, isFull, isHibernating, normalizeSpecies,
  getPropertyKey, rollFoodBase, setFoodBase, PHASE, playerById,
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
export function feed(room, species, color, fromBase = color === 'red'){
  if (!species || (color !== 'red' && color !== 'blue')) return null;
  ensureGame(room);
  normalizeSpecies(species);
  const owner = room.players.find(p => p.table.includes(species));
  if (!canReceive(room, owner, species)) return null;
  if (fromBase){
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
  if (owner && room.game.autoTurns && room.game.phase === PHASE.FEEDING){
    for (const card of species.props){
      const kind = getPropertyKey(card);
      if (!card.pairWith || !(kind === 'cooperation' || (kind === 'interaction' && fromBase))) continue;
      const {uid, pairWith:targetUid} = card;
      if (pairUsed(room.game,kind,uid) || room.game.pendingPairs.some(p => p.uid === uid && p.targetUid === targetUid)) continue;
      room.game.pendingPairs.push({playerId:owner.id, sourceUid:species.card.uid, targetUid, kind, uid});
    }
  }
  return storeFat ? 'yellow' : color;
}

export function pairUsed(game,kind,uid){
  return (kind === 'interaction' ? game.interactionUsed : game.cooperationUsed).includes(uid);
}

// Пересчитываем после каждой передачи. Например, еда симбионта
// может открыть ранее недоступную ветку цепочки.
export function pairChoices(room){
  const choices = room.game.pendingPairs.filter(p => {
    const owner = playerById(room,p.playerId);
    const source = owner?.table.find(s => s.card.uid === p.sourceUid);
    const target = owner?.table.find(s => s.card.uid === p.targetUid);
    return target && source?.props.some(c => c.uid === p.uid && c.pairWith === p.targetUid)
      && !pairUsed(room.game,p.kind,p.uid) && (p.kind !== 'interaction' || room.game.foodBase > 0)
      && canReceive(room,owner,target);
  });
  return choices.filter(p => p.playerId === choices[0].playerId);
}

export function applyPair(room,choice){
  const {playerId,uid,targetUid,kind} = choice;
  const target = playerById(room,playerId).table.find(s => s.card.uid === targetUid);
  const g = room.game;
  g.pendingPairs = g.pendingPairs.filter(p => p.uid !== uid);
  const red = kind === 'interaction';
  (red ? g.interactionUsed : g.cooperationUsed).push(uid);
  feed(room,target,red ? 'red' : 'blue');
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
