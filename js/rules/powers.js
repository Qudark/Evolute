import { getPropertyKey, isFed, isHibernating, setFoodBase } from './evolution.js';
import { canReceive, feed } from './feeding.js';

export function pirateTargets(room,pirate){
  const targets = [];
  for (const owner of room.players){
    for (const sp of owner.table){
      if (sp === pirate || isFed(room,sp) || !sp.food) continue;
      if (sp.food > sp.blueFood) targets.push({owner,sp,color:'red'});
      if (sp.blueFood) targets.push({owner,sp,color:'blue'});
    }
  }
  return targets;
}

export function powerUsed(room,sp,card){
  const g = room.game;
  switch (getPropertyKey(card)){
    case 'stomper': return g.stomped.includes(card.uid);
    case 'interaction': return g.interactionUsed.includes(card.uid);
    case 'cooperation': return g.cooperationUsed.includes(card.uid);
    case 'hibernation': return isHibernating(room,sp);
    default: return sp.usedProps.includes(card.uid);
  }
}

export function mealPowers(room,player){
  const g = room.game;
  const result = [];
  for (const sp of player.table){
    for (const card of sp.props){
      const kind = getPropertyKey(card);
      if (!['stomper','piracy','hibernation'].includes(kind)) continue;
      let reason = '';
      if (powerUsed(room,sp,card)) reason = kind === 'stomper' ? 'Использовано в раунде' : 'Использовано в ходу';
      else if (kind === 'stomper'){
        if (!g.foodBase) reason = 'База пуста';
      } else if (kind === 'hibernation'){
        if (g.isLastTurn) reason = 'Последний ход';
        else if (sp.sleptTurn && sp.sleptTurn === g.turn - 1) reason = 'Спало в прошлом ходу';
        else if (isFed(room,sp)) reason = 'Уже сыто';
      } else if (!canReceive(room,player,sp)) reason = 'Не может получить еду';
      else if (!pirateTargets(room,sp).length) reason = 'Нет голодных видов с едой';
      result.push({sp,card,kind,reason});
    }
  }
  return result;
}

// Дополнительное действие до взятия красной фишки или охоты.
export function applyPower(room,player,action){
  const powers = mealPowers(room,player).filter(p => !p.reason);
  const g = room.game;
  if (action.kind === 'stompAll'){
    const cards = powers.filter(p => p.kind === 'stomper').slice(0,g.foodBase);
    if (!cards.length) return false;
    g.stomped.push(...cards.map(p => p.card.uid));
    setFoodBase(room,g.foodBase - cards.length);
    return true;
  }
  const power = powers.find(p => p.card.uid === action.uid && p.kind === action.kind);
  if (!power) return false;
  const {sp,card,kind} = power;
  if (kind === 'stomper'){
    g.stomped.push(card.uid);
    setFoodBase(room,g.foodBase - 1);
    return true;
  }
  if (kind === 'hibernation'){
    sp.sleptTurn = g.turn;
  } else {
    const victim = pirateTargets(room,sp).find(t => t.owner.id === action.ownerId &&
      t.sp.card.uid === action.targetUid && t.color === action.color);
    if (!victim) return false;
    victim.sp.food--;
    if (action.color === 'blue') victim.sp.blueFood--;
    // Кража красной фишки не является взятием из базы.
    feed(room,sp,action.color,false);
  }
  sp.usedProps.push(card.uid);
  return true;
}
