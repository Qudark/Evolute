import {
  PHASE, isFed, nextPlayerId, playerById, turnOrderIds, setFoodBase, setPhase,
} from './evolution.js';
import { applyRoll, applyPair, canReceive, convertFat, feed, pairChoices, prepareRoll } from './feeding.js';
import { applyPower, mealPowers } from './powers.js';
import { beginHunt, canHunt, defend, defenses } from './predation.js';
import { resolveExtinction } from './extinction.js';

export const ROLL_MS = 4200;
export const EMPTY_MS = 2000;
export const EXTINCTION_MS = 3200;

function pick(ids, rng){
  return ids[Math.floor(rng() * ids.length)];
}

function enterPhase(room, phase, now){
  setPhase(room, phase);
  room.game.phaseStartedAt = now;
  room.game.round = 1;
  room.game.step++;
}

export function startTurns(room, now, rng = Math.random){
  const first = pick(room.players.map(p => p.id), rng);
  Object.assign(room.game, {
    autoTurns:true, firstPlayerId:first, activePlayerId:first, passed:[], step:0,
  });
  enterPhase(room, PHASE.DEVELOPMENT, now);
}

export function ready(room, playerId, step, now, rng = Math.random){
  const g = room.game;
  if (!g.autoTurns || g.phase !== PHASE.DEVELOPMENT || g.step !== step ||
      g.activePlayerId !== playerId || g.passed.includes(playerId)) return;
  g.passed.push(playerId);
  const next = turnOrderIds(room, playerId).find(id => !g.passed.includes(id));
  if (next){
    g.activePlayerId = next;
    g.step++;
    return;
  }
  // Один результат для всего стола. Во время анимации база ещё пуста.
  const roll = prepareRoll(room, rng);
  if (!roll) return;
  applyRoll(room, roll);
  setFoodBase(room, 0);
  enterPhase(room, PHASE.FOOD_BASE, now);
}

export function canEat(room, player){
  return player.table.some(sp => canReceive(room, player, sp));
}

export function hasMealAction(room, player){
  if (room.game.foodBase) return canEat(room,player);
  return !room.game.passed.includes(player.id) &&
    (canHunt(room,player) || mealPowers(room,player).some(p => !p.reason) ||
      player.table.some(sp => sp.fat && !isFed(room,sp)));
}

function eligible(room){
  return room.players.filter(p => canEat(room, p)).map(p => p.id);
}

function nextTurn(room, now){
  resolveExtinction(room);
  if (room.game.finished) return;
  const first = nextPlayerId(room, room.game.firstPlayerId);
  enterPhase(room, PHASE.DEVELOPMENT, now);
  Object.assign(room.game, {
    turn:room.game.turn + 1, firstPlayerId:first, activePlayerId:first,
    feedingFirstId:null, passed:[], hunt:null, cooperationUsed:[], interactionUsed:[],
    stomped:[], pendingPairs:[], resumeMeal:false,
  });
}

function advanceFeeding(room, now){
  const g = room.game;
  const order = turnOrderIds(room, g.feedingFirstId);
  const current = order.indexOf(g.activePlayerId);
  for (let i = 1; i <= order.length; i++){
    const index = (current + i) % order.length;
    const player = playerById(room, order[index]);
    if (!hasMealAction(room, player)) continue;
    if (index <= current){
      g.round++;
      g.cooperationUsed = [];
      g.interactionUsed = [];
      g.stomped = [];
    }
    g.activePlayerId = player.id;
    g.step++;
    return;
  }
  // База исчерпана или все сыты и запасы заполнены.
  setFoodBase(room, 0);
  enterPhase(room, PHASE.EXTINCTION, now);
}

// Общий срок перехода позволяет любому клиенту продолжить партию после
// перезагрузки или ухода создателя комнаты.
export function transitionAt(room){
  const g = room.game;
  if (!g.autoTurns || g.finished) return null;
  if (g.phase === PHASE.EXTINCTION) return g.phaseStartedAt + EXTINCTION_MS;
  if (g.phase === PHASE.FOOD_BASE) return g.phaseStartedAt + ROLL_MS;
  if (g.hunt) return defenses(room).length ? null : 0;
  if (g.pendingPairs.length) return pairChoices(room).length > 1 ? null : 0;
  if (g.phase === PHASE.FEEDING && !hasMealAction(room, playerById(room, g.activePlayerId))){
    return g.phaseStartedAt + EMPTY_MS;
  }
  return null;
}

export function tick(room, step, now, rng = Math.random){
  const deadline = transitionAt(room);
  if (room.game.step !== step || deadline === null || now < deadline) return;
  if (room.game.phase === PHASE.EXTINCTION){
    nextTurn(room,now);
  } else if (room.game.phase === PHASE.FOOD_BASE){
    const ids = eligible(room);
    const first = ids.length ? pick(ids, rng) : room.game.firstPlayerId;
    setFoodBase(room, room.game.diceTotal);
    enterPhase(room, PHASE.FEEDING, now);
    Object.assign(room.game, { feedingFirstId:first, activePlayerId:first, passed:[] });
  } else if (room.game.pendingPairs.length){
    settleMeal(room,now,room.game.resumeMeal);
  } else {
    // Если в песочнице убрали участника боя, не оставляем вечное ожидание.
    room.game.hunt = null;
    advanceFeeding(room, now);
  }
}

// До завершения цепочки очередь остаётся на исходном действии.
// Единственный возможный эффект выполняется без лишнего нажатия.
function settleMeal(room,now,resume = false){
  while (room.game.pendingPairs.length){
    const options = pairChoices(room);
    if (!options.length) break;
    if (options.length > 1){
      room.game.resumeMeal = resume;
      room.game.step++;
      return;
    }
    applyPair(room,options[0]);
  }
  const g = room.game;
  g.pendingPairs = [];
  g.resumeMeal = false;
  if (resume && hasMealAction(room,playerById(room,g.activePlayerId))) g.step++;
  else advanceFeeding(room,now);
}

export function usePower(room,playerId,step,action,now){
  const g = room.game;
  if (!g.autoTurns || g.phase !== PHASE.FEEDING || g.step !== step || g.hunt) return false;
  if (g.pendingPairs.length){
    const choice = pairChoices(room).find(p => p.playerId === playerId && p.uid === action.uid &&
      p.targetUid === action.targetUid);
    if (action.kind !== 'pair' || !choice) return false;
    applyPair(room,choice);
    settleMeal(room,now,g.resumeMeal);
  } else {
    if (g.activePlayerId !== playerId || !applyPower(room,playerById(room,playerId),action)) return false;
    settleMeal(room,now,true);
  }
  return true;
}

export function extraFood(room,sp,now){
  const g = room.game;
  if (g.hunt || g.pendingPairs.length || !feed(room,sp,'blue')) return;
  if (g.autoTurns && g.phase === PHASE.FEEDING) settleMeal(room,now,true);
}

// step меняется даже если одним и тем же игроком делается следующий ход.
export function takeFood(room, playerId, uid, step, now, fatCount = null){
  const g = room.game;
  if (!g.autoTurns || g.phase !== PHASE.FEEDING || g.step !== step ||
      g.activePlayerId !== playerId || (!g.foodBase && fatCount === null) || g.hunt || g.pendingPairs.length) return false;
  const sp = playerById(room, playerId)?.table.find(item => item.card.uid === uid);
  if (!sp) return false;
  const success = fatCount === null ? feed(room, sp, 'red') : convertFat(room, sp, fatCount);
  if (!success) return false;
  settleMeal(room, now);
  return true;
}

export function adjustBase(room, delta, step, now){
  const g = room.game;
  if (g.autoTurns && (g.phase !== PHASE.FEEDING || g.step !== step || g.hunt || g.pendingPairs.length)) return;
  setFoodBase(room, g.foodBase + delta);
  if (g.autoTurns && g.foodBase && !room.game.foodBase) advanceFeeding(room, now);
}

// Заявка на атаку, ответ владельца и пас применяются к одному шагу
// общей очереди. Бросок задаётся до начала транзакции Firebase.
export function playHunt(room, playerId, step, action, now, die){
  const g = room.game;
  if (!g.autoTurns || g.phase !== PHASE.FEEDING || g.step !== step || g.pendingPairs.length) return false;
  const player = playerById(room,playerId);
  if (!player) return false;
  if (action.kind !== 'pass' && (!Number.isInteger(die) || die < 1 || die > 6)) return false;
  if (g.hunt){
    if (g.hunt.ownerId !== playerId || !defend(room, action, now, die)) return false;
  } else {
    if (g.activePlayerId !== playerId || g.passed.includes(playerId)) return false;
    if (action.kind === 'pass' && !g.foodBase){
      g.passed.push(playerId);
    } else if (action.kind !== 'attack' || !beginHunt(room,player,action,now,die)){
      return false;
    }
  }
  if (room.game.hunt) room.game.step++;
  else settleMeal(room,now);
  return true;
}
