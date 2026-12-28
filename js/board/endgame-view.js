import { PHASE } from '../rules/evolution.js';
import { dies } from '../rules/extinction.js';
import { setView } from '../nav.js';
import { closeSpeciesPopup } from './species-popup.js';

const el = id => document.getElementById(id);
let shownFor = null;

function showResults(room,me){
  const {scores,turn} = room.game;
  if (!scores?.length) return;
  const dialog = el('scoreDialog');
  const winners = scores.filter(row => row.place === 1);
  const shared = winners.length > 1;
  const byDiscard = scores.some(row => row.total === scores[0].total && row.place !== 1);
  el('scoreTitle').textContent = 'Итоги партии · ход ' + turn;
  el('winnerName').textContent = winners.map(row => row.name).join(' и ');
  el('winnerReason').textContent = shared ? 'Общая победа · равны очки и сброс'
    : byDiscard ? 'Победа по числу карт в сбросе'
    : scores[0].playerId === me.id ? 'Вы победили!' : 'Победа по очкам';

  const list = el('scoreList');
  list.replaceChildren();
  for (const row of scores){
    const item = document.createElement('li');
    item.classList.toggle('winner',row.place === 1);
    const name = document.createElement('strong');
    name.textContent = row.place + '. ' + row.name + (row.playerId === me.id ? ' · вы' : '');
    const total = document.createElement('b');
    total.textContent = row.total;
    total.setAttribute('aria-label','Всего очков: ' + row.total);
    const info = document.createElement('span');
    info.textContent = 'Животные ' + row.animals + ' × 2 · Свойства ' + row.propertiesPoints +
      ' · Бонус ' + row.bonus + ' · Сброс ' + row.discard;
    item.append(name,total,info);
    list.append(item);
  }
  el('scoreHome').onclick = () => {
    dialog.close();
    setView('home');
  };
  if (!dialog.open) dialog.showModal();
}

export function renderEndgame(room,me){
  const g = room.game;
  const ending = g.autoTurns && g.phase === PHASE.EXTINCTION;
  const frozen = ending || g.finished;
  for (const id of ['playerTable','drawPile','handRow','menuDots']){
    el(id).inert = frozen;
  }
  const summary = el('dealSummary');
  const deal = g.lastDeal.find(row => row.playerId === me.id);
  summary.hidden = !(g.autoTurns && g.phase === PHASE.DEVELOPMENT && deal);
  if (!summary.hidden){
    summary.textContent = 'Получено карт: ' + deal.dealt +
      (deal.dealt < deal.requested ? ' из ' + deal.requested : '');
  }
  el('showScores').hidden = !g.finished;
  if (!g.finished){
    shownFor = null;
    el('scoreDialog').close();
  }
  if (!frozen) return;
  closeSpeciesPopup();
  el('controlsPopup').classList.remove('open');
  if (g.finished){
    el('turnPrompt').textContent = 'Партия завершена';
    el('turnDetail').textContent = 'Ход ' + g.turn;
    el('showScores').onclick = () => showResults(room,me);
    if (shownFor !== room.code){
      shownFor = room.code;
      showResults(room,me);
    }
    return;
  }
  const lost = me.table.filter(sp => dies(room,sp)).length;
  el('turnPrompt').textContent = 'Выжило: ' + (me.table.length - lost) + ' из ' + me.table.length;
  el('turnDetail').textContent = g.isLastTurn ? 'Подсчёт очков' : 'Раздача карт';
}
