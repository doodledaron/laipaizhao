// Who is playing. Up to cfg.players.max people draw at once; everyone else is ignored
// until a slot frees up. Raise a hand to join; if all slots are full, raise a hand while
// a player rests both hands low to take their place.

import { cfg } from './config.js';
import { COBALT, PINK, TANGERINE } from './board.js';

export const SLOT_COLORS = [COBALT, PINK, TANGERINE, '#4E9F6A', '#9B7FD9', '#5DADE2'];

// One Euro filter: steady when the hand is slow, quick when it moves fast
class OneEuro {
  constructor(minCutoff = 1.0, beta = 0.01, dCutoff = 1.0) { Object.assign(this, { minCutoff, beta, dCutoff, x: null, dx: 0 }); }
  a(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(v, dt) {
    if (this.x === null) { this.x = v; this.dx = 0; return v; }
    const dx = (v - this.x) / dt; this.dx += this.a(this.dCutoff, dt) * (dx - this.dx);
    this.x += this.a(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (v - this.x);
    return this.x;
  }
  reset() { this.x = null; }
}

export function newHand(side) {
  return { side, seen: false, lastSeen: 0, tip: { x: 0, y: 0 }, palm: { x: 0, y: 0 }, f: [new OneEuro(), new OneEuro(), new OneEuro(), new OneEuro()],
    lastT: 0, cand: 'none', candN: 0, g: 'none', prevG: 'none', raised: false, stroke: null, last: null,
    dwellEl: null, dwellT: 0, thumbT: 0, still: null, stillT: 0 };
}
export function resetHand(h) {
  Object.assign(h, { seen: false, g: 'none', cand: 'none', candN: 0, stroke: null, last: null, dwellEl: null, dwellT: 0, thumbT: 0, stillT: 0 });
  h.f.forEach(f => f.reset());
}
const LOST_GRACE = 250;

export function feedHand(h, tip, palm, raw, raised, now) {
  const dt = Math.max(0.008, (now - (h.lastT || now - 33)) / 1000); h.lastT = now;
  if (!h.seen && now - h.lastSeen > LOST_GRACE) h.f.forEach(f => f.reset());
  h.tip = { x: h.f[0].filter(tip.x, dt), y: h.f[1].filter(tip.y, dt) };
  h.palm = { x: h.f[2].filter(palm.x, dt), y: h.f[3].filter(palm.y, dt) };
  if (raw === h.cand) h.candN++; else { h.cand = raw; h.candN = 1; }
  if (h.candN >= cfg.gestures.stable) h.g = raw;
  h.raised = raised; h.seen = true; h.lastSeen = now;
}
export function ageHand(h, now) {
  if (h.seen && now - h.lastSeen > LOST_GRACE) { h.seen = false; h.g = 'none'; h.cand = 'none'; h.candN = 0; }
}

export class Players {
  constructor() { this.list = []; this.events = []; }
  get(slot) { return this.list.find(p => p.slot === slot); }
  byPerson(id) { return this.list.find(p => p.personId === id); }
  keepMs(id) { return this.byPerson(id) ? cfg.players.lost : 0; }

  join(slot, personId, now) {
    const p = { slot, personId, name: `player ${slot + 1}`, ring: SLOT_COLORS[slot % SLOT_COLORS.length],
      hands: [newHand(0), newHand(1)], brush: { color: SLOT_COLORS[slot % SLOT_COLORS.length], size: cfg.drawing.size, type: cfg.drawing.brush },
      held: null, joinedAt: now };
    if (p.brush.color === TANGERINE && slot > 2) p.brush.color = COBALT;
    p.hands[0].brush = p.brush; p.hands[1].brush = { ...p.brush }; // each hand can pick its own colour
    this.list.push(p); this.list.sort((a, b) => a.slot - b.slot);
    this.events.push({ type: 'join', player: p });
    return p;
  }
  leave(p) {
    p.hands.forEach(resetHand);
    this.list = this.list.filter(q => q !== p);
    this.events.push({ type: 'leave', player: p });
  }
  clearAll() { [...this.list].forEach(p => this.leave(p)); }
  freeSlot(max) { for (let s = 0; s < max; s++) if (!this.get(s)) return s; return null; }

  // people: from the tracker. closeHands: hands found with nobody's shoulders in view.
  update(people, dt, now, { fpsOk, closeHands, readySlots }) {
    const max = Math.min(cfg.players.max, readySlots);
    // a player who walked off (or a slot above a lowered max) frees up
    for (const p of [...this.list]) {
      if (p.personId === 'close') { if (people.length || !closeHands) this.leave(p); continue; }
      if (!people.find(q => q.id === p.personId) || p.slot >= max) this.leave(p);
    }
    // someone very close to the camera with no body in view: they play in slot 0
    if (!people.length && closeHands && !this.list.length) this.join(0, 'close', now);

    for (const person of people) {
      if (this.byPerson(person.id)) { person.raiseT = 0; continue; }
      // a body right where a player stands is that player seen twice, not someone new
      if (this.list.some(pl => { const q = people.find(x => x.id === pl.personId); return q && Math.hypot(q.cx - person.cx, q.cy - person.cy) < Math.max(q.sw, person.sw) * 0.8; })) { person.raiseT = 0; person.waiting = false; continue; }
      if (!person.fresh) { person.raiseT = 0; person.waiting = false; continue; }
      const free = this.freeSlot(max);
      const resting = this.list.filter(p => { const q = people.find(x => x.id === p.personId); return q && q.handsDown; })
        .sort((a, b) => a.joinedAt - b.joinedAt)[0];
      const canTake = (free !== null && fpsOk) || !!resting;
      person.raiseT = person.handUp && canTake ? person.raiseT + dt : Math.max(0, person.raiseT - dt * 2);
      person.need = free !== null && fpsOk ? cfg.players.claimHold : cfg.players.turnHold;
      person.waiting = person.handUp && !canTake;
      if (person.raiseT > person.need) {
        person.raiseT = 0;
        if (free !== null && fpsOk) this.join(free, person.id, now);
        else if (resting) { const slot = resting.slot; this.leave(resting); this.join(slot, person.id, now); }
      }
    }
  }
}
