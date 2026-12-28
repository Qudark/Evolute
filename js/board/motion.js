import { PHASE } from '../rules/evolution.js';
import { now } from '../storage/index.js';

const el = id => document.getElementById(id);
const center = node => {
  const r = node?.getBoundingClientRect();
  if (!r?.width || !r.height) return null;
  return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height};
};

function cards(){
  return new Map(Array.from(document.querySelectorAll('.game-table .species'),
    node => [node.dataset.speciesUid,node]));
}

// У карусели есть невидимые слайды. Для них показываем направление
// движения до края ряда, не переключая соперника посреди жеста.
function position(card, part = '.minicard'){
  const row = center(card?.closest('.player-species') ? el('playerTable') : el('opponentStrip'));
  const point = center(card?.querySelector(part));
  if (!row || !point) return row;
  const edge = row.w/2 - 18;
  point.x = Math.max(row.x-edge,Math.min(point.x,row.x+edge));
  return point;
}

function flight(kind,from,to,{source,delay=0,duration=490,size=46,arc=34,spin=10,mark} = {}){
  if (!from || !to) return;
  const node = source ? source.cloneNode(true) : document.createElement('div');
  node.dataset.motion = kind;
  node.setAttribute('aria-hidden','true');
  node.inert = true;
  if (kind === 'deal') node.className = 'minicard facedown';
  if (kind === 'defense'){
    node.className = 'defense-ring';
    node.textContent = mark;
  }
  if (['red','blue','yellow'].includes(kind)) node.className = 'token ' + kind;
  const w = source ? from.w : size;
  const h = source ? from.h : kind === 'deal' ? size*1.38 : size;
  Object.assign(node.style,{
    width:w+'px',height:h+'px',left:(from.x-w/2)+'px',top:(from.y-h/2)+'px',
  });
  document.body.append(node);
  const dx = to.x-from.x, dy = to.y-from.y;
  const pose = (t,y,scale,rotation) => 'translate('+dx*t+'px,'+(dy*t-y)+'px) rotate('+rotation+'deg) scale('+scale+')';
  const frames = kind === 'defense' ? [
    {opacity:0,transform:'scale(.45)'},
    {opacity:1,transform:'scale(1)',offset:.25},
    {opacity:0,transform:'scale(1.55)'},
  ] : kind === 'attack' ? [
    {opacity:1,transform:pose(0,0,1,0)},
    {transform:pose(-.06,0,.95,-7),offset:.18},
    {opacity:1,transform:pose(.92,0,1.08,9),offset:.57},
    {transform:pose(0,0,.92,0),opacity:0},
  ] : [
    {opacity:1,transform:pose(0,0,1,0)},
    {opacity:1,transform:pose(.5,arc,1.12,spin),offset:.5},
    {transform:pose(1,0,.35,spin*2),opacity:0},
  ];
  const anim = node.animate(frames,{duration,delay,easing:'ease-in-out',
    fill:kind === 'discard' ? 'backwards' : 'none'});
  anim.onfinish = anim.oncancel = () => node.remove();
}

function deal(room,me,initial){
  const deck = center(el('drawPile'));
  if (!deck) return;
  const report = initial ? room.players.map(p => ({playerId:p.id,dealt:p.hand.length}))
    : room.game.lastDeal.map(({playerId,dealt}) => {
      const hand = room.players.find(p => p.id === playerId)?.hand;
      return {playerId,dealt:Math.min(hand?.length || 0,Number(dealt) || 0)};
    });
  const hand = Array.from(el('handRow').querySelectorAll('.hand-card'));
  const rows = Array.from(document.querySelectorAll('.opponent-table'));
  const total = report.reduce((sum,row) => sum+row.dealt,0);
  const interval = Math.min(85,1150/Math.max(total,1));
  let index = 0;
  for (let i=0; i<total && index<total; i++){
    for (const {playerId,dealt} of report){
      if (i >= dealt) continue;
      const delay = index++ * interval;
      let to;
      if (playerId === me.id){
        const card = hand[hand.length-dealt+i];
        card?.classList.remove('enter');
        to = center(card) || center(el('handRow'));
        card?.animate([{opacity:0},{opacity:1}],{delay:delay+320,duration:120,fill:'backwards'});
      } else {
        const row = rows.find(r => r.dataset.zonePlayer === playerId);
        to = center(row?.closest('.opponent-slot')?.querySelector('.opponent-name'));
        if (!to || to.x < 0 || to.x > innerWidth) to = center(el('opponentStrip'));
      }
      flight('deal',deck,to,{delay,size:Math.min(50,deck.w),spin:i%2 ? 13 : -13});
    }
  }
}

function fight(prev,g,before,after){
  const finished = g.lastHunt && g.lastHunt.at !== prev.lastHunt?.at;
  const action = finished ? g.lastHunt : g.hunt;
  if (!action?.hunterUid) return;
  const {hunterUid,targetUid,result,die} = action;
  const start = before.get(hunterUid);
  const victim = before.get(targetUid);
  if (!start || !victim) return;
  const destination = after.has(targetUid) ? position(after.get(targetUid)) : victim.point;
  const redirected = prev.hunt && prev.hunt.targetUid !== targetUid;
  const attack = !prev.hunt || redirected;
  const impact = attack ? 290 : 0;
  const shield = (point,mark) => flight('defense',point,point,{size:86,duration:650,delay:impact,mark});
  if (redirected) shield(before.get(prev.hunt.targetUid)?.point,'↪');
  if (attack){
    flight('attack',start.point,destination,{source:start.face,duration:520});
  }
  if (result === 'tail' || (die && die !== prev.hunt?.die)) shield(destination,result === 'tail' ? '✂' : ['','⚀','⚁','⚂','⚃','⚄','⚅'][die]);
  if (result === 'eaten'){
    flight('discard',victim.point,center(el('discardPile')),{source:victim.face,delay:impact+(die ? 330 : 0),spin:-25});
  } else if (result === 'escape'){
    after.get(targetUid)?.querySelector('.minicard').animate([
      {translate:'0'}, {translate:'25px -10px'}, {translate:'0'}
    ],{delay:impact,duration:450});
  }
  return destination;
}

let previous;
export function prepareMotion(room,me){
  const g = room.game;
  const prev = previous?.code === room.code && previous.id === me.id ? previous : null;
  const animals = new Map(room.players.flatMap(p => p.table.map(sp => [sp.card.uid,
    {red:sp.food-sp.blueFood,blue:sp.blueFood,yellow:sp.fat}])));
  previous = {code:room.code,id:me.id,animals,turn:g.turn,phase:g.phase,step:g.step,
    hunt:g.hunt,lastHunt:g.lastHunt};
  if (!Element.prototype.animate || matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.hidden || !el('boardBlock').offsetWidth) return;
  const initial = !prev && g.step === 1 && now()-g.phaseStartedAt < 4500;
  if (!prev && !initial) return;
  const changed = prev && prev.step !== g.step;
  const nextTurn = prev && g.turn !== prev.turn;
  const meal = [...animals].some(([uid,counts]) => {
    const old = prev?.animals.get(uid);
    return old && (old.red < counts.red || old.blue < counts.blue || old.yellow < counts.yellow);
  });
  if (!initial && !nextTurn && !changed && !meal) return;
  const combat = changed && (g.hunt || (g.lastHunt && g.lastHunt.at !== prev.lastHunt?.at));
  const before = new Map();
  if (combat){
    for (const [uid,card] of cards()){
      before.set(uid,{point:position(card),face:card.querySelector('.minicard')});
    }
  }
  const pool = meal && (center(el('foodPool').lastElementChild) || center(document.querySelector('.mid-zone')));

  // Снимаем старые координаты до перерисовки. Запускаем эффекты только
  // после неё, без таймеров, влияющих на состояние комнаты и очередь.
  return () => {
    if (initial || nextTurn) return deal(room,me,initial);
    const after = cards();
    const prey = combat && fight(prev,g,before,after);
    for (const [uid,counts] of animals){
      const old = prev.animals.get(uid);
      if (!old || !after.has(uid)) continue;
      let n = 0;
      for (const color of ['red','blue','yellow']){
        const amount = Math.min(6,counts[color]-old[color]);
        for (let i=0; i<amount; i++){
          flight(color,prey || pool,position(after.get(uid),'.food-badge'),
            {delay:(prey ? 320 : 0)+n++*95,size:18,arc:42});
        }
      }
    }
    if (g.phase === PHASE.EXTINCTION && prev.phase !== g.phase && !g.finished){
      const lost = [...after.values()].filter(card => card.classList.contains('dying'));
      const pile = center(el('discardPile'));
      lost.forEach((card,i) => {
        const delay = 1550 + 630*i/lost.length;
        const source = card.querySelector('.minicard');
        // До начала перелёта остаётся видна сама карта.
        flight('extinction',position(card),pile,{source,delay,spin:-30,duration:620});
        card.animate([{opacity:1},{opacity:0}],{delay,duration:140,fill:'forwards'});
      });
    }
  };
}
