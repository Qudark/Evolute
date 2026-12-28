import { fitBoardCards } from './fit-cards.js';
import { prepareMotion } from './motion.js';
import { syncPanel } from './actions.js';
import { refreshHunt } from './hunt-view.js';
/* ============================================================
   board/render.js — решает, что сейчас показывать (зал ожидания
   или сам стол), и склеивает все под-рендеры игрового экрана.
   ============================================================ */
import { getRoom, myPlayer } from './state.js';
import { getSession } from '../session.js';
import { PHASES } from '../data/phases.js';
import { renderSyncTag } from './sync-tag.js';
import { renderLobby } from './lobby-view.js';
import { renderPhaseTrack } from './phase-track.js';
import { renderOpponents } from './opponents-view.js';
import { renderPlayerTable } from './player-table-view.js';
import { renderDeck } from './deck-view.js';
import { renderHand } from './hand-view.js';
import { handleDrop } from './drop-handlers.js';
import { renderFeeding } from './feeding-view.js';
import { renderTurns, phaseNames } from './turn-view.js';
import { PHASE } from '../rules/evolution.js';
import { refreshSelection } from './food-selection.js';
import { pairChoices } from '../rules/feeding.js';

export function render(){
  const room = getRoom();
  if (!room) return;

  if (room.status === 'lobby'){
    renderSyncTag(room);
    document.getElementById('lobbyBlock').style.display = 'block';
    document.getElementById('boardBlock').style.display = 'none';
    renderLobby(room);
  } else {
    document.getElementById('lobbyBlock').style.display = 'none';
    // ВАЖНО: именно 'flex', а не 'block' — #boardBlock объявлен в
    // 07-game-table.css как flex-колонка (display:flex;flex:1),
    // чтобы .game-table внутри него растягивалась на весь остаток
    // экрана. Инлайн-style всегда перебивает внешний CSS для того
    // же свойства, поэтому 'block' здесь сводил flex-схему на нет:
    // .game-table переставала быть flex-элементом и сжималась по
    // высоте своего контента, а не тянулась во весь экран — именно
    // это и выглядело как "игровая зона скомкалась".
    document.getElementById('boardBlock').style.display = 'flex';
    renderGame(room);
  }
}

const PHASE_ROMAN = ['I', 'II', 'III', 'IV'];

/* Короткая строка состояния партии в верхней панели. */
function renderTurnStatus(room, me){
  const el = document.getElementById('turnChip');
  if (!el) return;
  const g = room.game;
  if (!g){
    el.style.display = 'none';
    return;
  }
  el.style.display = '';
  const pairOwner = pairChoices(room)[0]?.playerId;
  const active = room.players.find(p => p.id === (pairOwner ?? g.hunt?.ownerId ?? g.activePlayerId));
  const phaseTitle = g.autoTurns ? phaseNames[g.phase] : PHASES[g.phase]?.title;
  const automatic = g.autoTurns && [PHASE.FOOD_BASE,PHASE.EXTINCTION].includes(g.phase);
  const isMyTurn = !automatic && !g.finished && !!active && active.id === me.id;
  el.classList.toggle('last-turn',!!g.isLastTurn && !g.finished);

  let text;
  if (g.finished){
    text = 'Партия завершена';
  } else {
    const parts = [g.isLastTurn ? 'Последний ход' : `Ход ${g.turn}`, `${PHASE_ROMAN[g.phase] || ''} ${phaseTitle}`];
    if (!g.autoTurns || g.phase === PHASE.FEEDING) parts.push(`раунд ${g.round}`);
    if (active && g.hunt) parts.push(isMyTurn ? 'ваша защита' : 'защищается ' + active.name);
    else if (active && !automatic) parts.push(isMyTurn ? 'ваш ход' : 'ходит ' + active.name);
    text = parts.join(' · ');
  }
  el.textContent = text;
  el.title = text;
  el.dataset.turn = String(g.turn);
  el.dataset.phase = String(g.phase);
  el.dataset.round = String(g.round);
  el.dataset.active = active?.id || '';
  el.classList.toggle('my-turn', isMyTurn);
}

let previousBoard;

export function renderGame(){
  const room = getRoom();
  const me = myPlayer();
  if (!me) return;

  // Защита от undefined-массивов (Firebase стирает пустые []).
  const myHand = me.hand || [];
  const myDiscard = me.discard || [];

  const animate = prepareMotion(room,me);
  syncPanel(room,me);
  renderPhaseTrack(room);
  renderTurnStatus(room, me);
  renderTurns(room, me);
  renderSyncTag(room);

  const session = getSession();
  const opponents = room.players.filter(p => p.id !== session.playerId);
  // Карточки зависят от состава стола и использованных свойств.
  // Изменение очереди или счётчика готовности само по себе их не меняет.
  const g = room.game;
  const boardKey = JSON.stringify([room.code, me.id, g.turn, g.phase, g.finished,
    g.autoTurns, g.stomped, g.interactionUsed, g.cooperationUsed,
    room.players.map(p => [p.id, p.name, p.table]), innerWidth, innerHeight]);
  if (boardKey !== previousBoard){
    renderOpponents(opponents);
    renderPlayerTable(me);
    fitBoardCards();
    previousBoard = boardKey;
  }

  renderDeck(handleDrop);
  renderHand(myHand, handleDrop);

  renderFeeding(room, me);
  refreshSelection();
  refreshHunt(room,me);
  document.getElementById('discardCount').textContent = myDiscard.length;
  document.getElementById('drawMeta').textContent = (room.deck ? room.deck.length : 0) + ' карт';
  animate?.();
}
