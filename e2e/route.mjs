// The ordinary-play route through all six chapters, expressed as bot
// actions. Shared by the headless test and the in-browser playthrough.

const SOCKET_Y = 0.95;

export async function chapter1(bot, { wanderBack = true } = {}) {
  await bot.goTo(0.5, 2.6);
  await bot.face(0, 1.5, -2.1);
  await bot.mark('ch1-house-from-courtyard');
  await bot.through('court.entry');
  await bot.goTo(0, 8.2);
  await bot.mark('ch1-inside-hall');
  if (wanderBack) {
    // Walk back out to the courtyard and in again: the fixed door is always two-way.
    await bot.through('hall.entry');
    await bot.goTo(0, 0.5);
    await bot.through('court.entry');
  }
  await bot.goTo(0, -7.6);
  await bot.waitFor((s) => s.completed[1], 'chapter 1 complete', 120);
}

export async function chapter2(bot) {
  await bot.through('hall.c2');
  await bot.goTo(0, -6);
  await bot.through('corA.out');
  await bot.goTo(4, 0);
  await bot.goTo(4, 5.8);
  await bot.through('corB.out');
  await bot.goTo(5.6, 1.6);
  await bot.goTo(5.6, -4);
  await bot.waitFor((s) => s.completed[2], 'chapter 2 complete', 120);
  await bot.face(-3, 0.5, 6);
  await bot.mark('ch2-gallery-looking-back');
  await bot.goTo(5.7, -8.6);
  await bot.through('hall.c3');
}

export async function chapter3(bot) {
  await bot.goTo(0, 1.6);
  await bot.face(0, 1.2, -4);
  await bot.mark('ch3-two-doors');
  await bot.goTo(-2.8, 2.6);
  await bot.through('m3.left');
  await bot.goTo(-2.3, -0.55);
  await bot.pickUp('box3');
  await bot.goTo(-3.4, 0);
  await bot.face(-8, 1.3, 0);
  await bot.idle(20);
  await bot.mark('ch3-box-across-threshold');
  await bot.through('s3.a');
  await bot.goTo(-2.8, -2.2);
  await bot.goTo(2.8, -2.2);
  await bot.through('m3.right');
  await bot.goTo(3.0, 0.7);
  await bot.dock('socket3', 2.2, SOCKET_Y, 1.4);
  await bot.waitFor((s) => s.completed[3] && s.gates.gate3 >= 1, 'gate3 open', 240);
  await bot.goTo(2.4, -1.2);
  await bot.through('s3.exit');
}

export async function chapter4(bot) {
  await bot.goTo(1.6, -2.8);
  await bot.turnDial('knob4', 1.6, 1.25, -3.93, 'storage');
  await bot.through('m4.door');
  await bot.goTo(0, -2.5);
  await bot.pickUp('box4');
  await bot.through('st4.door');
  await bot.goTo(2.9, -1.4);
  await bot.putDown(2.9, 0.95, -2.5);
  await bot.goTo(1.6, -2.8);
  await bot.turnDial('knob4', 1.6, 1.25, -3.93, 'target');
  await bot.goTo(2.9, -1.4);
  await bot.pickUp('box4');
  await bot.through('m4.door');
  await bot.goTo(-0.6, -2.5);
  await bot.dock('socket4', -1.5, SOCKET_Y, -3.2);
  await bot.waitFor((s) => s.completed[4] && s.gates.gate4 >= 1, 'gate4 open', 240);
  await bot.goTo(1.5, -4.2);
  await bot.through('tg4.exit');
}

export async function chapter5(bot) {
  // 1. Fetch the box from the display room's box side and bring it back to H.
  await bot.through('h5.a');
  await bot.goTo(-2.4, -0.7);
  await bot.pickUp('box5');
  await chapter5FromHolding(bot);
}

/** The rest of chapter 5 from the moment the player holds the box on the box side of the display room. */
export async function chapter5FromHolding(bot) {
  await bot.through('s5.a');
  // 2. Set it down, switch alpha to the relay room.
  await bot.goTo(2.9, -1.4);
  await bot.putDown(2.9, 0.95, -2.5);
  await bot.goTo(1.6, -2.8);
  await bot.face(0.9, 1.3, -3.93);
  await bot.mark('ch5-dial-before');
  await bot.turnDial('alpha', 1.6, 1.25, -3.93, 'relay');
  await bot.face(0.9, 1.3, -3.93);
  await bot.mark('ch5-dial-after');
  // 3. Carry it to P.
  await bot.goTo(2.9, -1.4);
  await bot.pickUp('box5');
  await bot.through('h5.a');
  // 4. Set it down, switch beta to the pedestal side.
  await bot.goTo(2.5, -1.3);
  await bot.putDown(2.5, 0.95, -2.4);
  await bot.goTo(2.5, -1.6);
  await bot.turnDial('beta', 3.43, 1.25, -1.6, 'socket');
  // 5. Carry it through P.b to the pedestal.
  await bot.goTo(2.5, -1.3);
  await bot.pickUp('box5');
  await bot.goTo(2.2, 0);
  await bot.through('p5.b');
  await bot.goTo(3.2, -0.9);
  await bot.dock('socket5', 2.2, SOCKET_Y, -1.5);
  await bot.waitFor((s) => s.gates.gate5 >= 1, 'gate5 open', 240);
  await chapter5AfterDock(bot);
}

/** From the pedestal side of the display room, with the box latched: back to P, switch, leave through G. */
export async function chapter5AfterDock(bot) {
  // 7. Walk back to P and switch beta to the exit.
  await bot.through('s5.b');
  await bot.goTo(2.5, -1.6);
  await bot.turnDial('beta', 3.43, 1.25, -1.6, 'exit');
  // 8. Through P.b to G and out past the open gate.
  await bot.goTo(2.2, 0);
  await bot.through('p5.b');
  await bot.goTo(0, -4.6);
  await bot.through('g5.exit');
  await bot.waitFor((s) => s.completed[5], 'chapter 5 complete', 60);
}

export async function chapter6(bot) {
  await bot.goTo(4.2, 6.5);
  await bot.goTo(-2.75, 6.6);
  await bot.goTo(-2.75, 8.8);
  await bot.turnDial('home', -2.75, 1.25, 9.93, 'home');
  await bot.goTo(-3.6, 7.6);
  await bot.face(-4, 1.3, 10);
  await bot.mark('ch6-home-door');
  await bot.through('hall.home');
  await bot.goTo(5.2, -3.6);
  await bot.waitFor((s) => s.completed[6], 'ending', 120);
}

export async function fullRoute(bot, log = () => {}) {
  const run = async (n, fn) => { log(`chapter ${n}`); await fn(bot); };
  await run(1, chapter1); await run(2, chapter2); await run(3, chapter3);
  await run(4, chapter4); await run(5, chapter5); await run(6, chapter6);
}
