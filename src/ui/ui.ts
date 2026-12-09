import type { Lang, SymbolId } from '../core/types';
import { symbolSvg } from '../render/symbols';
import { chapterLabel, hintsFor, t } from './i18n';

export interface Settings {
  lang: Lang; quality: 'auto' | 'balanced' | 'low'; volume: number; muted: boolean;
  sensitivity: number; invertY: boolean; lefty: boolean; reduceMotion: boolean;
}
export const defaultSettings = (): Settings => ({
  lang: 'en', quality: 'auto', volume: 0.7, muted: false, sensitivity: 1, invertY: false, lefty: false, reduceMotion: false,
});

export interface UIHandlers {
  start(): void; newGame(): void; resume(): void; pause(): void; interact(): void;
  resetChapter(): void; recallBox(): void; playChapter(n: number): void; restart(): void; toTitle(): void;
  setting<K extends keyof Settings>(key: K, value: Settings[K]): void;
  revealHint(stage: string, tier: number): void;
  fullscreen(): void;
}
export interface PromptInfo { text: string; symbol?: SymbolId; note?: boolean; active: boolean }
export interface PauseInfo { chapter: number; completed: boolean[]; canRecall: boolean; ended: boolean }

const ICON_PAUSE = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>';
const ICON_HINT = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 3a6.5 6.5 0 0 0-3.9 11.7c.6.5.9 1 .9 1.6V17h6v-.7c0-.6.3-1.1.9-1.6A6.5 6.5 0 0 0 12 3zM9.5 18.5h5V20a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1z"/></svg>';
const ICON_GEAR = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4zM13 15.2a3.2 3.2 0 1 1 0-6.4 3.2 3.2 0 0 1 0 6.4z" transform="translate(-1 0)"/></svg>';

const el = (html: string): HTMLElement => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild as HTMLElement; };

/** DOM interface. It reports intentions through handlers and never changes game state itself. */
export class UI {
  private lang: Lang;
  private menu!: HTMLElement; private hud!: HTMLElement; private layer!: HTMLElement;
  private prompt!: HTMLElement; private tut!: HTMLElement; private toastEl!: HTMLElement; private card!: HTMLElement;
  private chip!: HTMLElement; private cross!: HTMLElement; private act!: HTMLElement; private stick!: HTMLElement; private stickHint!: HTMLElement;
  private hints!: HTMLElement; private savedEl!: HTMLElement; private noticeEl: HTMLElement | null = null;
  private toastTimer = 0; private cardTimer = 0; private savedTimer = 0;
  private menuState = { hasSave: false };
  private overlay: { kind: 'pause' | 'settings' | 'chapters' | 'confirm' | 'end'; info?: PauseInfo; from?: 'menu' | 'pause' | 'end'; confirm?: { text: string; yes: () => void } } | null = null;
  private hintState: { stage: string; tier: number } | null = null;
  private lastPrompt = ''; private lastTut = ''; private lastChip = '';
  touch = false;

  constructor(private readonly root: HTMLElement, private settings: Settings, private readonly h: UIHandlers) {
    this.lang = settings.lang;
    this.build();
  }

  private tr(k: string): string { return t(this.lang, k); }

  private build(): void {
    this.root.innerHTML = '';
    this.root.className = (this.settings.lefty ? 'lefty ' : '') + (this.touch ? 'touch ' : '') + (this.settings.reduceMotion ? 'calm' : '');
    document.documentElement.lang = this.lang === 'zh' ? 'zh-Hant' : 'en';
    this.hud = el(`<div id="hud" class="hidden">
      <div id="cross"></div><div id="chip"></div>
      <div id="hudbtns"><button class="icon" id="b-hint" aria-label="${this.tr('hint')}">${ICON_HINT}</button><button class="icon" id="b-pause" aria-label="${this.tr('pause')}">${ICON_PAUSE}</button></div>
      <div id="card"><div class="n"></div><div class="t"></div></div>
      <div id="toast"></div><div id="tut" class="hidden"></div><div id="prompt" class="hidden"></div>
      <div id="stickhint" class="hidden"></div><div id="stick" class="hidden"><i></i></div>
      <button id="act" class="hidden">${this.tr('interact')}</button>
      <div id="hints" class="hidden"></div><div id="saved">${this.tr('saved')}</div>
    </div>`);
    this.menu = el(`<div id="menu" class="hidden"></div>`);
    this.layer = el(`<div id="layer"></div>`);
    this.root.append(this.hud, this.menu, this.layer);
    const q = (s: string) => this.hud.querySelector(s) as HTMLElement;
    this.prompt = q('#prompt'); this.tut = q('#tut'); this.toastEl = q('#toast'); this.card = q('#card'); this.chip = q('#chip');
    this.cross = q('#cross'); this.act = q('#act'); this.stick = q('#stick'); this.stickHint = q('#stickhint'); this.hints = q('#hints'); this.savedEl = q('#saved');
    q('#b-pause').addEventListener('click', () => this.h.pause());
    q('#b-hint').addEventListener('click', () => this.onHintButton());
    // The interact button handles its own pointer so the look area never swallows it.
    this.act.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.h.interact(); });
    this.lastPrompt = this.lastTut = this.lastChip = '';
    this.renderMenu();
    this.renderOverlay();
    this.renderHints();
    this.setTouch(this.touch);
  }

  setSettings(s: Settings): void {
    const rebuild = s.lang !== this.lang;
    this.settings = s; this.lang = s.lang;
    if (rebuild) {
      const hudHidden = this.hud.classList.contains('hidden'), menuHidden = this.menu.classList.contains('hidden');
      this.build();
      this.hud.classList.toggle('hidden', hudHidden); this.menu.classList.toggle('hidden', menuHidden);
    } else {
      this.root.classList.toggle('lefty', s.lefty); this.root.classList.toggle('calm', s.reduceMotion);
    }
  }

  setTouch(on: boolean): void {
    this.touch = on;
    this.root.classList.toggle('touch', on);
    this.act.classList.toggle('hidden', !on);
    this.stickHint.classList.toggle('hidden', !on);
  }

  moveStick(active: boolean, ox: number, oy: number, dx: number, dy: number): void {
    this.stick.classList.toggle('hidden', !active);
    this.stickHint.classList.toggle('hidden', active || !this.touch);
    if (!active) return;
    this.stick.style.left = ox + 'px'; this.stick.style.top = oy + 'px';
    (this.stick.firstElementChild as HTMLElement).style.transform = `translate(${dx}px, ${dy}px)`;
  }

  // ------------------------------------------------------------- title
  showMenu(hasSave: boolean): void {
    this.menuState = { hasSave };
    this.menu.classList.remove('hidden'); this.hud.classList.add('hidden');
    this.renderMenu();
  }
  hideMenu(): void { this.menu.classList.add('hidden'); }
  showHud(on: boolean): void { this.hud.classList.toggle('hidden', !on); }

  private renderMenu(): void {
    const s = this.menuState;
    this.menu.innerHTML = `
      <div class="top"><button class="btn" id="m-lang">${this.tr('language')}</button><button class="icon" id="m-set" aria-label="${this.tr('settings')}">${ICON_GEAR}</button></div>
      <div class="alt">${this.lang === 'zh' ? 'The Impossible House' : '不可能的房子'}</div>
      <h1>${this.tr('title')}</h1>
      <p class="sub">${this.tr('tagline')}</p>
      <div class="row">
        <button class="btn primary" id="m-start">${this.tr(s.hasSave ? 'continue' : 'start')}</button>
        ${s.hasSave ? `<button class="btn" id="m-new">${this.tr('newGame')}</button>` : ''}
      </div>`;
    const on = (id: string, fn: () => void) => this.menu.querySelector(id)?.addEventListener('click', fn);
    on('#m-start', () => this.h.start());
    on('#m-new', () => this.confirm(this.tr('restartConfirm'), () => this.h.newGame(), 'menu'));
    on('#m-lang', () => this.h.setting('lang', this.lang === 'en' ? 'zh' : 'en'));
    on('#m-set', () => { this.overlay = { kind: 'settings', from: 'menu' }; this.renderOverlay(); });
  }

  // --------------------------------------------------------------- HUD
  setChapter(n: number, title: string): void {
    const html = `<b>${chapterLabel(this.lang, n)}</b>${title}`;
    if (html !== this.lastChip) { this.lastChip = html; this.chip.innerHTML = html; }
  }

  setPrompt(p: PromptInfo | null, key: string): void {
    const sig = p ? `${p.text}|${p.symbol ?? ''}|${p.note ? 1 : 0}|${key}|${p.active}` : '';
    this.cross.classList.toggle('on', !!p && p.active);
    if (sig === this.lastPrompt) return;
    this.lastPrompt = sig;
    this.prompt.classList.toggle('hidden', !p);
    this.act.classList.toggle('on', !!p && p.active);
    this.act.textContent = p && p.active ? p.text.replace(/ →.*/, '') : this.tr('interact');
    if (!p) return;
    this.prompt.classList.toggle('note', !!p.note);
    this.prompt.innerHTML = (p.active && !p.note ? `<kbd>${key}</kbd>` : '') + `<span>${p.text}</span>` + (p.symbol ? symbolSvg(p.symbol) : '');
  }

  setTutorial(html: string | null): void {
    const v = html ?? '';
    if (v === this.lastTut) return;
    this.lastTut = v;
    this.tut.classList.toggle('hidden', !html);
    if (html) this.tut.innerHTML = html;
  }

  toast(text: string, ms = 2600): void {
    this.toastEl.textContent = text; this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), ms);
  }

  titleCard(n: number, title: string): void {
    (this.card.querySelector('.n') as HTMLElement).textContent = chapterLabel(this.lang, n);
    (this.card.querySelector('.t') as HTMLElement).textContent = title;
    this.card.classList.add('on');
    clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => this.card.classList.remove('on'), 3400);
  }

  flashSaved(): void {
    this.savedEl.classList.add('on');
    clearTimeout(this.savedTimer);
    this.savedTimer = window.setTimeout(() => this.savedEl.classList.remove('on'), 1400);
  }

  // -------------------------------------------------------------- hints
  /** Provide the current puzzle stage and how many tiers the player has revealed for it. */
  setHintContext(stage: string, tier: number): void {
    if (this.hintState && this.hintState.stage === stage && this.hintState.tier === tier) return;
    const open = !this.hints.classList.contains('hidden');
    this.hintState = { stage, tier };
    if (open) this.renderHints();
  }

  /** Hint key / button: open, then reveal one more tier per press, then close. */
  onHintButton(): void {
    const s = this.hintState; if (!s) return;
    const open = !this.hints.classList.contains('hidden');
    if (!open) { this.showHints(true); if (s.tier === 0) this.h.revealHint(s.stage, 1); else this.renderHints(); }
    else if (s.tier < 3) this.h.revealHint(s.stage, s.tier + 1);
    else this.showHints(false);
  }
  closeHints(): void { this.showHints(false); }
  /** While the hint panel is open it replaces the passing one-line messages, so nothing overlaps it. */
  private showHints(on: boolean): void { this.hints.classList.toggle('hidden', !on); this.hud.classList.toggle('hinting', on); }

  private renderHints(): void {
    const s = this.hintState; if (!s) return;
    const all = hintsFor(this.lang, s.stage), shown = all.slice(0, Math.max(1, s.tier));
    this.hints.innerHTML = `<h3>${this.tr('hints')}</h3><ol>${shown.map((x) => `<li>${x}</li>`).join('')}</ol>
      ${s.tier >= 3 ? `<p class="more">${this.tr('noMoreHints')}</p>` : ''}
      <div class="rowf">${s.tier < 3 ? `<button class="btn" id="h-more">${this.tr('nextHint')}</button>` : ''}<button class="btn quiet" id="h-close">${this.tr('close')}</button></div>`;
    this.hints.querySelector('#h-more')?.addEventListener('click', () => this.h.revealHint(s.stage, s.tier + 1));
    this.hints.querySelector('#h-close')?.addEventListener('click', () => this.closeHints());
  }

  // ----------------------------------------------------------- overlays
  openPause(info: PauseInfo): void { this.overlay = { kind: 'pause', info }; this.renderOverlay(); }
  openChapters(info: PauseInfo, from: 'pause' | 'end' = 'pause'): void { this.overlay = { kind: 'chapters', info, from }; this.renderOverlay(); }
  openEnd(info: PauseInfo): void { this.overlay = { kind: 'end', info }; this.renderOverlay(); }
  closeOverlay(): void { this.overlay = null; this.renderOverlay(); }
  get overlayOpen(): boolean { return this.overlay !== null; }

  private confirm(text: string, yes: () => void, from: 'menu' | 'pause' | 'end'): void {
    const prev = this.overlay;
    this.overlay = { kind: 'confirm', info: prev?.info, from, confirm: { text, yes } };
    this.renderOverlay();
  }

  private back(o: NonNullable<UI['overlay']>): void {
    if (o.from === 'menu') this.overlay = null;
    else if (o.from === 'end') this.overlay = { kind: 'end', info: o.info };
    else this.overlay = { kind: 'pause', info: o.info };
    this.renderOverlay();
  }

  private renderOverlay(): void {
    const o = this.overlay;
    this.layer.innerHTML = '';
    if (!o) return;
    const veil = el('<div class="veil"><div class="panel"></div></div>');
    const p = veil.firstElementChild as HTMLElement;
    const on = (id: string, fn: () => void) => p.querySelector(id)?.addEventListener('click', fn);
    const s = this.settings;
    if (o.kind === 'pause') {
      const i = o.info!;
      p.innerHTML = `<h2>${this.tr('paused')}</h2><div class="stack">
        <button class="btn primary" id="p-resume">${this.tr('resume')}</button>
        <button class="btn" id="p-hint">${this.tr('hint')}</button>
        <button class="btn" id="p-reset">${this.tr('resetChapter')}</button>
        ${i.canRecall ? `<button class="btn" id="p-recall">${this.tr('recallBox')}</button>` : ''}
        <div class="rowf"><button class="btn" id="p-chap">${this.tr('chapters')}</button><button class="btn" id="p-set">${this.tr('settings')}</button></div>
        <div class="rowf"><button class="btn quiet" id="p-title">${this.tr('toTitle')}</button><button class="btn quiet danger" id="p-restart">${this.tr('restart')}</button></div>
      </div>`;
      on('#p-resume', () => this.h.resume());
      on('#p-hint', () => { this.h.resume(); if (this.hints.classList.contains('hidden')) this.onHintButton(); });
      on('#p-reset', () => this.confirm(this.tr('resetConfirm'), () => this.h.resetChapter(), 'pause'));
      on('#p-recall', () => this.h.recallBox());
      on('#p-chap', () => { this.overlay = { kind: 'chapters', info: i, from: 'pause' }; this.renderOverlay(); });
      on('#p-set', () => { this.overlay = { kind: 'settings', info: i, from: 'pause' }; this.renderOverlay(); });
      on('#p-title', () => this.h.toTitle());
      on('#p-restart', () => this.confirm(this.tr('restartConfirm'), () => this.h.restart(), 'pause'));
    } else if (o.kind === 'settings') {
      const seg = (v: string, label: string) => `<button data-q="${v}" class="${s.quality === v ? 'on' : ''}">${label}</button>`;
      p.innerHTML = `<h2>${this.tr('settings')}</h2>
        <div class="field"><span>${this.tr('quality')}</span><div class="seg">${seg('auto', this.tr('qAuto'))}${seg('balanced', this.tr('qBalanced'))}${seg('low', this.tr('qLow'))}</div></div>
        <div class="field"><label for="s-vol">${this.tr('volume')}</label><input id="s-vol" type="range" min="0" max="1" step="0.05" value="${s.volume}"></div>
        <div class="field"><label for="s-mute">${this.tr('mute')}</label><input id="s-mute" type="checkbox" ${s.muted ? 'checked' : ''}></div>
        <div class="field"><label for="s-sens">${this.tr('sensitivity')}</label><input id="s-sens" type="range" min="0.4" max="2.2" step="0.1" value="${s.sensitivity}"></div>
        <div class="field"><label for="s-inv">${this.tr('invertY')}</label><input id="s-inv" type="checkbox" ${s.invertY ? 'checked' : ''}></div>
        <div class="field"><label for="s-left">${this.tr('lefty')}</label><input id="s-left" type="checkbox" ${s.lefty ? 'checked' : ''}></div>
        <div class="field"><label for="s-calm">${this.tr('reduceMotion')}</label><input id="s-calm" type="checkbox" ${s.reduceMotion ? 'checked' : ''}></div>
        <div class="stack" style="margin-top:10px">
          <div class="rowf"><button class="btn" id="s-lang">${this.tr('language')}</button>${document.fullscreenEnabled ? `<button class="btn" id="s-full">${this.tr('fullscreen')}</button>` : ''}</div>
          <button class="btn primary" id="s-back">${this.tr('back')}</button>
        </div>`;
      p.querySelectorAll<HTMLElement>('[data-q]').forEach((b) => b.addEventListener('click', () => { this.h.setting('quality', b.dataset.q as Settings['quality']); this.renderOverlay(); }));
      const inp = (id: string) => p.querySelector(id) as HTMLInputElement;
      inp('#s-vol').addEventListener('input', () => this.h.setting('volume', Number(inp('#s-vol').value)));
      inp('#s-mute').addEventListener('change', () => this.h.setting('muted', inp('#s-mute').checked));
      inp('#s-sens').addEventListener('input', () => this.h.setting('sensitivity', Number(inp('#s-sens').value)));
      inp('#s-inv').addEventListener('change', () => this.h.setting('invertY', inp('#s-inv').checked));
      inp('#s-left').addEventListener('change', () => this.h.setting('lefty', inp('#s-left').checked));
      inp('#s-calm').addEventListener('change', () => this.h.setting('reduceMotion', inp('#s-calm').checked));
      on('#s-lang', () => this.h.setting('lang', this.lang === 'en' ? 'zh' : 'en'));
      on('#s-full', () => this.h.fullscreen());
      on('#s-back', () => this.back(o));
    } else if (o.kind === 'chapters') {
      const i = o.info!;
      const rows = [1, 2, 3, 4, 5, 6].map((n) => {
        const reached = n === 1 || i.completed[n - 1] || i.completed[n], done = i.completed[n];
        return `<div class="chap ${done ? 'done' : ''} ${reached ? '' : 'locked'}"><div class="num">${n}</div>
          <div class="name">${this.tr('ch' + n)}<small>${done ? this.tr('done') : reached ? '' : this.tr('locked')}</small></div>
          ${reached ? `<button class="btn" data-ch="${n}">${this.tr('replay')}</button>` : ''}</div>`;
      }).join('');
      p.innerHTML = `<h2>${this.tr('chapters')}</h2>${rows}<div class="stack" style="margin-top:14px"><button class="btn primary" id="c-back">${this.tr('back')}</button></div>`;
      p.querySelectorAll<HTMLElement>('[data-ch]').forEach((b) => b.addEventListener('click', () => this.h.playChapter(Number(b.dataset.ch))));
      on('#c-back', () => this.back(o));
    } else if (o.kind === 'confirm') {
      p.innerHTML = `<p style="font-size:17px;color:var(--ink);margin:8px 0 18px">${o.confirm!.text}</p>
        <div class="rowf"><button class="btn" id="k-no">${this.tr('no')}</button><button class="btn primary" id="k-yes">${this.tr('yes')}</button></div>`;
      on('#k-no', () => this.back(o));
      on('#k-yes', () => { const y = o.confirm!.yes; this.overlay = null; this.renderOverlay(); y(); });
    } else {
      const i = o.info!;
      veil.id = 'end';
      p.innerHTML = `${symbolSvg('home', 'mark')}<h2>${this.tr('endTitle')}</h2><p>${this.tr('endBody')}</p><div class="stack">
        <button class="btn primary" id="e-go">${this.tr('endExplore')}</button>
        <button class="btn" id="e-chap">${this.tr('endChapters')}</button>
        <button class="btn quiet danger" id="e-restart">${this.tr('endRestart')}</button></div>`;
      on('#e-go', () => this.h.resume());
      on('#e-chap', () => { this.overlay = { kind: 'chapters', info: i, from: 'end' }; this.renderOverlay(); });
      on('#e-restart', () => this.confirm(this.tr('restartConfirm'), () => this.h.restart(), 'end'));
    }
    this.layer.append(veil);
  }

  // ------------------------------------------------------------- notice
  notice(text: string, action?: { label: string; run: () => void }): void {
    this.noticeEl?.remove();
    const n = el(`<div id="notice"><span></span>${action ? `<button class="btn" id="n-act">${action.label}</button>` : ''}<button class="btn quiet" id="n-x" style="color:#fff6e2">✕</button></div>`);
    (n.firstElementChild as HTMLElement).textContent = text;
    n.querySelector('#n-act')?.addEventListener('click', () => action!.run());
    n.querySelector('#n-x')!.addEventListener('click', () => { n.remove(); this.noticeEl = null; });
    this.root.append(n); this.noticeEl = n;
  }
}
