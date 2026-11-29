// Checks every trackside prop in a set of levels against the ground and the
// road: corners floating above the terrain, walls buried in it, footprints on
// the asphalt and buildings that overlap each other.
//   node tools/props/audit.mjs [levelId,...|biome,...] [out.json]
// With the game served at SHOT_URL (default http://localhost:4173/).
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
let pw;
try {
  pw = require('playwright');
} catch {
  pw = require(`${execSync('npm root -g').toString().trim()}/playwright`);
}
const BIOMES = ['alpine', 'dartmoor', 'suburbs', 'forest', 'canyon', 'city', 'coast', 'pass'];
const [which = BIOMES.join(','), out = 'prop-audit.json'] = process.argv.slice(2);
const ids = which.split(',').flatMap((w) => (BIOMES.includes(w) ? Array.from({ length: 10 }, (_, i) => `${w}-${String(i + 1).padStart(2, '0')}`) : [w]));
const base = process.env.SHOT_URL || 'http://localhost:4173/';
const browser = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {};
for (const id of ids) {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  page.on('pageerror', (e) => console.log(`[${id} pageerror]`, e.message));
  await page.addInitScript(() => localStorage.setItem('powerslide.quality', JSON.stringify('low')));
  const t0 = Date.now();
  await page.goto(`${base}?level=${id}`);
  await page.waitForFunction(() => window.__powerslide && window.__powerslide.game.mode === 'intro', null, { timeout: 590000 });
  const r = await page.evaluate(() => {
    const { props, terrain, road, structures } = window.__powerslide;
    const waters = (structures.todo || []).filter((j) => typeof j.level === 'number');
    const f = {};
    const sx = (b) => b.max.x - b.min.x, sz = (b) => b.max.z - b.min.z;
    const box = new Map();
    const inst = [];
    for (const [type, arr] of props.items) {
      const g = props.geos.get(type);
      if (!g) continue;
      if (!g.boundingBox) g.computeBoundingBox();
      box.set(type, g.boundingBox);
      const S = props.stride || 5;
      for (let i = 0; i < arr.length; i += S) inst.push({ type, x: arr[i], y: arr[i + 1], z: arr[i + 2], yaw: arr[i + 3], sc: arr[i + 4], e: S > 5 ? props.constructor.matrix(arr, i).elements.slice() : null });
    }
    // Per type: the vertices the prop stands on (within 20 cm of its
    // lowest point) and its footprint up to 2.5 m (what could sit on the
    // asphalt or inside another prop), thinned on a grid.
    const shapes = new Map();
    for (const [type, b] of box) {
      const pos = props.geos.get(type).attributes.position;
      const base = new Map(), low = new Map();
      let lx0 = Infinity, lx1 = -Infinity, lz0 = Infinity, lz1 = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (y < b.min.y + 0.2) base.set(`${Math.round(x * 4)},${Math.round(z * 4)}`, [x, y, z]);
        if (y < Math.max(b.min.y, 0) + 2.5) {
          low.set(`${Math.round(x * 2)},${Math.round(z * 2)}`, [x, z]);
          lx0 = Math.min(lx0, x); lx1 = Math.max(lx1, x); lz0 = Math.min(lz0, z); lz1 = Math.max(lz1, z);
        }
      }
      const thin = (m, n) => { const a = [...m.values()]; const k = Math.max(1, Math.ceil(a.length / n)); return a.filter((_, i) => i % k === 0); };
      shapes.set(type, { base: thin(base, 48), low: thin(low, 96), lowBox: [lx0, lx1, lz0, lz1] });
    }
    const issues = [];
    for (const p of inst) {
      const b = box.get(p.type);
      const sh = shapes.get(p.type);
      const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
      const W = (lx, lz) => [p.x + lx * p.sc * c + lz * p.sc * s, p.z - lx * p.sc * s + lz * p.sc * c];
      // World x, y, z of a local point, leaning with the prop where it does.
      const e = p.e;
      const P3 = (lx, ly, lz) => (e ? [e[0] * lx + e[4] * ly + e[8] * lz + e[12], e[1] * lx + e[5] * ly + e[9] * lz + e[13], e[2] * lx + e[6] * ly + e[10] * lz + e[14]] : ((w) => [w[0], p.y + ly * p.sc, w[1]])(W(lx, lz)));
      // gap: the highest a standing point is above the ground. bury: how far
      // the ground comes up over the prop's own ground level (y), anywhere
      // under it.
      let gap = -Infinity, bury = -Infinity, near = Infinity;
      for (const [lx, ly, lz] of sh.base) {
        const [wx, wy, wz] = P3(lx, ly, lz);
        gap = Math.max(gap, wy - terrain.heightAt(wx, wz));
      }
      p.pts = [];
      for (const [lx, lz] of sh.low) {
        const [wx, wz] = W(lx, lz);
        bury = Math.max(bury, terrain.heightAt(wx, wz) - p.y);
        road.field(wx, wz, f);
        near = Math.min(near, f.dist);
        p.pts.push([wx, wz]);
      }
      road.field(p.x, p.z, f);
      const at = road.project(p.x, p.z, f.index, {});
      // Standing in a lake or the sea, on its side of the road.
      let wet = 0;
      for (const w of waters) {
        if (f.index < w.s0 - 20 || f.index > w.s1 + 20) continue;
        if (w.side && Math.sign(at.d) !== Math.sign(w.side)) continue;
        if (w.near && Math.abs(at.d) < w.near - 4) continue;
        wet = Math.max(wet, w.level - p.y);
      }
      issues.push({ type: p.type, s: Math.round(at.s - road.start), d: Math.round(at.d * 10) / 10, size: [+(sx(b) * p.sc).toFixed(1), +((b.max.y - b.min.y) * p.sc).toFixed(1), +(sz(b) * p.sc).toFixed(1)], minY: +(b.min.y * p.sc).toFixed(2), gap: +gap.toFixed(2), bury: +bury.toFixed(2), road: +near.toFixed(2), wet: +wet.toFixed(2), x: p.x, z: p.z, yaw: p.yaw, sc: p.sc, pts: p.pts });
    }
    // Overlaps between big props: footprint points of one more than 50 cm
    // inside the other's footprint box (so terraced houses that touch pass).
    const big = issues.filter((q) => q.size[0] * q.size[2] > 12);
    for (const a of big) {
      a.overlaps = [];
      for (const bq of big) {
        if (a === bq) continue;
        if (Math.hypot(a.x - bq.x, a.z - bq.z) > (Math.hypot(a.size[0], a.size[2]) + Math.hypot(bq.size[0], bq.size[2])) / 2) continue;
        const [x0, x1, z0, z1] = shapes.get(bq.type).lowBox;
        const c = Math.cos(bq.yaw), s = Math.sin(bq.yaw);
        let hits = 0;
        for (const [wx, wz] of a.pts) {
          const dx = wx - bq.x, dz = wz - bq.z;
          const lx = (dx * c - dz * s) / bq.sc, lz = (dx * s + dz * c) / bq.sc;
          if (lx > x0 + 0.5 && lx < x1 - 0.5 && lz > z0 + 0.5 && lz < z1 - 0.5) hits++;
        }
        if (hits > 2) a.overlaps.push(`${bq.type}@${bq.s}:${Math.round((100 * hits) / a.pts.length)}%`);
      }
    }
    for (const q of issues) delete q.pts;
    return { length: Math.round(road.finish - road.start), count: issues.length, items: issues };
  });
  results[id] = r;
  console.log(id, r.count, 'props', Math.round((Date.now() - t0) / 1000) + 's');
  fs.writeFileSync(out, JSON.stringify(results));
  await page.close();
}
await browser.close();
