/* ============================================================
   board/phase-track.js — полоса фаз хода над столом. Фазы не
   проверяются игрой, любой игрок может переключить их вручную.
   ============================================================ */
import { PHASES } from '../data/phases.js';
import { mutate } from './state.js';
import { setPhase } from '../rules/evolution.js';

const ROMAN = ['I', 'II', 'III', 'IV'];

export function renderPhaseTrack(room){
  const track = document.getElementById('phaseTrack');
  track.innerHTML = '';
  const currentPhase = room.game ? room.game.phase : room.phase;
  PHASES.forEach((ph, idx) => {
    const el = document.createElement('div');
    el.className = 'phase-pill' + (idx === currentPhase ? ' active' : '');
    el.innerHTML = `<div class="num">${ROMAN[idx]}</div><div class="txt"><strong>${ph.title}</strong></div>`;
    if (!room.game.autoTurns) el.addEventListener('click', () => mutate(r => { setPhase(r, idx); }));
    track.appendChild(el);
  });
  document.getElementById('phaseDetail').innerHTML = PHASES[currentPhase].text;
}
