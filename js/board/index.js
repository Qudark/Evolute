/* ============================================================
   board/index.js — вкладка "Стол": публичная точка входа.
   Подписывается на изменения комнаты и перерисовывает экран
   при каждом обновлении (кроме случаев, когда идёт перетаскивание —
   тогда трогать DOM нельзя).
   ============================================================ */
import * as Storage from '../storage/index.js';
import * as Drag from '../drag/index.js';
import { getSession } from '../session.js';
import { acceptSnapshot, setRoom, setRenderCallback } from './state.js';
import { render } from './render.js';
import { setupControls } from './controls.js';
import { reset as resetAppearTracker } from './appear-tracker.js';

let unsubscribe = null;
let controlsReady = false;
let dragListenerReady = false;
let pendingFresh = null; // { code, room } — обновление, пришедшее во время перетаскивания

function applyFresh(code, freshRoom){
  const session = getSession();
  if (!session || session.code !== code) return; // пришло из старой комнаты
  if (acceptSnapshot(freshRoom)) render();
}

export function enter(initialRoom){
  resetAppearTracker(); // новая партия — карты снова "появляются" красиво
  pendingFresh = null;
  document.getElementById('syncError').hidden = true;
  setRoom(initialRoom);
  setRenderCallback(render);

  const session = getSession();
  document.getElementById('roomBadge').style.display = 'flex';
  document.getElementById('roomBadgeCode').textContent = session.code;
  document.getElementById('roomBadgeYou').textContent = '· ' + session.name;
  document.getElementById('navGame').disabled = false;

  if (unsubscribe) unsubscribe();
  unsubscribe = Storage.subscribe(session.code, (freshRoom) => {
    if (Drag.isDragging()){
      // Не дёргаем DOM во время жеста, но и не теряем обновление:
      // применим его сразу после окончания перетаскивания.
      pendingFresh = { code: session.code, room: freshRoom };
      return;
    }
    pendingFresh = null;
    applyFresh(session.code, freshRoom);
  });

  if (!dragListenerReady){
    dragListenerReady = true;
    Drag.onActiveChange(active => {
      if (active || !pendingFresh) return;
      const { code, room } = pendingFresh;
      pendingFresh = null;
      applyFresh(code, room);
    });
  }

  render();
  if (!controlsReady){
    controlsReady = true;
    setupControls();
  }
}
