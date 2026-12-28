import { setupActions } from './actions.js';
import { setupHunt } from './hunt-view.js';
// Настройка карусели, игровых действий и зоны сброса.
import { getRoom } from './state.js';
import { getSession } from '../session.js';
import { renderGame } from './render.js';
import { foodAdjust } from './drop-handlers.js';
import { setupFeeding } from './feeding-view.js';
import { setupFoodSelection } from './food-selection.js';
import { markDropzone } from './dropzone-utils.js';
import * as Opponents from './opponents-view.js';
import * as Drag from '../drag/index.js';

function currentOpponents(){
  const room = getRoom();
  const session = getSession();
  return room ? room.players.filter(p => p.id !== session.playerId) : [];
}

export function setupControls(){
  setupFeeding();
  setupFoodSelection();
  document.getElementById('oppArrowLeft').addEventListener('click', () => {
    if (Opponents.arrowLeft()) Opponents.updateCarousel(currentOpponents().length, true);
  });
  document.getElementById('oppArrowRight').addEventListener('click', () => {
    const total = currentOpponents().length;
    if (Opponents.arrowRight(total)) Opponents.updateCarousel(total, true);
  });

  setupActions();
  setupHunt();

  // Единственное место, где навешиваются обработчики кормовой
  // базы — раньше main.js дублировал их, из-за чего клик
  // изменял счётчик сразу на 2.
  document.getElementById('foodMinus').addEventListener('click', () => foodAdjust(-1));
  document.getElementById('foodPlus').addEventListener('click', () => foodAdjust(1));

  // Стопка сброса — теперь настоящая drop-цель (раньше карту
  // некуда было физически перетащить, хотя обработчик уже был).
  const discardPile = document.getElementById('discardPile');
  if (discardPile) markDropzone(discardPile, { zoneType: 'discard' });

  // При смене размера окна/повороте телефона нужно перерисовать весь
  // стол, а не только соперников: рука и собственные виды вычисляют
  // размеры/координаты от ширины и высоты контейнеров при рендере.
  // Иначе карты руки остаются на старых координатах и уезжают за экран.
  // С дебаунсом, чтобы не дёргать перерисовку на каждый пиксель.
  let resizeTimer = null;
  function refitAfterResize(){
    const room = getRoom();
    if (!room || room.status === 'lobby') return;
    if (Drag.isDragging()){
      // Не перерисовываем DOM посреди жеста — попробуем чуть позже.
      resizeTimer = setTimeout(refitAfterResize, 200);
      return;
    }
    renderGame();
  }
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(refitAfterResize, 150);
  });
}
