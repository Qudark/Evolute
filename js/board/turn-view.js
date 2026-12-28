import { getRoom, mutate } from './state.js';
import { now } from '../storage/index.js';
import { PHASE, playerById } from '../rules/evolution.js';
import { ready, tick, transitionAt, hasMealAction } from '../rules/turns.js';
import { renderHunt } from './hunt-view.js';
import { renderPowers } from './powers-view.js';
import { renderEndgame } from './endgame-view.js';

const el = id => document.getElementById(id);
export const phaseNames = ['Эволюция', 'Кормовая база', 'Кормление', 'Вымирание'];
const headings = ['Фаза эволюции', 'Определение кормовой базы', 'Фаза кормления', 'Фаза вымирания'];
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
      await mutate(r => tick(r, step, now(), () => seed), {transition:true});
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
  el('feeding').close();
  el('controlsPopup').classList.remove('open');
  const cue = el('phaseCue');
  cue.replaceChildren();
  const elapsed = Math.max(0, now() - g.phaseStartedAt);
  if (elapsed < 1700){
    const label = document.createElement('span');
    label.textContent = g.phase === PHASE.DEVELOPMENT && g.isLastTurn
      ? 'Последний ход · Эволюция' : headings[g.phase];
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
    // При разнице оценок серверного времени первый кадр может прийти
    // раньше phaseStartedAt. Отрицательный остаток не является индексом.
    const ms = Math.max(0, now() - g.phaseStartedAt);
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

export function renderTurns(room, me){
  const g = room.game;
  el('turnCenter').hidden = !g.autoTurns;
  renderEndgame(room,me);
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
  pool.hidden = !feeding || !g.foodBase || !!g.hunt || !!g.pendingPairs.length;
  el('rollTray').hidden = g.phase !== PHASE.FOOD_BASE;
  animatePhase(room);
  schedule(room, me);
  renderHunt(room,me);

  const actions = el('huntActions');
  actions.hidden = !feeding || !myTurn || !!g.hunt || !!g.pendingPairs.length;
  if (developing){
    prompt.textContent = myTurn ? 'Ваш ход' : 'Ходит ' + active.name;
    detail.textContent = 'Готовы ' + g.passed.length + ' из ' + room.players.length;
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
      : !g.foodBase ? 'База пуста' : el('huntButton').hidden ? 'Возьмите фишку' : 'Ваш ход';
    detail.textContent = 'В базе ' + g.foodBase + ' из ' + g.diceTotal;
    pool.disabled = !myTurn || !available;
    pool.setAttribute('aria-label', 'Взять фишку или отменить выбор. В базе ' + g.foodBase);
    while (pool.childElementCount > g.foodBase) pool.lastChild.remove();
    while (pool.childElementCount < g.foodBase){
      const chip = document.createElement('i');
      chip.className = 'token red';
      chip.style.animationDelay = pool.childElementCount * 22 + 'ms';
      pool.append(chip);
    }

  } else {
    pool.replaceChildren();
  }
  renderPowers(room,me);
  if (!actions.querySelector("button:not([hidden])")) actions.hidden = true;
}
