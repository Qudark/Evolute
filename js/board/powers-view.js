import { mutate } from './state.js';
import { now } from '../storage/index.js';
import { getFace } from '../data/deck.js';
import { PHASE, playerById } from '../rules/evolution.js';
import { pairChoices } from '../rules/feeding.js';
import { mealPowers, pirateTargets } from '../rules/powers.js';
import { usePower } from '../rules/turns.js';

const el = id => document.getElementById(id);

function play(room,me,action){
  const step = room.game.step;
  el('powerDialog').close();
  mutate(r => usePower(r,me.id,step,action,now()));
}

function row(title,info,callback){
  const button = document.createElement('button');
  const detail = document.createElement('small');
  detail.textContent = info;
  button.append(title,detail);
  button.disabled = !callback;
  if (callback) button.onclick = callback;
  el('powerOptions').append(button);
}

function chooseVictim(room,me,power){
  el('powerTitle').textContent = 'Пиратство · выберите фишку';
  el('powerOptions').replaceChildren();
  for (const {owner,sp,color} of pirateTargets(room,power.sp)){
    const label = owner === me ? 'Свой вид ' : owner.name + ' · вид ';
    const chip = color === 'red' ? '🔴 Красная' : '🔵 Синяя';
    row(chip + ' · ' + label + (owner.table.indexOf(sp)+1),
      sp.props.map(getFace).map(face => face.name).join(' · '),
      () => play(room,me,{kind:'piracy',uid:power.card.uid,ownerId:owner.id,targetUid:sp.card.uid,color}));
  }
  row('← Назад','',() => showPowers(room,me));
}

function showPowers(room,me){
  const powers = mealPowers(room,me);
  const descriptions = {
    piracy:'Забрать фишку у другого голодного вида',
    stomper:'Уничтожить одну красную фишку',
    hibernation:'Считать вид сытым до конца хода',
  };
  el('powerTitle').textContent = 'Свойства · раунд ' + room.game.round;
  el('powerOptions').replaceChildren();
  for (const power of powers){
    const {card,sp,kind,reason} = power;
    const face = getFace(card);
    const title = face.icon + ' ' + face.name + ' · вид ' + (me.table.indexOf(sp)+1);
    row(title,reason || descriptions[kind],reason ? null : () => {
      if (kind === 'piracy') chooseVictim(room,me,power);
      else play(room,me,{kind,uid:card.uid});
    });
  }
  const count = powers.filter(p => p.kind === 'stomper' && !p.reason).length;
  if (count > 1 && room.game.foodBase > 1){
    row('Все топотуны','Убрать из базы ' + Math.min(count,room.game.foodBase),() => play(room,me,{kind:'stompAll'}));
  }
  if (!el('powerDialog').open) el('powerDialog').showModal();
}

export function renderPowers(room,me){
  const g = room.game;
  const options = pairChoices(room);
  const owner = options.length && playerById(room,options[0].playerId);
  const box = el('pairActions');
  box.replaceChildren();
  box.hidden = !owner || owner.id !== me.id;
  const acting = g.phase === PHASE.FEEDING && g.activePlayerId === me.id && !g.hunt && !g.pendingPairs.length;
  const button = el('powerButton');
  button.hidden = !acting || !mealPowers(room,me).length;
  button.onclick = () => showPowers(room,me);
  const dialog = el('powerDialog');
  if (dialog.open) dialog.close();
  if (!owner) return;
  el('feeding').close();
  el('turnPrompt').textContent = owner.id === me.id ? 'Что сработает первым?' : 'Выбирает ' + owner.name;
  if (box.hidden) return;
  for (const choice of options){
    const item = document.createElement('button');
    const number = uid => owner.table.findIndex(s => s.card.uid === uid) + 1;
    const red = choice.kind === 'interaction';
    const chip = document.createElement('i');
    chip.className = 'token ' + (red ? 'red' : 'blue');
    item.title = red ? 'Взаимодействие' : 'Сотрудничество';
    const name = document.createElement('small');
    name.textContent = item.title;
    item.append(chip,' Вид ' + number(choice.sourceUid) + ' → ' + number(choice.targetUid),name);
    item.onclick = () => play(room,me,{kind:'pair',uid:choice.uid,targetUid:choice.targetUid});
    box.append(item);
  }
}
