// 図形シールの編集キャンバス: クリックで選択、ドラッグで移動、四隅で大きさ、上の丸で回転、多角形は頂点を動かす。
// キーボード: 矢印キーで移動（Shift で大きく）、Alt+矢印で大きさ、[ ] で回転、Tab 以外の操作はこのキャンバス上で完結する
// 固定した図形（locked）は、キャンバスでは選べず動かせない（タップは下の図形に届く）。
// タッチ操作では、まだ選んでいない図形は 1 回目のタップで選ぶだけにして、スクロール中の誤操作を防ぐ
import { drawItem, shapePath, shapeFrame } from './render.js';

const selected = new Map();   // シールの id → 選択中の図形の id

/** 選択中の図形（なければ一番手前） */
export function selectedShape(item) {
  const id = selected.get(item.id);
  let sh = item.shapes.find(s => s.id === id);
  if (!sh) { sh = item.shapes.at(-1) || null; if (sh) selected.set(item.id, sh.id); }
  return sh;
}
export function selectShape(item, id) { selected.set(item.id, id); }

/** 多角形の頂点が図形の枠にちょうど収まるよう、枠と中心を合わせ直す（見た目は変えない） */
export function normalizePolygon(item, sh) {
  if (sh.kind !== 'polygon' || !sh.points?.length) return;
  const W = sh.w * item.w, H = sh.h * item.h;
  const pts = sh.points.map(([u, v]) => [u * W, v * H]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
  const nw = Math.max(0.05, maxx - minx), nh = Math.max(0.05, maxy - miny);
  const cxL = (minx + maxx) / 2, cyL = (miny + maxy) / 2;
  const a = (sh.rotate || 0) * Math.PI / 180;
  const dx = cxL * Math.cos(a) - cyL * Math.sin(a), dy = cxL * Math.sin(a) + cyL * Math.cos(a);
  sh.x += dx / item.w; sh.y += dy / item.h;
  sh.w = nw / item.w; sh.h = nh / item.h;
  sh.points = pts.map(([px, py]) => [round3((px - cxL) / nw), round3((py - cyL) / nh)]);
}
const round3 = v => Math.round(v * 1000) / 1000;

/**
 * 編集キャンバスを作る。
 * @param api { onLive(): 動かしている途中（プレビューだけ更新）, onCommit(): 動かし終わった（保存して画面を作り直す）,
 *              onDelete(shape), key: フォーカスを戻すための data-key }
 */
export function buildShapeCanvas(item, api) {
  const wrap = document.createElement('div'); wrap.className = 'shape-canvas-wrap';
  const cv = document.createElement('canvas');
  cv.className = 'shape-canvas'; cv.tabIndex = 0; cv.dataset.key = api.key;
  cv.setAttribute('role', 'application');
  const dpr = window.devicePixelRatio || 1;
  const PAD = 16;                                             // 取っ手がはみ出せる余白（CSS px）
  const sCss = Math.min(330 / item.w, 250 / item.h);           // CSS px / mm
  const S = sCss * dpr, padMm = PAD / sCss;
  cv.style.width = `${item.w * sCss + PAD * 2}px`; cv.style.height = `${item.h * sCss + PAD * 2}px`;
  cv.width = Math.round((item.w * sCss + PAD * 2) * dpr); cv.height = Math.round((item.h * sCss + PAD * 2) * dpr);
  const ctx = cv.getContext('2d');
  const HANDLE = 6 * dpr, ROT = 18 * dpr;

  const describe = () => {
    const sh = selectedShape(item);
    const n = item.shapes.length;
    cv.setAttribute('aria-label', !sh ? '図形の編集。図形がありません'
      : sh.locked ? `図形の編集。${n} 個のうち ${item.shapes.indexOf(sh) + 1} 番目を選択中。この図形は固定中で動かせません。一覧の「固定」を外すと編集できます`
      : `図形の編集。${n} 個のうち ${item.shapes.indexOf(sh) + 1} 番目を選択中。矢印キーで移動（Shift で大きく）、Alt と矢印キーで大きさ、[ と ] で回転、Delete で削除`);
  };
  // 動かせる図形がなければ、指でページをスクロールできるようにする
  cv.style.touchAction = item.shapes.some(sh => !sh.locked && !sh.hidden) ? 'none' : 'pan-x pan-y';

  // 取っ手の位置（キャンバスの px）。f は shapeFrame（px）、回転済み
  const handles = (sh, f) => {
    const c = Math.cos(f.rot), s = Math.sin(f.rot);
    const P = (lx, ly) => [f.cx + lx * c - ly * s, f.cy + lx * s + ly * c];
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => P(a * f.w / 2, b * f.h / 2));
    const rot = P(0, -f.h / 2 - ROT);
    const verts = sh.kind === 'polygon' ? sh.points.map(([u, v]) => P(u * f.w, v * f.h)) : [];
    return { corners, rot, top: P(0, -f.h / 2), verts };
  };

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#d9d6d0'; ctx.fillRect(0, 0, cv.width, cv.height);
    drawItem(ctx, item, padMm, padMm, S, { bleed: 0 });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.setLineDash([4 * dpr, 3 * dpr]); ctx.lineWidth = dpr;
    ctx.strokeRect(PAD * dpr, PAD * dpr, item.w * S, item.h * S);
    ctx.setLineDash([]);
    const sh = selectedShape(item);
    if (!sh) { describe(); return; }
    const f = shapeFrame(sh, item, padMm, padMm, S);
    const h = handles(sh, f);
    if (sh.locked) {
      // 固定中: 灰色の点線の枠だけ（取っ手は出さない）
      ctx.strokeStyle = 'rgba(80,80,80,.9)'; ctx.lineWidth = 1.5 * dpr; ctx.setLineDash([3 * dpr, 3 * dpr]);
      ctx.beginPath(); h.corners.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `${11 * dpr}px sans-serif`; ctx.fillStyle = 'rgba(40,40,40,.9)'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText('固定中', h.top[0], h.top[1] - 3 * dpr);
      describe(); return;
    }
    ctx.strokeStyle = '#f29a00'; ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath(); h.corners.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(...h.top); ctx.lineTo(...h.rot); ctx.stroke();
    ctx.fillStyle = '#ffffff';
    for (const [x, y] of h.corners) { ctx.fillRect(x - HANDLE / 2, y - HANDLE / 2, HANDLE, HANDLE); ctx.strokeRect(x - HANDLE / 2, y - HANDLE / 2, HANDLE, HANDLE); }
    ctx.beginPath(); ctx.arc(...h.rot, HANDLE * 0.7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#0a84ff';
    for (const [x, y] of h.verts) { ctx.beginPath(); ctx.arc(x, y, HANDLE * 0.6, 0, Math.PI * 2); ctx.fill(); }
    describe();
  }

  const toCanvas = ev => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width * cv.width, (ev.clientY - r.top) / r.height * cv.height]; };
  const near = (a, b, d) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= d;

  let drag = null;
  cv.addEventListener('pointerdown', ev => {
    const p = toCanvas(ev);
    const sh = selectedShape(item);
    let mode = null, index = -1;
    if (sh && !sh.locked) {
      const f = shapeFrame(sh, item, padMm, padMm, S), h = handles(sh, f);
      const vi = h.verts.findIndex(v => near(v, p, HANDLE * 1.2));
      const ci = h.corners.findIndex(c => near(c, p, HANDLE * 1.2));
      if (vi >= 0) { mode = 'vertex'; index = vi; }
      else if (near(h.rot, p, HANDLE * 1.4)) mode = 'rotate';
      else if (ci >= 0) { mode = 'resize'; index = ci; }
    }
    if (!mode) {
      // 手前の図形から当たり判定（固定した図形と隠した図形は素通りする）
      const hit = [...item.shapes].reverse().find(s => {
        if (s.hidden || s.locked) return false;
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
        shapePath(ctx, s, item, padMm, padMm, S);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const inside = ctx.isPointInPath(p[0], p[1]);
        ctx.restore();
        return inside;
      });
      if (!hit) { draw(); return; }
      const already = sh && hit.id === sh.id;
      selectShape(item, hit.id);
      // タッチで、まだ選んでいなかった図形は選ぶだけ（動かすのは次のドラッグから）
      if (ev.pointerType === 'touch' && !already) { draw(); api.onSelect?.(); return; }
      mode = 'move';
    }
    const cur = selectedShape(item);
    drag = { mode, index, start: p, orig: JSON.parse(JSON.stringify(cur)), moved: false };
    cv.setPointerCapture(ev.pointerId);
    draw();
    ev.preventDefault();
  });
  cv.addEventListener('pointermove', ev => {
    if (!drag) return;
    const p = toCanvas(ev);
    const sh = selectedShape(item), o = drag.orig;
    const f = shapeFrame(o, item, padMm, padMm, S);
    // 図形の中心から見た位置を、図形の向きに回した座標（px）
    const dxp = p[0] - f.cx, dyp = p[1] - f.cy;
    const lx = dxp * Math.cos(-f.rot) - dyp * Math.sin(-f.rot), ly = dxp * Math.sin(-f.rot) + dyp * Math.cos(-f.rot);
    if (drag.mode === 'move') {
      sh.x = o.x + (p[0] - drag.start[0]) / S / item.w;
      sh.y = o.y + (p[1] - drag.start[1]) / S / item.h;
    } else if (drag.mode === 'resize') {
      let w = Math.max(0.1 * S, Math.abs(lx) * 2), h = Math.max(0.1 * S, Math.abs(ly) * 2);
      if (ev.shiftKey) { const k = Math.max(w / f.w, h / f.h); w = f.w * k; h = f.h * k; }
      sh.w = w / S / item.w; sh.h = h / S / item.h;
    } else if (drag.mode === 'rotate') {
      let deg = Math.atan2(dyp, dxp) * 180 / Math.PI + 90;
      if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
      sh.rotate = Math.round(((deg + 540) % 360 - 180) * 10) / 10;
    } else if (drag.mode === 'vertex') {
      sh.points[drag.index] = [round3(lx / f.w), round3(ly / f.h)];
    }
    drag.moved = true;
    draw();
    api.onLive();
  });
  const end = ev => {
    if (!drag) return;
    const sh = selectedShape(item);
    if (drag.mode === 'vertex') normalizePolygon(item, sh);
    const moved = drag.moved;
    drag = null;
    try { cv.releasePointerCapture(ev.pointerId); } catch (e) { /* 既に外れている */ }
    api.onCommit(moved);
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);

  cv.addEventListener('keydown', ev => {
    const sh = selectedShape(item);
    if (!sh || sh.locked) return;
    const step = ev.shiftKey ? 1 : 0.1;   // mm
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
    if (dir) {
      ev.preventDefault();
      if (ev.altKey) {
        sh.w = Math.max(0.1 / item.w, sh.w + dir[0] * step / item.w);
        sh.h = Math.max(0.1 / item.h, sh.h - dir[1] * step / item.h);   // ↑ で高く
      } else {
        sh.x += dir[0] * step / item.w; sh.y += dir[1] * step / item.h;
      }
      api.onCommit(true);
    } else if (ev.key === '[' || ev.key === ']') {
      ev.preventDefault();
      sh.rotate = Math.round(((sh.rotate || 0) + (ev.key === ']' ? 1 : -1) * (ev.shiftKey ? 15 : 1)) * 10) / 10;
      api.onCommit(true);
    } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      api.onDelete(sh);
    }
  });

  draw();
  wrap.appendChild(cv);
  return wrap;
}
