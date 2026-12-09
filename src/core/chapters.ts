import type { World } from './world';

/** Rooms whose chapter depends on overall progress rather than on the room itself. */
const HUB = new Set(['court', 'hall', 'corA', 'corB']);

/** The chapter the player is currently working on (drives the HUD title and hints). */
export function activeChapter(w: World): number {
  const pr = w.progress, room = w.rooms.get(w.player.room)!;
  if (!HUB.has(room.id) && room.chapter >= 3 && room.chapter <= 5) return room.chapter;
  if (!pr.completed[1]) return 1;
  if (!pr.completed[2]) return 2;
  if (pr.completed[5]) return 6;
  for (let n = 3; n <= 5; n++) if (!pr.completed[n]) return n;
  return 6;
}

function complete(w: World, n: number): void {
  if (w.progress.completed[n]) return;
  w.progress.completed[n] = true;
  w.dirty = true;
  w.emit({ type: 'chapterDone', n });
}

/**
 * Chapter goals. Every completion is derived from what the player actually
 * did in the world (zones reached, sockets latched, doors walked through);
 * there is no way to set these from the UI.
 */
export function updateChapters(w: World): void {
  const pr = w.progress;
  if (w.player.room === 'hall') pr.enteredHall = true;
  for (const e of w.events) {
    if (e.type !== 'portal') continue;
    if (e.from === 'g5.exit' && e.to === 'hall.ret' && w.latched.get('socket5')) complete(w, 5);
    if (e.from === 'hall.home' && e.to === 'court.home') pr.cameHome = true;
    if (e.from === 'court.home' && e.to === 'hall.home') pr.cameHome = false;
  }
  if (!pr.completed[1] && pr.enteredHall && w.inZone('hall.moon')) complete(w, 1);
  if (pr.completed[1] && !pr.completed[2] && w.inZone('hall.view')) complete(w, 2);
  if (w.latched.get('socket3')) complete(w, 3);
  if (w.latched.get('socket4')) complete(w, 4);
  if (pr.completed[5] && pr.homeOperated && pr.cameHome && !pr.completed[6] && w.inZone('court.safe')) {
    complete(w, 6);
    w.emit({ type: 'ending' });
  }
}

/** Which side of a glass-split display room a point is on. */
const side = (x: number): 'pick' | 'target' => (x < 0 ? 'pick' : 'target');

/**
 * A key describing the current puzzle situation. Hint text is looked up by
 * this key so that every hint matches the actual room configuration.
 */
export function hintStage(w: World): string {
  const pr = w.progress, p = w.player, ch = activeChapter(w);
  const mode = (id: string) => w.ctrl.get(id)?.mode;
  switch (ch) {
    case 1: return p.room === 'court' ? 'c1.outside' : 'c1.hall';
    case 2:
      if (p.room === 'corA') return 'c2.corA';
      if (p.room === 'corB') return 'c2.corB';
      if (p.room === 'hall' && p.pos.y > 3) return 'c2.gallery';
      return 'c2.floor';
    case 3: {
      if (pr.completed[3]) return 'c3.done';
      if (p.room !== 'm3' && p.room !== 's3') return p.room === 'hall' && p.pos.y > 3 ? 'c3.toDoor' : 'c3.away';
      const b = w.boxes.get('box3')!;
      if (b.room === 'm3') return 'c3.boxMain';
      if (b.room === 's3') return side(b.pos.x) === 'pick' ? 'c3.boxPick' : 'c3.boxTarget';
      return 'c3.boxPick';
    }
    case 4: {
      if (pr.completed[4]) return 'c4.done';
      const b = w.boxes.get('box4')!, m = mode('knob4');
      if (b.room === 'st4') return m === 'storage' ? 'c4.fetch' : 'c4.needStorage';
      if (b.room === 'tg4') return 'c4.dock';
      return m === 'storage' ? 'c4.setTarget' : 'c4.carry';
    }
    case 5: {
      const a = mode('alpha'), be = mode('beta');
      if (w.latched.get('socket5')) {
        if (p.room === 'g5') return 'c5.done.G';
        if (p.room === 's5') return 'c5.done.S';
        if (p.room === 'p5') return be === 'exit' ? 'c5.done.Pgo' : 'c5.done.Pbeta';
        return a === 'relay' ? 'c5.done.Hgo' : 'c5.done.Halpha';
      }
      const b = w.boxes.get('box5')!;
      if (b.room === 's5') {
        if (side(b.pos.x) === 'target') return 'c5.dock';
        return a === 'pickup' ? 'c5.fetch' : 'c5.needPickup';
      }
      if (b.room === 'h5') return a === 'pickup' ? 'c5.setRelay' : 'c5.carryP';
      if (b.room === 'p5') return be === 'exit' ? 'c5.setSocket' : 'c5.carryS';
      if (b.room === 'g5') return 'c5.wrongG';
      return 'c5.lost';
    }
    default:
      if (pr.completed[6]) return 'c6.free';
      if (!pr.homeOperated) return 'c6.dial';
      return pr.cameHome ? 'c6.court' : 'c6.walk';
  }
}
