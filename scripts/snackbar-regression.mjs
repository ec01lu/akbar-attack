// Regression: the secret ALLAHU SNACKBAR (J, J, J in gameplay).
// Covers the keybind (grant, menus, pause, 1.5 s window, wrong keys, all three
// operations), unlimited ammo and the HUD infinity glyph, one-shot kills, the
// pooled explosion, the rate-limited ALLAHU AKBAR voice, the bundled Osama bin
// Laden inlay, iron-sight alignment, save/load safety and the draw-call/heap
// budget. Also the bomb blast of a kill: every layer (flash, fireball, ground
// shockwave, smoke column, sparks, debris, scorch, light) spawns, the pool cap
// holds, the splash kills neighbours and flings bodies, the player and squad
// are never hurt, shake falls off with distance and nothing leaks over 30
// kills. Plus: the built game starts all three operations with zero console
// errors and the secret never appears in a menu.
//
// Needs a running build and Google Chrome. Start one first, e.g.:
//   npm run preview -- --port 24120
//   GAME_URL=http://localhost:24120 node scripts/snackbar-regression.mjs
// Exit code 0 means every assertion passed with zero console errors.
import { chromium } from 'playwright';

const URL = process.env.GAME_URL || 'http://localhost:4173';
const errors = [];
const results = [];
const assert = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''}`);
};

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--js-flags=--expose-gc', '--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200));
});
page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url()));

// Playwright resolves playwright from the project; this script is run from the
// repository root like every other scripts/*.mjs file.
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.game && window.game.state !== 'loading', null, { timeout: 120000 });

const wait = (ms) => page.waitForTimeout(ms);
const start = async (id) => {
  await page.evaluate(async (level) => {
    const g = window.game;
    g.debug.startLevel(level);
    for (let i = 0; i < 800 && g.state !== 'playing'; i++) await new Promise((r) => setTimeout(r, 50));
  }, id);
  await wait(1200);
};
const typeJ = async (n = 3, gap = 260) => {
  for (let i = 0; i < n; i++) {
    await page.keyboard.press('j');
    if (i < n - 1) await wait(gap);
  }
};
const state = () => page.evaluate(() => window.game.debug.state());

// ---- A. Menus: the code is inert outside live gameplay ----------------------
await wait(600);
await typeJ(3, 200);
await wait(700);
let s = await state();
assert('J J J in the main menu does not unlock', !s.snackbarUnlocked && !s.snackbar, { unlocked: s.snackbarUnlocked, held: s.snackbar });

// ---- B. Gameplay: J J J unlocks, equips and toasts --------------------------
await start('blackout');
await typeJ(3);
await wait(1000);
s = await state();
const toast = await page.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent));
assert('J J J unlocks the secret in gameplay', s.snackbarUnlocked && s.snackbar && s.weaponId === 'snackbar', { unlocked: s.snackbarUnlocked, held: s.snackbar, weapon: s.weaponId });
assert('unlock toast is shown', toast.includes('ALLAHU SNACKBAR UNLOCKED'), toast);

// ---- C. The 1.5 s window really expires -------------------------------------
await start('blackout');
await typeJ(1, 0);
await wait(1750);
await typeJ(2);
await wait(800);
s = await state();
assert('a 1.7 s gap breaks the code', !s.snackbarUnlocked && !s.snackbar, { unlocked: s.snackbarUnlocked });

// ---- D. A wrong key resets the sequence -------------------------------------
await start('blackout');
for (const k of ['j', 'u', 'n', 'k']) {
  await page.keyboard.press(k);
  await wait(240);
}
await wait(800);
s = await state();
assert('J U N K does not unlock', !s.snackbarUnlocked && !s.snackbar, { unlocked: s.snackbarUnlocked });

// Any non-J key resets the sequence, not just U/N/K.
await start('blackout');
for (const k of ['j', 'a', 'j', 'b', 'j']) {
  await page.keyboard.press(k);
  await wait(240);
}
await wait(800);
s = await state();
assert('J A J B J does not unlock', !s.snackbarUnlocked && !s.snackbar, { unlocked: s.snackbarUnlocked });

// ---- E. Paused gameplay ignores the code ------------------------------------
await start('blackout');
await page.evaluate(() => window.game.pause());
await typeJ(3, 200);
await wait(600);
s = await state();
assert('J J J while paused does not unlock', !s.snackbarUnlocked && !s.snackbar, { paused: s.paused, unlocked: s.snackbarUnlocked });
await page.evaluate(() => window.game.resume());
await wait(400);

// ---- F. All three operations -----------------------------------------------
for (const op of ['kilo', 'blackout', 'laststand']) {
  await start(op);
  await typeJ(3);
  await wait(900);
  s = await state();
  assert(`J J J equips the secret in ${op}`, s.snackbar && s.weaponId === 'snackbar' && s.level === op, { weapon: s.weaponId, level: s.level });
}

// ---- G. Unlimited ammo and the HUD glyph ------------------------------------
const ammo = await page.evaluate(async () => {
  const g = window.game;
  const w = g.arsenal.current;
  g.debug.fire(true);
  await new Promise((r) => setTimeout(r, 2000));
  g.debug.fire(false);
  await new Promise((r) => setTimeout(r, 400));
  return {
    id: w.def.id,
    shots: w.shotsFired,
    mag: w.mag,
    size: w.def.magSize,
    reloading: w.reloading,
    hudMag: document.getElementById('ammo-mag').textContent,
    hudReserve: document.getElementById('ammo-reserve').textContent,
    hotbar: [...document.querySelectorAll('#hotbar .hot-slot')].map((h) => h.textContent.replace(/\s+/g, ' ').trim()),
  };
});
assert('firing never drains the magazine', ammo.shots > 0 && ammo.mag === ammo.size && !ammo.reloading, ammo);
assert('weapon panel shows infinity', ammo.hudMag === '∞' && ammo.hudReserve === '∞', { mag: ammo.hudMag, reserve: ammo.hudReserve });
assert('hotbar shows infinity for slot 3', ammo.hotbar.some((h) => h.includes('ALLAHU SNACKBAR') && h.includes('∞')), ammo.hotbar);

// ---- H. One-shot kill, pooled explosion, rate-limited voice ----------------
await start('kilo');
await typeJ(3);
await wait(900);
const boom = await page.evaluate(async () => {
  const g = window.game;
  g.debug.clearEnemies();
  const e1 = g.debug.spawnTarget(g.player.pos.x + 5, g.player.pos.z - 4, 'heavy');
  const e2 = g.debug.spawnTarget(g.player.pos.x - 5, g.player.pos.z - 4, 'grunt');
  e1.dormant = false;
  e2.dormant = false;
  g.debug.aimAt(e1.pos.x, e1.pos.y + 1.2, e1.pos.z);
  for (let i = 0; i < 150 && !g.audio.snackbarBuf; i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 500));
  const fx0 = g.debug.fx();
  const plays0 = g.audio.snackbarPlays;
  const skips0 = g.audio.snackbarSkips;
  const kills0 = g.stats.kills;
  // One trigger pull against a full-health heavy.
  g.debug.fire(true);
  await new Promise((r) => setTimeout(r, 1100));
  g.debug.fire(false);
  const afterFire = {
    dead: e1.dead,
    kills: g.stats.kills - kills0,
    fx: g.debug.fx(),
    plays: g.audio.snackbarPlays - plays0,
    hp: e1.hp,
  };
  // A second kill while the voice is still playing must be skipped.
  const fxBefore2 = g.debug.fx();
  g.damageEnemy(e2, 99999, false, e2.pos.clone(), g.player.pos.clone().set(0, 0, -1), 5, 'ALLAHU SNACKBAR', 'player', true);
  // Same tick: the pooled light and particles are live before any frame runs.
  const afterSecond = { dead: e2.dead, skips: g.audio.snackbarSkips - skips0, plays: g.audio.snackbarPlays - plays0, fxBefore: fxBefore2, fx: g.debug.fx() };
  // Pools drain back to zero (no per-kill leak).
  let waited = 0;
  let fx1 = g.debug.fx();
  while ((fx1.particles > 0 || fx1.lights > 0 || fx1.flashes > 0) && waited < 45000) {
    await new Promise((r) => setTimeout(r, 500));
    waited += 500;
    fx1 = g.debug.fx();
  }
  g.debug.aim(false);
  return { fx0, afterFire, afterSecond, fx1, waited, enemies: g.enemies.length };
});
assert('one trigger pull kills a heavy', boom.afterFire.dead && boom.afterFire.kills >= 1, boom.afterFire);
assert('explosion spawns pooled particles and a light', boom.afterFire.fx.particles > boom.fx0.particles && boom.afterSecond.fx.lights >= 1 && boom.afterSecond.fx.particles > boom.afterSecond.fxBefore.particles, { before: boom.fx0, after: boom.afterFire.fx, second: boom.afterSecond.fx, secondBefore: boom.afterSecond.fxBefore });
assert('effect pools drain back to zero', boom.fx1.particles === 0 && boom.fx1.lights === 0 && boom.fx1.flashes === 0, { fx: boom.fx1, waited: boom.waited });
assert('ALLAHU AKBAR voice plays once', boom.afterFire.plays === 1, { plays: boom.afterFire.plays });
assert('an overlapping kill is rate-limited, not layered', boom.afterSecond.dead && boom.afterSecond.skips >= 1 && boom.afterSecond.plays === 1, boom.afterSecond);

// ---- I. Portrait inlay and iron-sight alignment -----------------------------
const view = await page.evaluate(async () => {
  const g = window.game;
  const vm = g.viewmodel;
  const rig = vm.rigs.snackbar;
  const portrait = rig.group.getObjectByName('snackbar-portrait');
  for (let i = 0; i < 60 && !(portrait.material.map?.image?.width > 0); i++) await new Promise((r) => setTimeout(r, 100));
  const V = rig.group.position.constructor;
  const Q = rig.group.quaternion.constructor;
  const project = () => {
    rig.group.updateMatrixWorld(true);
    vm.camera.updateMatrixWorld(true);
    const center = portrait.getWorldPosition(new V());
    const n = new V(0, 0, 1).applyQuaternion(portrait.getWorldQuaternion(new Q()));
    const toCam = vm.camera.position.clone().sub(center).normalize();
    const c = center.clone().project(vm.camera);
    return { center: [+c.x.toFixed(2), +c.y.toFixed(2)], facing: +n.dot(toCam).toFixed(2) };
  };
  g.debug.aim(false);
  await new Promise((r) => setTimeout(r, 1400));
  const hip = project();
  g.debug.aim(true);
  for (let i = 0; i < 100 && g.arsenal.current.adsT < 0.99; i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 400));
  const ads = project();
  // Iron-sight alignment: rear notch midpoint and front post on the camera axis.
  const rearL = rig.group.getObjectByName('snackbar-rear-notch-l');
  const rearR = rig.group.getObjectByName('snackbar-rear-notch-r');
  const front = rig.group.getObjectByName('snackbar-front-post');
  rig.group.updateMatrixWorld(true);
  vm.camera.updateMatrixWorld(true);
  const rear = rearL.getWorldPosition(new V());
  rear.add(rearR.getWorldPosition(new V())).multiplyScalar(0.5).project(vm.camera);
  const fp = front.getWorldPosition(new V()).project(vm.camera);
  const adsT = g.arsenal.current.adsT;
  g.debug.aim(false);
  return {
    hasMap: !!portrait.material.map,
    imgW: portrait.material.map?.image?.width ?? 0,
    hip,
    ads,
    adsT: +adsT.toFixed(2),
    rear: [+rear.x.toFixed(3), +rear.y.toFixed(3)],
    front: [+fp.x.toFixed(3), +fp.y.toFixed(3)],
  };
});
assert('portrait texture is bundled and loaded', view.hasMap && view.imgW > 0, { hasMap: view.hasMap, imgW: view.imgW });
assert('portrait faces the player at hip', view.hip.facing > 0.4 && Math.abs(view.hip.center[0]) < 0.95 && Math.abs(view.hip.center[1]) < 0.98, view.hip);
assert('portrait stays visible while aiming', view.ads.facing > 0.3 && Math.abs(view.ads.center[0]) < 0.95 && Math.abs(view.ads.center[1]) < 0.98, view.ads);
assert('iron sights sit on the camera axis', view.adsT > 0.95 && Math.abs(view.rear[0]) < 0.08 && Math.abs(view.rear[1]) < 0.08 && Math.abs(view.front[0]) < 0.08 && Math.abs(view.front[1]) < 0.08, { rear: view.rear, front: view.front, adsT: view.adsT });

// ---- J. Save/load safety and restart ---------------------------------------
await start('blackout');
await typeJ(3);
await wait(900);
const persist = await page.evaluate(async () => {
  const g = window.game;
  g.save();
  const raw = localStorage.getItem('dustline.save.v2') ?? '';
  const saved = JSON.parse(raw);
  const afterSave = { hasSnackbar: raw.includes('snackbar'), unlocked: saved.unlocked?.includes('snackbar'), mags: !!saved.mags?.snackbar };
  g.loadGame();
  for (let i = 0; i < 800 && g.state !== 'playing'; i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 600));
  return { afterSave, loaded: g.state === 'playing', unlocked: g.unlocked.has('snackbar'), current: g.arsenal.current.def.id };
});
assert('the save never contains the secret', !persist.afterSave.hasSnackbar && !persist.afterSave.unlocked && !persist.afterSave.mags, persist.afterSave);
assert('continue still loads and plays without it', persist.loaded && !persist.unlocked && persist.current !== 'snackbar', persist);

// ---- K. Draw calls and heap stay in budget ----------------------------------
await start('blackout');
const sample = async () =>
  page.evaluate(async () => {
    const g = window.game;
    let calls = 0, tris = 0, heap = Infinity, n = 0;
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const st = g.debug.state();
      calls += st.drawCalls;
      tris += st.tris;
      if (performance.memory) heap = Math.min(heap, performance.memory.usedJSHeapSize / 1048576);
      n++;
    }
    return { drawCalls: Math.round(calls / n), tris: Math.round(tris / n), heapMB: +(Number.isFinite(heap) ? heap : 0).toFixed(1) };
  });
const before = await sample();
await typeJ(3);
await wait(1200);
const after = await sample();
assert('draw calls stay in budget', after.drawCalls - before.drawCalls <= 80, { before, after });
assert('heap stays in budget', after.heapMB - before.heapMB <= 40, { before, after });

// ---- L. No menu listing -----------------------------------------------------
const menus = await page.evaluate(() => {
  const g = window.game;
  g.toMenu(false);
  g.hud.openDeploy();
  const deploy = document.getElementById('deploy').innerText;
  const controls = document.getElementById('controls')?.innerText ?? '';
  const primary = document.getElementById('deploy-primary').innerHTML;
  g.hud.closeDeploy();
  return { deploy: deploy.includes('SNACKBAR'), controls: controls.includes('SNACKBAR'), primary: primary.includes('SNACKBAR') };
});
assert('the secret is absent from the deploy menu and controls', !menus.deploy && !menus.controls && !menus.primary, menus);

// ---- M. Bomb blast: layers, pool cap, area kill, safety, cleanup ------------
await start('kilo');
await typeJ(3);
await wait(900);
const blast = await page.evaluate(async () => {
  const g = window.game;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const px = g.player.pos.x, pz = g.player.pos.z;
  g.debug.clearEnemies();
  await sleep(300);
  const kill = (e, dmg = 99999, d = [0, 0, -1]) =>
    g.damageEnemy(e, dmg, false, e.pos.clone(), g.player.pos.clone().set(d[0], d[1], d[2]), 5, 'ALLAHU SNACKBAR', 'player', true);
  const mk = (dx, dz, type = 'grunt') => {
    const e = g.debug.spawnTarget(px + dx, pz + dz, type);
    e.dormant = false;
    return e;
  };
  const out = {};

  // 1. One direct kill spawns every layer, flings the body, and never hurts us.
  const squadHp0 = g.squad.map((m) => m.hp);
  const hp0 = g.player.health;
  const victim = mk(0, -12);
  kill(victim);
  const l = g.debug.fx();
  out.layers = { ...l.blastLayers, blasts: l.blasts };
  // Headless frames are slow, so wait on the game's own flight state.
  let peak = 0;
  for (let i = 0; i < 150 && (i < 3 || victim.flingAir); i++) {
    await sleep(100);
    peak = Math.max(peak, victim.flingOff.y);
  }
  out.airborne = peak;
  await sleep(800);
  out.landed = { y: victim.flingOff.y, flat: Math.abs(Math.abs(victim.group.rotation.x) % (Math.PI * 2)) };
  out.noFriendlyDamage = { hp0, hp1: g.player.health, squad0: squadHp0, squad1: g.squad.map((m) => m.hp), squadCount: g.squad.length };

  // 2. Splash: neighbours inside the radius die and count, a far one lives.
  g.debug.clearEnemies();
  await sleep(1800);
  const centre = mk(0, -14, 'heavy');
  const n1 = mk(2, -14), n2 = mk(-2.5, -15), n3 = mk(0, -17.5);
  const far = mk(0, -26);
  const kills0 = g.stats.kills, score0 = g.score;
  kill(centre);
  out.area = { centre: centre.dead, n: [n1.dead, n2.dead, n3.dead], far: far.dead, kills: g.stats.kills - kills0, score: g.score - score0 };
  await sleep(300);
  out.areaFlung = [n1, n2, n3].map((e) => +e.flingOff.length().toFixed(2));
  out.noFriendlyDamage2 = { hp: g.player.health, hp0 };

  // 3. A blast right next to the player and the squad still hurts neither.
  g.debug.clearEnemies();
  await sleep(1800);
  const near = mk(1.2, -1.2);
  const hpNear0 = g.player.health;
  kill(near);
  await sleep(400);
  out.nearPlayer = { hp0: hpNear0, hp1: g.player.health, dead: near.dead };

  // 4. Shake scales with distance.
  g.debug.clearEnemies();
  await sleep(1800);
  g.player.shake = 0;
  const close = mk(0, -6);
  kill(close);
  const shakeClose = g.player.shake;
  g.player.shake = 0;
  const far2 = mk(0, -48);
  kill(far2);
  const shakeFar = g.player.shake;
  g.player.shake = 0;
  out.shake = { close: +shakeClose.toFixed(3), far: +shakeFar.toFixed(3) };

  // 5. Pool cap: a dozen kills in one tick never exceed the blast pool or the particle budget.
  g.debug.clearEnemies();
  await sleep(2500);
  const crowd = [];
  for (let i = 0; i < 12; i++) crowd.push(mk(-30 + i * 5, -20 - (i % 3) * 20));
  let peakBlasts = 0, peakParticles = 0;
  for (const e of crowd) {
    kill(e);
    const f = g.debug.fx();
    peakBlasts = Math.max(peakBlasts, f.blasts);
    peakParticles = Math.max(peakParticles, f.particles);
  }
  for (let i = 0; i < 20; i++) {
    await sleep(100);
    const f = g.debug.fx();
    peakBlasts = Math.max(peakBlasts, f.blasts);
    peakParticles = Math.max(peakParticles, f.particles);
  }
  out.cap = { peakBlasts, peakParticles, max: g.debug.fx().maxBlasts, killed: crowd.filter((e) => e.dead).length };
  return out;
});
assert('blast spawns every layer', Object.entries(blast.layers).every(([k, v]) => (typeof v === 'number' ? v > 0 : v)) && blast.layers.blasts === 1, blast.layers);
assert('the killed body is flung and then settles on the ground', blast.airborne > 0.3 && blast.landed.y < 0.05, { airborne: blast.airborne, landed: blast.landed });
assert('a blast never damages the player or squad', blast.noFriendlyDamage.hp1 === blast.noFriendlyDamage.hp0 && JSON.stringify(blast.noFriendlyDamage.squad1) === JSON.stringify(blast.noFriendlyDamage.squad0) && blast.noFriendlyDamage2.hp === blast.noFriendlyDamage2.hp0 && blast.nearPlayer.hp1 === blast.nearPlayer.hp0, { a: blast.noFriendlyDamage, b: blast.noFriendlyDamage2, near: blast.nearPlayer });
assert('splash kills neighbours inside the radius, counted as player kills', blast.area.centre && blast.area.n.every(Boolean) && !blast.area.far && blast.area.kills === 4 && blast.area.score >= 400, blast.area);
assert('splash victims are flung', blast.areaFlung.every((d) => d > 0.3), blast.areaFlung);
assert('camera shake falls off with distance', blast.shake.close > 0.4 && blast.shake.far < blast.shake.close * 0.5, blast.shake);
assert('the blast pool cap holds under a crowd of kills', blast.cap.peakBlasts <= blast.cap.max && blast.cap.max === 3 && blast.cap.peakParticles <= 1320 && blast.cap.killed === 12, blast.cap);

// 6. 30 kills leave no geometry, scene child, scorch or heap residue.
const leak = await page.evaluate(async () => {
  const g = window.game;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const px = g.player.pos.x, pz = g.player.pos.z;
  g.debug.clearEnemies();
  await sleep(500);
  const heapMB = () => {
    if (window.gc) { window.gc(); window.gc(); }
    return performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0;
  };
  // Loot bags are the game's own (their geometry count varies with weapon loot), so they are cleared before each snapshot.
  const clearBags = () => { for (const b of [...g.lootBags]) g.removeLootBag(b); };
  const snap = () => (clearBags(), {
    geos: g.renderer.info.memory.geometries,
    tex: g.renderer.info.memory.textures,
    children: g.scene.children.length,
    heap: +heapMB().toFixed(1),
  });
  // Warm up: lazily created shaders/textures and the game's own 24-bag loot cap
  // (a pre-existing limit, not the blast) are saturated before the baseline.
  for (let i = 0; i < 28; i++) {
    const warm = g.debug.spawnTarget(px + ((i % 6) - 2.5) * 4, pz - 12 - Math.floor(i / 6) * 4, 'grunt');
    g.damageEnemy(warm, 99999, false, warm.pos.clone(), g.player.pos.clone().set(0, 0, -1), 5, 'ALLAHU SNACKBAR', 'player', true);
    await sleep(40);
  }
  await sleep(7000);
  g.debug.clearEnemies();
  await sleep(500);
  const before = snap();
  for (let i = 0; i < 30; i++) {
    const e = g.debug.spawnTarget(px + ((i % 6) - 2.5) * 4, pz - 12 - Math.floor(i / 6) * 4, i % 5 === 0 ? 'heavy' : 'grunt');
    g.damageEnemy(e, 99999, false, e.pos.clone(), g.player.pos.clone().set(0, 0, -1), 5, 'ALLAHU SNACKBAR', 'player', true);
    await sleep(120);
  }
  const during = g.debug.fx();
  let waited = 0;
  let fx = g.debug.fx();
  while ((fx.particles > 0 || fx.lights > 0 || fx.blasts > 0 || fx.blastLayers.debris > 0) && waited < 20000) {
    await sleep(500);
    waited += 500;
    fx = g.debug.fx();
  }
  g.debug.clearEnemies();
  await sleep(800);
  const after = snap();
  return { before, after, during: { particles: during.particles, blasts: during.blasts, scorch: during.blastLayers.scorch }, drained: fx, waited };
});
assert('pools drain after 30 kills', leak.drained.particles === 0 && leak.drained.blasts === 0 && leak.drained.lights === 0 && leak.drained.blastLayers.debris === 0, leak.drained);
assert('geometries, textures and scene children stay flat after 30 kills', leak.after.geos === leak.before.geos && leak.after.tex === leak.before.tex && leak.after.children === leak.before.children, { before: leak.before, after: leak.after });
assert('heap stays flat after 30 kills', leak.after.heap - leak.before.heap < 12, { before: leak.before.heap, after: leak.after.heap });

console.log('CONSOLE ERRORS', errors.length, errors.slice(0, 8));
const failed = results.filter((r) => !r.ok);
console.log(`RESULT ${results.length - failed.length}/${results.length} passed, ${errors.length} console errors`);
await browser.close();
process.exit(failed.length === 0 && errors.length === 0 ? 0 : 1);
