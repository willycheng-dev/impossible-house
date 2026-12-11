import './ui/styles.css';
import { GameAudio } from './audio/audio';
import { recoverBox } from './core/carry';
import { activeChapter, hintStage } from './core/chapters';
import { FixedClock } from './core/clock';
import { HALF_PI } from './core/math';
import { nextMode } from './core/routing';
import { type SaveData, parseSave, restore, restoreSalvaged } from './core/save';
import { Sim } from './core/sim';
import type { GameEvent, Lang } from './core/types';
import { World } from './core/world';
import { installBridge } from './diag/bridge';
import { Diagnostics } from './diag/diag';
import { Input } from './input/input';
import { buildWorldDef } from './levels';
import { GameView } from './render/view';
import { t } from './ui/i18n';
import { type PromptInfo, type Settings, UI, defaultSettings } from './ui/ui';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';

type Screen = 'menu' | 'playing' | 'paused' | 'end';
const params = new URLSearchParams(location.search);
const DEV_TOOLS = import.meta.env.DEV || params.has('bridge');
/** Test runs use their own storage slot so they can never touch a player's real save. */
const PROFILE = DEV_TOOLS && params.get('profile') ? '.' + params.get('profile')!.replace(/[^\w-]/g, '') : '';
const SAVE_KEY = 'impossible-house.save.v1' + PROFILE;
const SETTINGS_KEY = 'impossible-house.settings.v1' + PROFILE;

class App {
  readonly world = new World(buildWorldDef());
  readonly sim = new Sim(this.world, BUILD);
  readonly canvas = document.getElementById('view') as HTMLCanvasElement;
  readonly view: GameView;
  readonly input: Input;
  readonly audio = new GameAudio();
  readonly ui: UI;
  readonly diag: Diagnostics;
  settings: Settings = defaultSettings();
  screen: Screen = 'menu';
  frameTimes: number[] = [];
  private readonly clock = new FixedClock();
  private last = 0;
  private storageOk = true;
  private warnedStorage = false;
  private hasSave = false;
  private pendingSave: SaveData | null = null;
  private menuT = 0;
  private carryTip = 0;
  private rotateTipShown = false;

  constructor() {
    this.loadSettings();
    this.view = new GameView(this.canvas, this.world, this.settings.quality === 'low');
    this.input = new Input(this.canvas);
    this.ui = new UI(document.getElementById('ui')!, this.settings, {
      start: () => this.start(),
      newGame: () => { this.eraseSave(); this.world.resetAll(); this.sim.checkpoint = null; this.pendingSave = null; this.hasSave = false; this.start(); },
      resume: () => this.resume(),
      pause: () => this.pause(),
      interact: () => this.input.pressInteract(),
      resetChapter: () => { this.world.resetChapter(activeChapter(this.world)); this.afterJump(); },
      recallBox: () => { const id = this.recallable(); if (id) { recoverBox(this.world, id); this.ui.toast(this.tr('boxBack')); } this.resume(); },
      playChapter: (n) => { this.world.resetChapter(n); this.afterJump(); },
      restart: () => { this.eraseSave(); this.world.resetAll(); this.sim.checkpoint = null; this.hasSave = false; this.afterJump(); },
      toTitle: () => this.toTitle(),
      setting: (k, v) => this.setSetting(k, v),
      revealHint: (stage, tier) => { this.world.progress.hintTier[stage] = Math.max(this.world.progress.hintTier[stage] ?? 0, Math.min(3, tier)); this.world.dirty = true; },
      fullscreen: () => { const d = document; if (d.fullscreenElement) void d.exitFullscreen(); else void d.documentElement.requestFullscreen?.().catch(() => {}); },
    });
    this.diag = new Diagnostics(this.world, this.view, document.getElementById('ui')!);

    this.input.onTouchMode = (on) => this.ui.setTouch(on);
    this.input.onStick = (a, ox, oy, dx, dy) => this.ui.moveStick(a, ox, oy, dx, dy);
    this.input.onPauseRequest = () => { if (this.screen === 'playing') this.pause(); else if (this.screen === 'paused') this.resume(); };
    this.input.onHintRequest = () => this.ui.onHintButton();
    this.input.onLockChange = (locked) => { if (!locked && this.screen === 'playing' && !this.input.touchMode && this.wasLocked) this.pause(); this.wasLocked = locked; };
    this.sim.onCheckpoint = (d) => this.persist(d);

    window.addEventListener('resize', () => this.view.resize());
    window.visualViewport?.addEventListener('resize', () => this.view.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.view.resize(), 250));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (this.screen === 'playing') this.pause(); this.audio.suspend(); }
      else { this.last = performance.now(); this.clock.reset(); if (this.screen === 'playing') this.audio.resume(); }
    });
    window.addEventListener('pagehide', () => { if (this.sim.checkpoint) this.persist(this.sim.checkpoint); });
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (this.screen === 'playing') this.pause();
      this.ui.notice(this.tr('ctxLost'), { label: this.tr('reload'), run: () => location.reload() });
    });
    this.canvas.addEventListener('webglcontextrestored', () => location.reload());
    if (DEV_TOOLS) {
      window.addEventListener('keydown', (e) => { if (e.code === 'F3') { e.preventDefault(); this.diag.toggle(); } });
      installBridge({ world: this.world, view: this.view, input: this.input, frameTimes: this.frameTimes, build: BUILD, screen: () => this.screen });
      if (params.has('diag')) this.diag.toggle(true);
    }

    this.applySettings();
    this.loadSave();
    if (DEV_TOOLS && params.has('lab')) {
      // Calibration rooms for portal verification; never reachable in normal play.
      this.world.player = this.world.freshPlayer({ room: 'labA', pos: { x: 0, y: 0, z: 1.5 }, yaw: 0 });
      this.pendingSave = null; this.storageOk = false; this.warnedStorage = true;
    }
    this.ui.showMenu(this.hasSave);
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  private wasLocked = false;
  private tr(k: string): string { return t(this.settings.lang, k); }

  // ----------------------------------------------------------- settings
  private loadSettings(): void {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const s = JSON.parse(raw) as Partial<Settings>, d = defaultSettings();
        this.settings = {
          lang: s.lang === 'zh' ? 'zh' : 'en',
          quality: s.quality === 'low' || s.quality === 'balanced' ? s.quality : 'auto',
          volume: typeof s.volume === 'number' ? Math.min(1, Math.max(0, s.volume)) : d.volume,
          muted: !!s.muted,
          sensitivity: typeof s.sensitivity === 'number' ? Math.min(2.2, Math.max(0.4, s.sensitivity)) : d.sensitivity,
          invertY: !!s.invertY, lefty: !!s.lefty, reduceMotion: !!s.reduceMotion,
        };
      }
    } catch { this.storageOk = false; }
  }

  private setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void {
    this.settings = { ...this.settings, [k]: v };
    this.applySettings(k);
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); } catch { this.storageFailed(); }
  }

  /** Apply settings live. Nothing here resets progress or rebuilds the world. */
  private applySettings(changed?: keyof Settings): void {
    const s = this.settings;
    this.input.settings = { sensitivity: s.sensitivity, invertY: s.invertY, lefty: s.lefty };
    this.audio.volume = s.volume; this.audio.muted = s.muted; this.audio.apply();
    this.view.props.lang = s.lang;
    this.ui?.setSettings(s);
    if (!changed || changed === 'quality') this.view.setQuality(s.quality);
    if (changed === 'lang' && this.screen !== 'menu') this.refreshHud(true);
  }

  // --------------------------------------------------------------- save
  private storageFailed(): void {
    this.storageOk = false;
    if (!this.warnedStorage) { this.warnedStorage = true; this.ui.notice(this.tr('saveFail')); }
  }

  private persist(d: SaveData): void {
    if (!this.storageOk) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(d)); this.hasSave = true; if (this.screen === 'playing') this.ui.flashSaved(); }
    catch { this.storageFailed(); }
  }

  private eraseSave(): void { try { localStorage.removeItem(SAVE_KEY); } catch { /* nothing to erase */ } }

  private loadSave(): void {
    let raw: string | null = null;
    try { raw = localStorage.getItem(SAVE_KEY); } catch { this.storageOk = false; }
    const res = parseSave(raw, this.world);
    if (res.ok) { this.pendingSave = res.data; this.hasSave = true; return; }
    if (res.reason === 'empty') return;
    // Damaged or outdated save: keep what can be trusted (finished chapters) and say so plainly.
    if (res.salvaged && res.salvaged.some(Boolean)) { restoreSalvaged(this.world, res.salvaged); this.hasSave = true; }
    else this.eraseSave();
    this.ui.notice(this.tr(res.reason === 'incompatible' ? 'saveOld' : 'saveCorrupt'));
  }

  // ------------------------------------------------------------- screens
  private start(): void {
    this.audio.init();
    if (this.pendingSave) { restore(this.world, this.pendingSave); this.sim.checkpoint = this.pendingSave; this.pendingSave = null; }
    this.sim.syncChapter(this.hasSave && this.world.tick === 0 && this.sim.checkpoint !== null);
    this.ui.hideMenu();
    this.enterPlay();
    if (this.world.progress.completed[6]) this.ui.toast(this.tr('ch6'));
  }

  private enterPlay(): void {
    this.screen = 'playing';
    this.ui.closeOverlay(); this.ui.showHud(true);
    this.input.clear(); this.input.enabled = true;
    this.input.requestLock();
    this.audio.resume();
    this.clock.reset(); this.last = performance.now();
    this.refreshHud(true);
  }

  private pause(): void {
    if (this.screen !== 'playing') return;
    this.screen = 'paused';
    this.input.enabled = false; this.input.clear(); this.input.exitLock();
    this.ui.closeHints();
    this.ui.openPause(this.pauseInfo());
  }

  private resume(): void { if (this.screen === 'paused' || this.screen === 'end') this.enterPlay(); }

  private toTitle(): void {
    if (this.sim.checkpoint) this.persist(this.sim.checkpoint);
    this.screen = 'menu';
    this.input.enabled = false; this.input.clear(); this.input.exitLock();
    this.ui.closeOverlay();
    this.pendingSave = this.sim.checkpoint;
    this.ui.showMenu(this.hasSave || this.sim.checkpoint !== null);
  }

  /** After a chapter reset / chapter select / restart: fresh hold state, new checkpoint, back to play. */
  private afterJump(): void {
    this.sim.syncChapter(false);
    this.world.dirty = true;
    this.enterPlay();
  }

  private pauseInfo() {
    return { chapter: activeChapter(this.world), completed: [...this.world.progress.completed], canRecall: this.recallable() !== null, ended: this.world.progress.completed[6]! };
  }

  /** The current chapter's box, if it exists and is not already locked into its pedestal. */
  private recallable(): string | null {
    const ch = activeChapter(this.world);
    for (const d of this.world.carryDefs.values()) {
      if (d.chapter !== ch) continue;
      const b = this.world.boxes.get(d.id)!;
      if (b.phase !== 'latched' && b.phase !== 'recovering') return d.id;
    }
    return null;
  }

  // ---------------------------------------------------------------- HUD
  private modeLabel(ctrl: string, mode: string): { text: string; symbol: PromptInfo['symbol'] } {
    const m = this.world.controllers.get(ctrl)!.modes.find((x) => x.id === mode)!;
    return { text: m.label[this.settings.lang], symbol: m.symbol };
  }

  private refreshHud(force = false): void {
    const w = this.world, lang: Lang = this.settings.lang, f = w.focus;
    const ch = activeChapter(w);
    this.ui.setChapter(ch, w.def.chapters.find((c) => c.n === ch)!.title[lang]);
    let p: PromptInfo | null = null;
    if (f.kind === 'pickup') p = { text: this.tr('pickup'), active: true };
    else if (f.kind === 'dock') p = { text: this.tr('place'), active: true };
    else if (f.kind === 'drop') {
      if (f.knob) p = { text: this.tr('handsFull'), active: f.valid, note: true };
      else if (!f.valid) p = { text: this.tr('cantDrop'), active: false, note: true };
      else p = { text: this.tr('putdown'), active: true };
    } else if (f.kind === 'knob') {
      if (f.locked) p = { text: this.tr('dialLocked'), active: false, note: true };
      else { const m = this.modeLabel(f.id, f.next); p = { text: `${this.tr('turnTo')} ${m.text}`, symbol: m.symbol, active: true }; }
    }
    this.ui.setPrompt(p, 'E');
    const stage = hintStage(w);
    this.ui.setHintContext(stage, w.progress.hintTier[stage] ?? 0);

    // Contextual teaching: one line at a time, gone as soon as the player has done the thing.
    const tu = w.progress.tutorial, touch = this.input.touchMode;
    let tut: string | null = null;
    if (!w.progress.completed[1]) {
      if (!tu.looked) tut = this.tr(touch ? 'tutLookTouch' : this.input.pointerLocked ? 'tutLook' : 'tutLookDrag');
      else if (!tu.moved) tut = this.tr(touch ? 'tutMoveTouch' : 'tutMove');
      else if (!tu.crossed && w.player.room === 'court' && w.player.pos.z < 1.5 && w.player.pos.z > -2.2 && Math.abs(w.player.pos.x) < 2.5) tut = this.tr('tutDoor');
    }
    if (w.player.held && this.carryTip > 0) tut = this.tr('tutCarry');
    this.ui.setTutorial(tut);
    if (touch && !this.rotateTipShown && window.innerHeight > window.innerWidth * 1.15 && tu.moved) { this.rotateTipShown = true; this.ui.toast(this.tr('rotate'), 4200); }
    void force;
  }

  private onEvent(e: GameEvent): void {
    this.audio.handle(e);
    const w = this.world, lang = this.settings.lang;
    switch (e.type) {
      case 'chapterStart': this.ui.titleCard(e.n, w.def.chapters.find((c) => c.n === e.n)!.title[lang]); this.ui.closeHints(); break;
      case 'chapterDone': if (e.n !== 6) this.ui.toast(`${this.tr('chapterDone')} · ${this.tr('ch' + e.n)}`, 3200); break;
      case 'latch': this.ui.toast(this.tr('pedestalLocked'), 3600); break;
      case 'knobSwitched': { const m = this.modeLabel(e.id, e.mode); if (e.mode !== 'closed') this.ui.toast(`${this.tr('routeChanged')} ${m.text}`); break; }
      case 'knobBlocked': this.ui.toast(this.tr(e.reason === 'threshold' ? 'doorBusy' : e.reason === 'hands' ? 'handsFull' : 'dialLocked')); break;
      case 'dropBlocked': this.ui.toast(this.tr('cantDrop'), 1600); break;
      case 'recover': this.ui.toast(this.tr('boxBack')); break;
      case 'pickup': if (!this.carryTipSeen) { this.carryTipSeen = true; this.carryTip = 4; } break;
      case 'portal': this.audio.setRoom(w.player.room); break;
      case 'ending': this.endTimer = 1.6; break;
      default: break;
    }
  }
  private carryTipSeen = false;
  private endTimer = 0;

  private showEnd(): void {
    this.screen = 'end';
    this.world.progress.endingSeen = true; this.world.dirty = true;
    this.input.enabled = false; this.input.clear(); this.input.exitLock();
    this.ui.openEnd(this.pauseInfo());
  }

  // --------------------------------------------------------------- loop
  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const dtMs = now - this.last;
    this.last = now;
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));      // never simulate a long pause in one go
    if (this.screen === 'playing') {
      const steps = this.clock.advance(dt);
      for (let i = 0; i < steps; i++) {
        const events = this.sim.step(this.input.consume());
        for (const e of events) this.onEvent(e);
      }
      if (steps > 0) this.refreshHud();
      if (this.carryTip > 0) this.carryTip -= dt;
      if (this.endTimer > 0) { this.endTimer -= dt; if (this.endTimer <= 0) this.showEnd(); }
      const look = this.input.pendingLook();
      this.view.render(this.clock.alpha, look.x, look.y, now / 1000);
    } else if (this.screen === 'menu') {
      // Title backdrop: the real courtyard, the real house, the real hall through its door.
      this.menuT += this.settings.reduceMotion ? 0 : dt;
      const p = this.world.player, saved = { room: p.room, pos: p.pos, prevPos: p.prevPos, yaw: p.yaw, pitch: p.pitch, eyeLag: p.eyeLag };
      const sway = Math.sin(this.menuT * 0.22);
      const narrow = window.innerWidth < window.innerHeight;
      const pos = { x: (narrow ? 0.6 : 2.3) + sway * 0.5, y: 0.012, z: narrow ? 6.6 : 4.6 };
      p.room = 'court'; p.pos = pos; p.prevPos = pos; p.eyeLag = 0;
      p.yaw = Math.atan2(pos.x - (narrow ? 0 : 0.5), pos.z + 2.1); p.pitch = narrow ? 0.12 : 0.03;
      this.view.render(1, 0, 0, now / 1000);
      Object.assign(p, saved);
    } else {
      this.view.render(1, 0, 0, now / 1000);
    }
    if (this.screen === 'playing') {
      this.view.feedFrameTime(dtMs, now);
      this.frameTimes.push(dtMs); if (this.frameTimes.length > 3000) this.frameTimes.shift();
    }
    this.diag.frame(dtMs);
  };
}

function boot(): void {
  const bootEl = document.getElementById('boot')!, text = document.getElementById('boot-text')!;
  const lang: Lang = (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}').lang === 'zh' ? 'zh' : 'en'; } catch { return 'en'; } })();
  const fail = (key: string, detail?: unknown) => {
    if (detail) console.error(detail);
    text.textContent = t(lang, key);
    if (key !== 'noWebgl' && !bootEl.querySelector('button')) {
      const b = document.createElement('button'); b.textContent = t(lang, 'retry'); b.onclick = () => location.reload();
      text.parentElement!.append(b);
    }
  };
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) { fail('noWebgl'); return; }
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  try {
    const app = new App();
    // The writable handle exists on the development server only; a production build never exposes it.
    if (import.meta.env.DEV) (window as unknown as { __app: App }).__app = app;
    // Hold the title screen back until the opening scene has its materials and models (bounded wait).
    const base = text.textContent ?? '';
    const a = app.view.assets;
    a.onProgress = () => {
      if (!bootEl.isConnected) return;
      const p = a.progress, pct = p.total ? Math.round(((p.done + p.failed) / p.total) * 100) : 0;
      text.textContent = `${base} ${pct}%`;
    };
    const timeout = new Promise<void>((res) => setTimeout(res, 45000));
    void Promise.race([app.view.ready, timeout]).then(() => bootEl.remove());
  } catch (e) { fail('loadFail', e); }
}
void HALF_PI; void nextMode;
boot();
