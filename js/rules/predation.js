import {
  getPropertyKey, hasProperty, isFed, playerById, turnOrderIds, normalizeSpecies,
} from './evolution.js';
import { canReceive, feed } from './feeding.js';

const property = (sp, key) => sp.props.find(card => getPropertyKey(card) === key);
const species = (player, uid) => player?.table.find(sp => sp.card.uid === uid);

export function discardAnimal(player, uid){
  const target = species(player, uid);
  if (!target) return;
  player.table.splice(player.table.indexOf(target), 1);
  player.discard.push(target.card, ...target.props);
  for (const sp of player.table) sp.props = sp.props.filter(c => c.pairWith !== uid);
}

function discardProperty(player, sp, uid){
  const card = sp.props.find(c => c.uid === uid);
  player.discard.push(card);
  for (const animal of player.table){
    animal.props = animal.props.filter(c => c.uid !== uid);
    animal.usedProps = animal.usedProps.filter(id => id !== uid);
  }
  normalizeSpecies(sp);
}

export function hunterReason(room, player, sp){
  if (!sp || !hasProperty(sp, 'predator')) return 'Нет свойства «Хищник»';
  if (sp.props.some(c => getPropertyKey(c) === 'predator' && sp.usedProps.includes(c.uid))){
    return 'Уже атаковал в этом ходу';
  }
  if (!canReceive(room, player, sp)) return 'Не может получить еду';
  return '';
}

// Проверка жертвы отделена от готовности хищника: при Мимикрии
// атака уже начата и свойство «Хищник» отмечено использованным.
export function protection(room, hunter, owner, target){
  if (!hunter || !target || hunter === target) return 'Нельзя атаковать себя';
  if (hasProperty(hunter,'aquatic') !== hasProperty(target,'aquatic')) return 'Разная среда обитания';
  if (hasProperty(target,'big') && !hasProperty(hunter,'big')) return 'Нужен «Большой»';
  if (hasProperty(target,'camouflage') && !hasProperty(hunter,'sharpvision')) return 'Нужно «Острое зрение»';
  if (hasProperty(target,'burrow') && isFed(room,target)) return 'Норное и сытое';
  if (target.props.some(c => getPropertyKey(c) === 'symbiosis' && c.symbiont === false &&
      species(owner,c.pairWith))) return 'Защищено симбионтом';
  return '';
}

export function hasTarget(room, hunter){
  return room.players.some(p => p.table.some(sp => !protection(room,hunter,p,sp)));
}

export function canHunt(room, player){
  return player.table.some(sp => !hunterReason(room,player,sp) && hasTarget(room,sp));
}

export function combatants(room){
  const h = room.game.hunt;
  if (!h) return null;
  const attacker = playerById(room,h.attackerId);
  const owner = playerById(room,h.ownerId);
  const hunter = species(attacker,h.hunterUid);
  const target = species(owner,h.targetUid);
  if (!hunter || !target) return null;
  return {attacker, owner, hunter, target};
}

export function defenses(room){
  const pair = combatants(room);
  if (!pair) return [];
  const {owner, hunter, target} = pair;
  const choices = [];
  if (hasProperty(target,'fast') && !room.game.hunt.die) choices.push({kind:'fast'});
  const mimic = property(target,'mimicry');
  if (mimic && !target.usedProps.includes(mimic.uid)){
    for (const sp of owner.table){
      if (sp !== target && !protection(room,hunter,owner,sp)){
        choices.push({kind:'redirect', uid:sp.card.uid});
      }
    }
  }
  if (hasProperty(target,'taildrop')){
    for (const card of target.props) choices.push({kind:'tail', uid:card.uid});
  }
  return choices;
}

function scavenger(room, first){
  for (const id of turnOrderIds(room,first)){
    const p = playerById(room,id);
    const sp = p.table.find(s => hasProperty(s,'scavenger') && !hasProperty(s,'predator') && canReceive(room,p,s));
    if (sp && feed(room,sp,'blue')) return p.name;
  }
  return null;
}

function finish(room, result, now){
  const h = room.game.hunt;
  const {attacker, hunter, owner, target} = combatants(room);
  const number = owner.table.indexOf(target) + 1;
  const details = [attacker.name + ' → ' + owner.name + ', вид ' + number];
  if (h.die) details.push('Кубик ' + h.die);
  if (result === 'escape'){
    details.push('Добыча убежала');
  } else {
    const eaten = result === 'eaten';
    if (eaten){
      if (hasProperty(target,'poisonous')) hunter.poisoned = true;
      discardAnimal(owner, target.card.uid);
    }
    const received = [];
    for (let i = 0; i < (eaten ? 2 : 1); i++){
      const color = feed(room,hunter,'blue');
      if (color) received.push(color);
    }
    details.push(eaten ? 'Вид съеден' : 'Хвост отброшен');
    details.push('Хищник +' + received.length);
    if (hunter.poisoned) details.push('Хищник отравлен');
    const name = eaten && scavenger(room,attacker.id);
    if (name) details.push('Падальщик +1 (' + name + ')');
  }
  room.game.lastHunt = {...h, result, text:details.join(' · '), at:now};
  room.game.hunt = null;
}

function resolve(room, now, die){
  const options = defenses(room);
  if (!options.length) return finish(room,'eaten',now);
  if (options.length === 1 && options[0].kind === 'fast'){
    room.game.hunt.die = die;
    finish(room, die >= 4 ? 'escape' : 'eaten', now);
  }
  // Иначе выбор остаётся за владельцем жертвы. Ход не передаётся.
}

export function beginHunt(room, player, action, now, die){
  const {hunterUid, ownerId, targetUid} = action;
  const hunter = species(player,hunterUid);
  const owner = playerById(room,ownerId);
  const target = species(owner,targetUid);
  if (hunterReason(room,player,hunter) || protection(room,hunter,owner,target)) return false;
  hunter.usedProps.push(property(hunter,'predator').uid);
  room.game.hunt = {attackerId:player.id, hunterUid, ownerId, targetUid, die:0};
  resolve(room,now,die);
  return true;
}

export function defend(room, action, now, die){
  const {kind, uid} = action;
  if (!defenses(room).some(option => option.kind === kind && option.uid === uid)) return false;
  const h = room.game.hunt;
  const {owner,target} = combatants(room);
  if (kind === 'tail'){
    discardProperty(owner,target,uid);
    finish(room,'tail',now);
  } else if (kind === 'redirect'){
    target.usedProps.push(property(target,'mimicry').uid);
    h.targetUid = uid;
    h.die = 0;
    resolve(room,now,die);
  } else {
    h.die = die;
    if (die >= 4) finish(room,'escape',now);
    else resolve(room,now,die);
  }
  return true;
}
