import { closePanel, openPanel, isOpen } from './actions.js';
import { focusOpponent } from './opponents-view.js';
import { mutate, getRoom, myPlayer } from './state.js';
import { now } from '../storage/index.js';
import { getFace } from '../data/deck.js';
import { PHASE, hasProperty } from '../rules/evolution.js';
import { combatants, defenses, hunterReason, protection, hasTarget } from '../rules/predation.js';
import { playHunt } from '../rules/turns.js';
import { foodBadge } from './feeding-view.js';

const el = id => document.getElementById(id);
let noticeKey = '';

function submit(playerId, step, action){
  const die = 1 + Math.floor(Math.random() * 6);
  return mutate(room => playHunt(room,playerId,step,action,now(),die));
}

function option(title, description, callback, sp){
  const button = document.createElement('button');
  const label = document.createElement('span');
  label.textContent = title;
  if (description){
    const info = document.createElement('small');
    info.textContent = description;
    label.append(info);
  }
  button.append(label);
  if (sp) button.append(foodBadge(sp,'preview'));
  button.onclick = callback;
  el('huntOptions').append(button);
}

function describe(sp){
  return sp.props.map(c => getFace(c).name).join(' · ') || 'Без свойств';
}

let hunterUid = null;
const targets = new Map();
const reasons = new Map();

function hunters(room,me){
  return me.table.filter(sp => !hunterReason(room,me,sp) && hasTarget(room,sp));
}

function clearMarks(){
  targets.clear();
  reasons.clear();
  el('playerTable').classList.remove('selecting-hunt');
  for (const card of document.querySelectorAll('.species[data-hunt]')){
    card.removeAttribute('data-hunt');
    card.removeAttribute('data-warning');
    card.removeAttribute('aria-label');
    card.removeAttribute('tabindex');
    card.removeAttribute('role');
  }
}

function select(hunter){
  hunterUid = hunter?.card.uid;
  openPanel('huntSelection',clearMarks);
  refreshHunt(getRoom(),myPlayer(),true);
}

export function refreshHunt(room,me,focus = false){
  clearMarks();
  const {hunt,step} = room.game;
  const selecting = isOpen('huntSelection');
  if (!selecting && !hunt) return;
  const available = selecting ? hunters(room,me) : [];
  if (selecting && !available.length) return closePanel('huntSelection');
  const hunter = available.find(sp => sp.card.uid === hunterUid);
  el('playerTable').classList.add('selecting-hunt');
  if (selecting){
    el('backHunt').hidden = !hunter || available.length < 2;
    el('huntHint').textContent = hunter
      ? 'Хищник ' + (me.table.indexOf(hunter)+1) + ' · выберите добычу'
      : 'Выберите подсвеченного хищника';
  }
  let firstOpponent;
  for (const card of document.querySelectorAll('.game-table .species')){
    const {zonePlayer,speciesUid:uid} = card.dataset;
    const owner = room.players.find(p => p.id === zonePlayer);
    const sp = owner?.table.find(s => s.card.uid === uid);
    if (!sp) continue;
    if (uid === hunt?.hunterUid || sp === hunter){
      card.dataset.hunt = 'active';
    } else if (hunt){
      if (uid === hunt.targetUid) card.dataset.hunt = 'defending';
    } else if (!hunter && available.includes(sp)){
      card.dataset.hunt = 'hunter';
      targets.set(card, () => select(sp));
    } else if (!hunter && owner === me && hasProperty(sp,'predator')){
      reasons.set(card,hunterReason(room,me,sp) || 'Нет доступной добычи');
    } else if (hunter){
      const reason = protection(room,hunter,owner,sp);
      if (reason){
        reasons.set(card,reason);
        continue;
      }
      card.dataset.hunt = 'prey';
      if (owner !== me) firstOpponent ??= owner.id;
      const warning = [owner === me && 'Свой',hasProperty(sp,'poisonous') && '☠ Яд'].filter(Boolean).join(' · ');
      if (warning) card.dataset.warning = warning;
      targets.set(card, () => {
        closePanel('huntSelection');
        submit(me.id,step,{kind:'attack',hunterUid:hunter.card.uid,ownerId:owner.id,targetUid:uid});
      });
    }
    if (targets.has(card)){
      card.tabIndex = 0;
      card.setAttribute('role','button');
      card.setAttribute('aria-label',[hunter ? 'Атаковать' : 'Выбрать',owner.name,
        'вид ' + (owner.table.indexOf(sp)+1),describe(sp),card.dataset.warning].filter(Boolean).join(' · '));
    }
  }
  if (focus && firstOpponent) focusOpponent(firstOpponent);
}

export function setupHunt(){
  el('backHunt').onclick = () => select(null);
  function pick(event){
    if (!isOpen('huntSelection') && !getRoom()?.game?.hunt) return;
    const card = event.target.closest('.species');
    if (!card) return;
    event.preventDefault();
    event.stopPropagation();
    if (reasons.has(card)) el('huntHint').textContent = reasons.get(card);
    else targets.get(card)?.();
  }
  const table = document.querySelector('.game-table');
  table.addEventListener('click',pick,true);
  table.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') pick(event);
  },true);
}

function defend(room, me){
  const fight = combatants(room);
  if (!fight) return;
  const {attacker,hunter,target} = fight;
  const {hunt,step} = room.game;
  const title = 'Защитите вид ' + (me.table.indexOf(target) + 1);
  const attackerName = attacker.name + ' · вид ' + (attacker.table.indexOf(hunter) + 1);
  const result = hunt.die ? 'Выпало ' + hunt.die + '. Убежать не удалось. ' : '';
  el('huntTitle').textContent = title + ' · ' + result + 'Атакует ' + attackerName;
  el('huntOptions').replaceChildren();
  openPanel('defense');
  for (const choice of defenses(room)){
    const send = () => submit(me.id,step,choice);
    if (choice.kind === 'fast'){
      option('Быстрое','Бросить кубик. На 4–6 животное спасётся.',send);
    } else if (choice.kind === 'redirect'){
      const i = me.table.findIndex(sp => sp.card.uid === choice.uid);
      option('Мимикрия → вид ' + (i + 1),describe(me.table[i]),send,me.table[i]);
    } else {
      const card = target.props.find(c => c.uid === choice.uid);
      const other = me.table.findIndex(sp => sp.card.uid === card.pairWith);
      const pair = other >= 0 ? ' (пара с видом ' + (other + 1) + ')' : '';
      option('Сбросить «' + getFace(card).name + '»' + pair,'Отбрасывание хвоста · хищнику 1 синяя фишка',send);
    }
  }
}

export function renderHunt(room,me){
  const g = room.game;

  const acting = g.phase === PHASE.FEEDING && me.id === g.activePlayerId && !g.hunt && !g.pendingPairs.length;
  el('huntButton').hidden = !acting || !me.table.some(sp => hasProperty(sp,'predator'));
  el('passHunt').hidden = !!g.foodBase;
  const available = acting ? hunters(room,me) : [];
  el('huntButton').disabled = !available.length;
  el('huntButton').onclick = () => select(available.length === 1 ? available[0] : null);
  el('passHunt').onclick = () => submit(me.id,g.step,{kind:'pass'});
  if (g.hunt?.ownerId === me.id && defenses(room).length) defend(room,me);
  else closePanel('defense');

  const event = g.lastHunt;
  if (!event || g.hunt || g.phase !== PHASE.FEEDING){
    el('huntNotice').textContent = '';
    return;
  }
  if (noticeKey === room.code + event.at) return;
  noticeKey = room.code + event.at;
  if (now() - event.at > 5000) return;
  el('huntNotice').textContent = event.text;
  setTimeout(() => {
    if (noticeKey === room.code + event.at) el('huntNotice').textContent = '';
  },4000);
}
