import { mutate } from './state.js';
import { now } from '../storage/index.js';
import { getFace } from '../data/deck.js';
import { PHASE, hasProperty } from '../rules/evolution.js';
import { combatants, defenses, hunterReason, protection } from '../rules/predation.js';
import { playHunt } from '../rules/turns.js';
import { foodBadge } from './feeding-view.js';

const el = id => document.getElementById(id);
let noticeKey = '';

function submit(playerId, step, action){
  const die = 1 + Math.floor(Math.random() * 6);
  return mutate(room => playHunt(room,playerId,step,action,now(),die));
}

function dialog(title, hint, defense = false){
  const panel = el('huntDialog');
  el('huntTitle').textContent = title;
  el('huntHint').textContent = hint;
  el('huntOptions').replaceChildren();
  el('backHunt').hidden = true;
  el('closeHunt').hidden = defense;
  el('closeHunt').onclick = () => panel.close();
  panel.oncancel = event => { if (defense) event.preventDefault(); };
  if (!panel.open) panel.showModal();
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
  button.disabled = !callback;
  if (callback) button.onclick = () => {
    el('huntDialog').close();
    callback();
  };
  el('huntOptions').append(button);
}

function describe(sp){
  return sp.props.map(c => getFace(c).name).join(' · ') || 'Без свойств';
}

function chooseHunter(room, me){
  dialog('Выберите хищника','Атака заменяет одну красную фишку. Каждый хищник может атаковать один раз за ход.');
  me.table.forEach((sp,i) => {
    if (!hasProperty(sp,'predator')) return;
    const reason = hunterReason(room,me,sp);
    option('Вид ' + (i + 1),reason || describe(sp),reason ? null : () => chooseTarget(room,me,sp),sp);
  });
}

function chooseTarget(room, me, hunter){
  const step = room.game.step;
  dialog('Выберите добычу','Вид ' + (me.table.indexOf(hunter) + 1) + ' атакует. Нажмите на цель, чтобы начать охоту.');
  el('backHunt').hidden = false;
  el('backHunt').onclick = () => chooseHunter(room,me);
  let count = 0;
  for (const owner of [...room.players.filter(p => p !== me), me]){
    owner.table.forEach((target,i) => {
      if (target === hunter) return;
      const reason = protection(room,hunter,owner,target);
      const title = (owner === me ? 'Свой вид ' : owner.name + ' · вид ') + (i + 1);
      const warning = hasProperty(target,'poisonous') ? '☠ Яд убьёт хищника в конце кормления. ' : '';
      if (!reason) count++;
      option(title,reason || warning + describe(target),reason ? null : () => submit(me.id,step,{
        kind:'attack', hunterUid:hunter.card.uid, ownerId:owner.id, targetUid:target.card.uid,
      }),target);
    });
  }
  if (!count) el('huntHint').textContent = 'Доступной добычи нет. Можно выбрать другого хищника.';
}

function defend(room, me){
  const fight = combatants(room);
  if (!fight) return;
  const {attacker,hunter,target} = fight;
  const {hunt,step} = room.game;
  const title = 'Защитите вид ' + (me.table.indexOf(target) + 1);
  const attackerName = attacker.name + ' · вид ' + (attacker.table.indexOf(hunter) + 1);
  const result = hunt.die ? 'Выпало ' + hunt.die + '. Убежать не удалось. ' : '';
  dialog(title,result + 'Атакует ' + attackerName + '. Выберите защиту.',true);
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
  const panel = el('huntDialog');
  const acting = g.phase === PHASE.FEEDING && me.id === g.activePlayerId && !g.hunt;
  el('huntActions').hidden = !acting || !me.table.some(sp => hasProperty(sp,'predator'));
  el('passHunt').hidden = !!g.foodBase;
  el('huntButton').onclick = () => chooseHunter(room,me);
  el('passHunt').onclick = () => submit(me.id,g.step,{kind:'pass'});
  if (g.hunt){
    el('chooseMeal').close();
    el('feeding').close();
  }
  if (g.hunt?.ownerId === me.id && defenses(room).length) defend(room,me);
  else if (panel.open) panel.close();

  const event = g.lastHunt;
  if (!event || noticeKey === room.code + event.at) return;
  noticeKey = room.code + event.at;
  if (now() - event.at > 5000) return;
  const notice = document.createElement('span');
  notice.textContent = event.text;
  el('huntNotice').replaceChildren(notice);
}
