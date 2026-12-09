import { describe, expect, it } from 'vitest';
import { hintStage } from '../src/core/chapters';
import { buildWorldDef } from '../src/levels';
import { DICTS, HINTS, hintsFor, t } from '../src/ui/i18n';
// @ts-expect-error plain ESM helper shared with the browser e2e scripts
import { fullRoute } from '../e2e/route.mjs';
import { makeBot } from './helpers';
import mainSrc from '../src/main.ts?raw';
import uiSrc from '../src/ui/ui.ts?raw';
import chaptersSrc from '../src/core/chapters.ts?raw';

describe('two complete languages', () => {
  it('English and Traditional Chinese have exactly the same interface strings, none empty', () => {
    expect(Object.keys(DICTS.zh).sort()).toEqual(Object.keys(DICTS.en).sort());
    for (const lang of ['en', 'zh'] as const) for (const [k, v] of Object.entries(DICTS[lang])) expect(v.trim().length, `${lang}.${k}`).toBeGreaterThan(0);
    // The Chinese set really is Chinese (apart from the language button, which names the other language).
    for (const [k, v] of Object.entries(DICTS.zh)) if (k !== 'language') expect(/[一-鿿]/.test(v), `zh.${k} = ${v}`).toBe(true);
    // Traditional, not Simplified: a few characters that differ between the two must not appear in simplified form.
    const all = Object.values(DICTS.zh).join('') + Object.values(HINTS.zh).flat().join('');
    expect(/[门这个进关过来时边对后开间们会还没为]/.test(all.replace(/[個後開間們會還沒為對邊時來過關進這門]/g, ''))).toBe(false);
  });

  it('every interface key used in the code exists', () => {
    const src = mainSrc + '\n' + uiSrc;
    const used = new Set([...src.matchAll(/\btr\('([A-Za-z0-9]+)'\)/g)].map((m) => m[1]!));
    expect(used.size).toBeGreaterThan(50);
    for (const k of used) { expect(DICTS.en[k], `en.${k}`).toBeTruthy(); expect(DICTS.zh[k], `zh.${k}`).toBeTruthy(); }
    expect(t('zh', 'no-such-key')).toBe('no-such-key');
  });

  it('every hint stage the game can report has three tiers in both languages, and no hint is orphaned', () => {
    const code = chaptersSrc;
    const stages = new Set([...code.matchAll(/'(c[1-6]\.[A-Za-z.]+)'/g)].map((m) => m[1]!));
    expect(stages.size).toBeGreaterThan(30);
    for (const s of stages) for (const lang of ['en', 'zh'] as const) {
      const h = HINTS[lang][s];
      expect(h, `${lang} hints for ${s}`).toBeDefined();
      expect(h).toHaveLength(3);
      for (const line of h!) expect(line.trim().length, `${lang} ${s}: ${line}`).toBeGreaterThan(lang === 'zh' ? 4 : 12);
      expect(new Set(h).size).toBe(3);
    }
    expect(Object.keys(HINTS.en).sort()).toEqual([...stages].sort());
    expect(Object.keys(HINTS.zh).sort()).toEqual([...stages].sort());
    expect(hintsFor('en', 'unknown.stage')).toHaveLength(3);
  });

  it('the hint stage follows the player through the whole game and always has text', async () => {
    const { d, bot } = makeBot();
    const seen: string[] = [];
    const step = d.step.bind(d);
    d.step = (inp) => { step(inp); const s = hintStage(d.world); if (seen[seen.length - 1] !== s) seen.push(s); };
    await fullRoute(bot);
    for (const s of seen) { expect(HINTS.en[s], s).toBeDefined(); expect(HINTS.zh[s], s).toBeDefined(); }
    // The standard route passes through each chapter's stages in order.
    const first = (k: string) => seen.indexOf(k);
    for (const [a, b] of [['c1.outside', 'c1.hall'], ['c1.hall', 'c2.floor'], ['c2.corA', 'c2.corB'], ['c2.corB', 'c2.gallery'], ['c3.boxPick', 'c3.done'],
      ['c4.needStorage', 'c4.fetch'], ['c4.fetch', 'c4.setTarget'], ['c4.setTarget', 'c4.carry'], ['c4.dock', 'c4.done'],
      ['c5.fetch', 'c5.setRelay'], ['c5.setRelay', 'c5.carryP'], ['c5.setSocket', 'c5.carryS'], ['c5.dock', 'c5.done.S'], ['c6.dial', 'c6.walk'], ['c6.walk', 'c6.court']] as const) {
      expect(first(a), `${a} seen`).toBeGreaterThanOrEqual(0);
      expect(first(b), `${b} after ${a}`).toBeGreaterThan(first(a));
    }
    expect(seen[seen.length - 1]).toBe('c6.free');
  }, 60000);

  it('every door sign, dial setting and chapter title is written in both languages', () => {
    const def = buildWorldDef();
    const both = (l: { en: string; zh: string }, what: string) => { expect(l.en.trim().length, what).toBeGreaterThan(0); expect(/[一-鿿]/.test(l.zh), what + ' zh').toBe(true); };
    for (const e of def.endpoints) if (!e.room.startsWith('lab')) both(e.label, e.id);       // calibration rooms are developer-only
    for (const c of def.controllers) for (const m of c.modes) both(m.label, `${c.id}.${m.id}`);
    for (const c of def.chapters) both(c.title, `chapter ${c.n}`);
    expect(def.chapters.map((c) => c.title.en)).toEqual(['Larger Within', 'A Different Return', 'The Same Room', 'One Door, Two Destinations', 'Fold a Path', 'Home Again']);
    expect(def.chapters.map((c) => c.title.zh)).toEqual(['門內之外', '右轉之後', '同一個房間', '門的記憶', '折出一條路', '回到小屋']);
  });
});
