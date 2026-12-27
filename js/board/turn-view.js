import { getRoom, mutate } from './state.js';
import { now } from '../storage/index.js';
import { PHASE, playerById } from '../rules/evolution.js';
import { ready, tick, transitionAt, takeFood, hasMealAction } from '../rules/turns.js';
import { canReceive } from '../rules/feeding.js';
import { renderHunt } from './hunt-view.js';
import { foodBadge } from './feeding-view.js';
import { getFace } from '../data/deck.js';

const el = id => document.getElementById(id);
export const phaseNames = ['Эволюция', 'Кормовая база', 'Кормление'];
const headings = ['Фаза эволюции', 'Определение кормовой базы', 'Фаза кормления'];
let deadlineTimer, diceTimer;
let lastPhase = '';

function schedule(room, me){
  clearTimeout(deadlineTimer);
  const deadline = transitionAt(room);
  if (deadline === null) return;
  const { step, activePlayerId } = room.game;
  // Другие вкладки подстрахуют ведущую, если она закрыта или в фоне.
  const delay = activePlayerId === me.id ? 0 : 800 + room.players.indexOf(me) * 160;
  const attempt = async () => {
    const current = getRoom();
    if (current?.code !== room.code || current.game.step !== step) return;
    const seed = Math.random();
    try {
      await mutate(r => tick(r, step, now(), () => seed));
    } catch (error){
      console.warn('Не удалось переключить фазу', error);
      if (getRoom()?.game.step === step) deadlineTimer = setTimeout(attempt, 1800);
    }
  };
  deadlineTimer = setTimeout(attempt, Math.max(0, deadline - now() + delay));
}

function animatePhase(room){
  const g = room.game;
  const key = [room.code, g.turn, g.phase, g.phaseStartedAt].join('/');
  if (lastPhase === key) return;
  lastPhase = key;
  clearInterval(diceTimer);
  for (const id of ['feeding', 'chooseMeal']) el(id).close();
  el('controlsPopup').classList.remove('open');
  const cue = el('phaseCue');
  cue.replaceChildren();
  const elapsed = Math.max(0, now() - g.phaseStartedAt);
  if (elapsed < 1700){
    const label = document.createElement('span');
    label.textContent = headings[g.phase];
    label.style.animationDelay = -elapsed + 'ms';
    cue.append(label);
  }
  if (g.phase !== PHASE.FOOD_BASE) return;
  const tray = el('rollTray');
  // Номера точек в сетке 3×3. Не зависим от набора символов на телефоне.
  const faces = [[5], [3,7], [3,5,7], [1,3,7,9], [1,3,5,7,9], [1,3,4,6,7,9]];
  const dice = g.dice.map(() => {
    const die = document.createElement('span');
    die.append(...Array.from({length:9}, () => document.createElement('i')));
    return die;
  });
  tray.replaceChildren(...dice);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function draw(){
    const ms = now() - g.phaseStartedAt;
    const rolling = ms < 3000 && !reduced;
    dice.forEach((die, i) => {
      die.classList.toggle('rolling', rolling);
      const face = faces[rolling ? (Math.floor(ms / 95) + i * 2) % 6 : g.dice[i] - 1];
      Array.from(die.children).forEach((dot, n) => dot.style.visibility = face.includes(n + 1) ? 'visible' : 'hidden');
    });
    el('turnPrompt').textContent = rolling ? 'Бросаем кубики' : 'Кормовая база';
    el('turnDetail').textContent = rolling ? g.dice.length + 'к6' + (g.diceBonus ? ' + ' + g.diceBonus : '')
      : g.dice.join(' + ') + (g.diceBonus ? ' + ' + g.diceBonus : '') + ' = ' + g.diceTotal;
    if (!rolling) clearInterval(diceTimer);
  }
  diceTimer = setInterval(draw, 95);
  draw();
}

function chooseMeal(room, me){
  const { step } = room.game;
  const options = el('mealOptions');
  options.replaceChildren();
  me.table.forEach((sp, index) => {
    if (!canReceive(room,me,sp)) return;
    const button = document.createElement('button');
    const icons = sp.props.map(card => getFace(card).icon).join('');
    button.append('Вид ' + (index + 1) + ' ' + icons, foodBadge(sp, 'preview'));
    button.onclick = () => {
      el('chooseMeal').close();
      mutate(r => takeFood(r, me.id, sp.card.uid, step, now()));
    };
    options.append(button);
  });
  if (options.childElementCount) el('chooseMeal').showModal();
}

export function renderTurns(room, me){
  const g = room.game;
  el('turnCenter').hidden = !g.autoTurns;
  if (!g.autoTurns) return;
  const myTurn = g.activePlayerId === me.id;
  const active = playerById(room, g.activePlayerId);
  const developing = g.phase === PHASE.DEVELOPMENT;
  const feeding = g.phase === PHASE.FEEDING;
  const prompt = el('turnPrompt');
  const detail = el('turnDetail');
  const button = el('readyTurn');
  const pool = el('foodPool');
  button.hidden = !developing || !myTurn;
  pool.hidden = !feeding || !g.foodBase || !!g.hunt;
  el('rollTray').hidden = g.phase !== PHASE.FOOD_BASE;
  animatePhase(room);
  schedule(room, me);
  renderHunt(room,me);

  if (developing){
    prompt.textContent = myTurn ? 'Ваш ход' : 'Ходит ' + active.name;
    const hungry = me.table.filter(sp => sp.wasHungry).length;
    detail.textContent = hungry ? 'Голодных видов: ' + hungry + ' · сброс вручную'
      : 'Готовы ' + g.passed.length + ' из ' + room.players.length;
    button.onclick = () => {
      // Повтор транзакции использует те же значения кубиков.
      const rolls = Array.from({length:4}, () => Math.random());
      mutate(r => {
        let i = 0;
        ready(r, me.id, g.step, now(), () => rolls[i++]);
      });
    };
  }
  if (feeding){
    const available = hasMealAction(room, active);
    prompt.textContent = g.hunt ? 'Защищается ' + (playerById(room,g.hunt.ownerId)?.name || 'игрок')
      : !available ? 'Кормить некого' : !myTurn ? 'Ходит ' + active.name
      : !g.foodBase ? 'База пуста' : el('huntActions').hidden ? 'Возьмите фишку' : 'Ваш ход';
    detail.textContent = 'В базе ' + g.foodBase + ' из ' + g.diceTotal;
    pool.disabled = !myTurn || !available;
    pool.setAttribute('aria-label', 'Выбрать животное. В базе ' + g.foodBase);
    pool.onclick = () => chooseMeal(room, me);
    while (pool.childElementCount > g.foodBase) pool.lastChild.remove();
    while (pool.childElementCount < g.foodBase){
      const chip = document.createElement('i');
      chip.className = 'token red';
      chip.style.animationDelay = pool.childElementCount * 22 + 'ms';
      pool.append(chip);
    }
    if (el('chooseMeal').open){
      el('chooseMeal').close();
      if (myTurn && available && !pool.hidden) chooseMeal(room, me);
    }
  } else {
    pool.replaceChildren();
  }
}
