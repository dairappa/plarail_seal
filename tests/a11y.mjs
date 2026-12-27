// アクセシビリティテスト: キーボード操作（タブ順・フォーカス維持・一覧のキー操作）とアクセシブルネーム
import { openApp, makeChecker } from './helpers.mjs';
import { SIM_SRC } from './colorsim.mjs';

const { page, errors, close } = await openApp();
const checker = makeChecker();
const c = checker.check;

/** 現在のフォーカス要素を識別する文字列 */
const focused = () => page.evaluate(() => {
  const a = document.activeElement;
  if (!a || a === document.body) return 'body';
  return a.dataset?.key || (a.id ? '#' + a.id : `${a.tagName.toLowerCase()}:${(a.textContent || '').trim().slice(0, 12)}`);
});
const firstItemId = await page.evaluate(() => window.__app.project.items[0].id);
const key = (section, label) => `${firstItemId}:${section}:${label}`;

// ---------------------------------------------------------------- 0. 元に戻す（起動直後は押せない）
const undoInit = await page.evaluate(() => [document.getElementById('btn-undo').disabled, document.getElementById('btn-redo').disabled]);
c('起動直後は「元に戻す」「やり直す」とも押せない（Tab 順にも入らない）', undoInit[0] && undoInit[1], JSON.stringify(undoInit));

// ---------------------------------------------------------------- 1. アクセシブルネーム
const unnamed = await page.evaluate(() => {
  const visible = el => el.getClientRects().length > 0;
  const nameOf = el => {
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
    const by = el.getAttribute('aria-labelledby');
    if (by) return by.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
    if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l?.textContent.trim()) return l.textContent.trim(); }
    const wrap = el.closest('label'); if (wrap?.textContent.trim()) return wrap.textContent.trim();
    if (el.title) return el.title;
    return (el.textContent || el.value || '').trim();
  };
  return [...document.querySelectorAll('input:not([type=hidden]), select, textarea, button, [role=option], [role=img]')]
    .filter(visible).filter(el => !nameOf(el))
    .map(el => `${el.tagName.toLowerCase()}#${el.id || ''}.${el.className || ''}`);
});
c('すべての操作要素にアクセシブルネームがある', unnamed.length === 0, unnamed.join(', '));

// ---------------------------------------------------------------- 2. タブ順
const order = [];
await page.evaluate(() => document.body.focus());
for (let i = 0; i < 250; i++) {
  await page.keyboard.press('Tab');
  const f = await focused();
  if (f === 'body' && order.length > 5) break;    // 一周した
  order.push(f);
}
const idx = id => order.indexOf(id);
const expected = ['#btn-new', '#btn-load', '#btn-save-project', '#btn-copy-project', '#btn-help', '#paper-preset', '#paper-w', '#print-mode', '#scale-k', '#gap', '#add-type', '#btn-add', '#btn-preset', `item:${firstItemId}`, key('', '名前（任意）'), key('', '幅 mm'), '#zoom-out', '#btn-png', '#btn-print'];
const missing = expected.filter(id => idx(id) < 0);
c('主要な操作要素がすべて Tab で到達できる', missing.length === 0, missing.join(', '));
const monotonic = expected.every((id, i) => i === 0 || idx(id) > idx(expected[i - 1]));
c('Tab 順が画面の並び（ヘッダー → 設定 → 一覧 → 編集 → プレビュー）どおり', monotonic, expected.map(id => `${id}@${idx(id)}`).join(' '));
const listStops = order.filter(k => k.startsWith('item:')).length;
c('シール一覧は Tab 停止 1 つ（項目間は矢印キー）', listStops === 1, `stops=${listStops}`);
const actionStops = order.filter(k => /^button:(↑|↓|⧉|✕)/.test(k)).length;
c('一覧の操作ボタンは Tab 順に入らない', actionStops === 0, `stops=${actionStops}`);
const swatchStops = order.filter(k => /:sw\d+$/.test(k));
const swatchPerField = new Set(swatchStops.map(k => k.replace(/\d+$/, ''))).size;
c('色見本はグループごとに Tab 停止 1 つ', swatchStops.length === swatchPerField && swatchStops.length > 0, `stops=${swatchStops.length} groups=${swatchPerField}`);
c('隠しファイル入力は Tab 順に入らない', idx('#file-project') < 0);

// ---------------------------------------------------------------- 3. 値を変えて Tab しても次の欄に進む
await page.focus(`[data-key="${key('', '幅 mm')}"]`);
await page.keyboard.press('Control+A');
await page.keyboard.type('12');
await page.keyboard.press('Tab');
await page.waitForTimeout(50);
let f = await focused();
const w = await page.evaluate(() => window.__app.project.items[0].w);
c('数値を変更して Tab → 次の欄（高さ）にフォーカスが移る', f === key('', '高さ mm') && w === 12, `focus=${f} w=${w}`);

await page.focus(`[data-key="${key('行先（右側）', '行先')}"]`);
await page.keyboard.press('Control+A');
await page.keyboard.type('鳥羽');
await page.keyboard.press('Tab');
await page.waitForTimeout(50);
f = await focused();
const dest = await page.evaluate(() => window.__app.project.items[0].dest.text);
c('文字を変更して Tab → 次の欄（英字）にフォーカスが移る', f === key('行先（右側）', '英字') && dest === '鳥羽', `focus=${f} dest=${dest}`);

// Tab で入った欄は全選択されている（上書き入力できる）
const selAll = await page.evaluate(() => { const a = document.activeElement; return a.selectionStart === 0 && a.selectionEnd === a.value.length && a.value.length > 0; });
c('Tab で移った文字欄は全選択されている', selAll);

// ---------------------------------------------------------------- 4. チェックボックスを Space で切り替えてもフォーカスが残る
const kindKey = key('種別（左側）', '種別を表示する');
await page.focus(`[data-key="${kindKey}"]`);
await page.keyboard.press('Space');
await page.waitForTimeout(50);
f = await focused();
let enabled = await page.evaluate(() => window.__app.project.items[0].kind.enabled);
c('チェックを Space で外す → フォーム再構築後もフォーカスが残る', f === kindKey && enabled === false, `focus=${f} enabled=${enabled}`);
await page.keyboard.press('Space');
await page.waitForTimeout(50);
enabled = await page.evaluate(() => window.__app.project.items[0].kind.enabled);
c('もう一度 Space で戻る', enabled === true && (await focused()) === kindKey);

// スタイル切替（select）でフォームの項目が増えてもフォーカスが残る
const styleKey = key('種別（左側）', 'スタイル');
await page.focus(`[data-key="${styleKey}"]`);
await page.selectOption(`[data-key="${styleKey}"]`, 'fill');
await page.waitForTimeout(50);
f = await focused();
c('スタイルを変えて項目が増えてもフォーカスが残る', f === styleKey, `focus=${f}`);

// ---------------------------------------------------------------- 5. 色見本の矢印キー
const swKey = key('種別（左側）', '塗りつぶし色:sw0');
await page.focus(`[data-key="${swKey}"]`);
await page.keyboard.press('ArrowRight');
f = await focused();
c('色見本で → を押すと次の見本に移る', f === key('種別（左側）', '塗りつぶし色:sw1'), `focus=${f}`);
await page.keyboard.press('Enter');
await page.waitForTimeout(50);
const col = await page.evaluate(() => window.__app.project.items[0].kind.color);
c('Enter で見本の色が適用される', col === '#ff9a00' && (await focused()) === key('種別（左側）', '塗りつぶし色:sw1'), `color=${col}`);

// ---------------------------------------------------------------- 6. 一覧のキーボード操作
for (const k of [1, 2]) { await page.click('#btn-preset'); await page.locator('#preset-list .preset-card').nth(k).click(); }
await page.waitForTimeout(50);
const ids = await page.evaluate(() => window.__app.project.items.map(i => i.id));
await page.focus(`[data-key="item:${ids[0]}"]`);
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(50);
let sel = await page.evaluate(() => [document.activeElement.dataset.key, document.querySelector('#editor-card').hidden, document.querySelector('#item-list [aria-selected=true]')?.dataset.key]);
c('一覧で ↓ → 次のシールが選択されフォーカスも移る', sel[0] === `item:${ids[1]}` && sel[2] === `item:${ids[1]}`, sel.join(' '));
await page.keyboard.press('Control+D');
await page.waitForTimeout(50);
let count = await page.evaluate(() => window.__app.project.items.length);
sel = await focused();
c('Ctrl+D で複製され、複製にフォーカスが移る', count === ids.length + 1 && sel.startsWith('item:') && !ids.includes(sel.slice(5)), `count=${count} focus=${sel}`);
await page.keyboard.press('Delete');
await page.waitForTimeout(50);
count = await page.evaluate(() => window.__app.project.items.length);
sel = await focused();
c('Delete で削除され、隣のシールにフォーカスが移る', count === ids.length && sel === `item:${ids[2]}`, `count=${count} focus=${sel}`);
await page.keyboard.press('Alt+ArrowUp');
await page.waitForTimeout(50);
const moved = await page.evaluate(() => window.__app.project.items.map(i => i.id));
c('Alt+↑ で並べ替え', moved[1] === ids[2] && (await focused()) === `item:${ids[2]}`, moved.join(','));

// ---------------------------------------------------------------- 7. ダイアログ
await page.focus('#btn-help');
await page.keyboard.press('Enter');
c('使い方ダイアログが開く', await page.evaluate(() => document.getElementById('help').open));
await page.keyboard.press('Escape');
await page.waitForTimeout(50);
c('Escape で閉じ、フォーカスが「使い方」ボタンに戻る', (await focused()) === '#btn-help' && !(await page.evaluate(() => document.getElementById('help').open)));

// ---------------------------------------------------------------- 7b. 元に戻す / やり直す
const selW = () => page.evaluate(() => { const a = window.__app.project; const id = document.querySelector('#item-list [aria-selected=true]').dataset.key.slice(5); return a.items.find(i => i.id === id).w; });
const wKey = await page.evaluate(() => { const id = document.querySelector('#item-list [aria-selected=true]').dataset.key.slice(5); return `${id}::幅 mm`; });
const w0 = await selW();
await page.focus(`[data-key="${wKey}"]`);
await page.keyboard.press('Control+A'); await page.keyboard.type('12.3'); await page.keyboard.press('Tab');
await page.waitForTimeout(100);
const w1 = await selW();
await page.click('#btn-undo');
await page.waitForTimeout(100);
const w2 = await selW();
const focusAfterUndo = await focused();
await page.click('#btn-redo');
await page.waitForTimeout(100);
const w3 = await selW();
const focusAfterRedo = await focused();
c('「元に戻す」で幅の変更が戻り、「やり直す」で再び変わる。フォーカスはボタンに残る', w1 === 12.3 && w2 === w0 && w3 === 12.3 && focusAfterUndo === '#btn-undo', JSON.stringify({ w0, w1, w2, w3, focusAfterUndo }));
c('最後までやり直して「やり直す」が押せなくなると、フォーカスは「元に戻す」に移る', focusAfterRedo === '#btn-undo', focusAfterRedo);
// ショートカット（文字入力欄以外にフォーカスがあるとき）
await page.focus('#item-list [aria-selected=true]');
await page.keyboard.press('Control+z');
await page.waitForTimeout(100);
const w4 = await selW();
await page.keyboard.press('Control+Shift+Z');
await page.waitForTimeout(100);
const w5 = await selW();
c('Ctrl+Z で戻り、Ctrl+Shift+Z でやり直す', w4 === w0 && w5 === 12.3, JSON.stringify({ w4, w5 }));
// 文字入力中の Ctrl+Z はブラウザに任せる（プロジェクトの履歴は動かない）
const idx0 = await page.evaluate(() => window.__app.history.index);
await page.focus(`[data-key="${wKey}"]`);
await page.keyboard.press('Control+z');
await page.waitForTimeout(100);
const idx1 = await page.evaluate(() => window.__app.history.index);
c('文字や数値の欄にフォーカスがあるときの Ctrl+Z は横取りしない', idx0 === idx1 && (await selW()) === 12.3, `${idx0} → ${idx1}`);
await page.focus('#item-list [aria-selected=true]');
await page.keyboard.press('Control+z');
await page.waitForTimeout(100);

// ---------------------------------------------------------------- 8. 画像の編集（キーボードとスポイト）
const pngB64 = await page.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 100; c.height = 60;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 100, 60);
  x.fillStyle = '#ff0000'; x.fillRect(20, 10, 60, 40);
  return c.toDataURL('image/png').split(',')[1];
});
await page.selectOption('#add-type', 'image');
await page.click('#btn-add');
await page.waitForTimeout(100);
const imgId = await page.evaluate(() => window.__app.project.items.at(-1).id);
await page.setInputFiles(`[data-key="${imgId}:画像:画像ファイル"]`, { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(pngB64, 'base64') });
await page.waitForFunction(id => window.__app.project.items.find(i => i.id === id).src && document.querySelector(`[data-key="${id}:original"]`), imgId);
await page.waitForTimeout(200);

const unnamedImg = await page.evaluate(() => {
  const nameOf = el => el.getAttribute('aria-label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent.trim()) || el.closest('label')?.textContent.trim() || (el.textContent || '').trim();
  return [...document.querySelectorAll('#editor input, #editor select, #editor button, #editor [role=img]')]
    .filter(el => el.getClientRects().length > 0 && el.type !== 'file' || el.type === 'file').filter(el => !nameOf(el)).map(el => el.dataset.key || el.tagName);
});
c('画像の編集欄の操作要素にもアクセシブルネームがある', unnamedImg.length === 0, unnamedImg.join(', '));

const rbKey = `${imgId}:背景の透明化:背景を透明にする`;
await page.focus(`[data-key="${rbKey}"]`);
await page.keyboard.press('Space');
await page.waitForTimeout(100);
let st = await page.evaluate(id => window.__app.project.items.find(i => i.id === id).edits.removeBg, imgId);
c('「背景を透明にする」を Space でオン → 背景色を外周から推定し、フォーカスも残る', st.enabled && st.color === '#ffffff' && (await focused()) === rbKey, JSON.stringify(st));

// 置き換えを追加 → スポイトが自動で有効 → 元画像の赤い部分をクリック
await page.click(`[data-key="${imgId}:色の置き換え:追加"]`);
await page.waitForTimeout(100);
const pickKey = `${imgId}:色の置き換え:1:元の色:pick`;
let pressed = await page.getAttribute(`[data-key="${pickKey}"]`, 'aria-pressed');
c('置き換えを追加するとスポイトが有効になり、元画像にフォーカスが移る', pressed === 'true' && (await focused()) === `${imgId}:original`, `pressed=${pressed} focus=${await focused()}`);
const box = await page.locator(`[data-key="${imgId}:original"]`).boundingBox();
await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5);
await page.waitForTimeout(150);
const from = await page.evaluate(id => window.__app.project.items.find(i => i.id === id).edits.recolors[0].from, imgId);
pressed = await page.getAttribute(`[data-key="${pickKey}"]`, 'aria-pressed');
c('元画像をクリックすると色が入り、スポイトは解除され、ボタンにフォーカスが戻る', from === '#ff0000' && pressed === 'false' && (await focused()) === pickKey, `from=${from} pressed=${pressed} focus=${await focused()}`);

// スポイトを Esc で解除
await page.focus(`[data-key="${pickKey}"]`);
await page.keyboard.press('Enter');
await page.waitForTimeout(100);
pressed = await page.getAttribute(`[data-key="${pickKey}"]`, 'aria-pressed');
await page.keyboard.press('Escape');
await page.waitForTimeout(100);
const pressedAfter = await page.getAttribute(`[data-key="${pickKey}"]`, 'aria-pressed');
c('スポイトは Enter で有効、Esc で解除され、フォーカスがボタンに戻る', pressed === 'true' && pressedAfter === 'false' && (await focused()) === pickKey, `${pressed} → ${pressedAfter} focus=${await focused()}`);

// ---------------------------------------------------------------- 8b. 前照灯・尾灯の編集
await page.selectOption('#add-type', 'lamp');
await page.click('#btn-add');
await page.waitForTimeout(100);
const lampId = await page.evaluate(() => window.__app.project.items.at(-1).id);
const unnamedLamp = await page.evaluate(() => {
  const nameOf = el => el.getAttribute('aria-label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent.trim()) || el.closest('label')?.textContent.trim() || (el.textContent || '').trim();
  return [...document.querySelectorAll('#editor input, #editor select, #editor button')].filter(el => el.getClientRects().length > 0 && !nameOf(el)).map(el => el.dataset.key || el.tagName);
});
c('前照灯の編集欄の操作要素にアクセシブルネームがある', unnamedLamp.length === 0, unnamedLamp.join(', '));
const pairKey = `${lampId}:左右:左右`;
await page.focus(`[data-key="${pairKey}"]`);
await page.selectOption(`[data-key="${pairKey}"]`, 'mirror');
await page.waitForTimeout(100);
let lampSt = await page.evaluate(id => ({ focus: document.activeElement.dataset.key, label: document.querySelector(`[data-key="${id}::組数"]`) ? '組数' : '枚数',
  meta: [...document.querySelectorAll('#item-list li')].at(-1).querySelector('.meta').textContent }), lampId);
c('左右ペアにすると「枚数」が「組数」になり、一覧にも「組」と出て、フォーカスは残る', lampSt.focus === pairKey && lampSt.label === '組数' && /組/.test(lampSt.meta), JSON.stringify(lampSt));
await page.click(`[data-key="${lampId}:ランプ:ランプ:追加"]`);
await page.waitForTimeout(100);
lampSt = await page.evaluate(id => ({ n: window.__app.project.items.find(i => i.id === id).rows[0].lamps.length, focus: document.activeElement.dataset.key }), lampId);
c('「ランプを追加」で 3 灯になり、追加したランプの色欄にフォーカスが移る', lampSt.n === 3 && lampSt.focus === `${lampId}:ランプ:ランプ:3:色`, JSON.stringify(lampSt));
await page.click(`[data-key="${lampId}:ランプ:すべてのランプを尾灯の色にする"]`);
await page.waitForTimeout(100);
lampSt = await page.evaluate(id => window.__app.project.items.find(i => i.id === id).rows[0].lamps.map(l => l.color), lampId);
c('「色をまとめて: 尾灯」で全ランプが尾灯の色になる', lampSt.every(v => v === '#e4261c'), lampSt.join(','));
await page.click(`[data-key="${lampId}:ランプ:ランプ:1:ランプ 1 を削除"]`);
await page.waitForTimeout(100);
lampSt = await page.evaluate(id => ({ n: window.__app.project.items.find(i => i.id === id).rows[0].lamps.length, focus: document.activeElement.dataset.key }), lampId);
c('ランプを削除すると「ランプを追加」にフォーカスが移る', lampSt.n === 2 && lampSt.focus === `${lampId}:ランプ:ランプ:追加`, JSON.stringify(lampSt));

// 段を追加・削除
await page.click(`[data-key="${lampId}:段:追加"]`);
await page.waitForTimeout(100);
lampSt = await page.evaluate(id => ({ rows: window.__app.project.items.find(i => i.id === id).rows.map(r => r.lamps.length + ':' + r.shape), focus: document.activeElement.dataset.key }), lampId);
c('「下に段を追加」で尾灯ラインの段が増え、その色欄にフォーカスが移る', lampSt.rows.length === 2 && lampSt.rows[1] === '1:pill' && lampSt.focus === `${lampId}:段 2（下）:ランプ:1:色`, JSON.stringify(lampSt));
await page.click(`[data-key="${lampId}:段 2（下）:段 2 を削除"]`);
await page.waitForTimeout(100);
lampSt = await page.evaluate(id => ({ rows: window.__app.project.items.find(i => i.id === id).rows.length, focus: document.activeElement.dataset.key }), lampId);
c('段を削除すると 1 段に戻り、「下に段を追加」にフォーカスが移る', lampSt.rows === 1 && lampSt.focus === `${lampId}:段:追加`, JSON.stringify(lampSt));

const shapeKey = `${lampId}:ケース（台座）:形`;
await page.focus(`[data-key="${shapeKey}"]`);
await page.selectOption(`[data-key="${shapeKey}"]`, 'trapezoid');
await page.waitForTimeout(100);
lampSt = await page.evaluate(([id, k]) => ({ focus: document.activeElement.dataset.key, top: !!document.querySelector(`[data-key^="${id}:ケース（台座）:上辺の長さ"]`) }), [lampId, shapeKey]);
c('ケースの形を台形にすると「上辺の長さ」が出て、フォーカスは形の欄に残る', lampSt.focus === shapeKey && lampSt.top, JSON.stringify(lampSt));
await page.selectOption(`[data-key="${shapeKey}"]`, 'parallelogram');
await page.waitForTimeout(100);
lampSt = await page.evaluate(id => ({ skew: !!document.querySelector(`[data-key^="${id}:ケース（台座）:傾き"]`), lampSkew: !!document.querySelector(`[data-key="${id}:ケース（台座）:ランプも同じ角度で傾ける"]`),
  top: !!document.querySelector(`[data-key^="${id}:ケース（台座）:上辺の長さ"]`) }), lampId);
c('平行四辺形にすると「傾き」と「ランプも傾ける」が出て、「上辺の長さ」は消える', lampSt.skew && lampSt.lampSkew && !lampSt.top, JSON.stringify(lampSt));
const rotKey = await page.evaluate(id => document.querySelector(`[data-key^="${id}:全体の配置:全体の回転"]`)?.dataset.key, lampId);
await page.focus(`[data-key="${rotKey}"]`);
await page.keyboard.press('Control+A'); await page.keyboard.type('20'); await page.keyboard.press('Tab');
await page.waitForTimeout(100);
lampSt = await page.evaluate(id => window.__app.project.items.find(i => i.id === id).rotate, lampId);
c('「全体の回転」に 20 を入れて Tab で確定できる', lampSt === 20, String(lampSt));
const unnamedLamp2 = await page.evaluate(() => {
  const nameOf = el => el.getAttribute('aria-label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent.trim()) || el.closest('label')?.textContent.trim() || (el.textContent || '').trim();
  return [...document.querySelectorAll('#editor input, #editor select, #editor button')].filter(el => el.getClientRects().length > 0 && !nameOf(el)).map(el => el.dataset.key || el.tagName);
});
c('形・傾き・回転の入力にもアクセシブルネームがある', unnamedLamp2.length === 0, unnamedLamp2.join(', '));

// ---------------------------------------------------------------- 8b2. 図形シールの編集
await page.selectOption('#add-type', 'drawing');
await page.click('#btn-add');
await page.waitForTimeout(150);
const dId = await page.evaluate(() => window.__app.project.items.at(-1).id);
const ck = `${dId}:図形:キャンバス`;
let dState = await page.evaluate(([id, k]) => { const cv = document.querySelector(`[data-key="${k}"]`);
  const nameOf = el => el.getAttribute('aria-label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent.trim()) || el.closest('label')?.textContent.trim() || (el.textContent || '').trim();
  return { n: window.__app.project.items.at(-1).shapes.length, role: cv?.getAttribute('role'), label: cv?.getAttribute('aria-label'), tab: cv?.tabIndex,
    unnamed: [...document.querySelectorAll('#editor input, #editor select, #editor button')].filter(el => el.getClientRects().length > 0 && !nameOf(el)).map(el => el.dataset.key || el.tagName) }; }, [dId, ck]);
c('図形シールを追加すると、ケースと丸 2 つが入り、キャンバスに操作の説明とキーボードのフォーカスがある', dState.n === 3 && dState.role === 'application' && /矢印キー/.test(dState.label) && dState.tab === 0, JSON.stringify(dState));
c('図形シールの編集欄の操作要素にアクセシブルネームがある', dState.unnamed.length === 0, dState.unnamed.join(', '));
const shapeState = () => page.evaluate(id => { const it = window.__app.project.items.find(i => i.id === id); return it.shapes.map(s => ({ id: s.id, x: s.x, y: s.y, w: s.w, h: s.h, rotate: s.rotate, kind: s.kind, n: s.points?.length })); }, dId);
let dBefore = await shapeState();
await page.focus(`[data-key="${ck}"]`);
await page.keyboard.press('ArrowRight');
await page.keyboard.press('Shift+ArrowDown');
await page.keyboard.press('Alt+ArrowUp');
await page.keyboard.press(']');
await page.waitForTimeout(100);
let dAfter = await shapeState();
const dSel = dBefore.length - 1;   // 一番手前の丸が選ばれている
const W = 6, H = 4;   // 新しい図形シールの寸法
c('キーボード: → で 0.1 mm、Shift+↓ で 1 mm 動き、Alt+↑ で高くなり、] で 1° 回る。フォーカスはキャンバスに残る',
  Math.abs((dAfter[dSel].x - dBefore[dSel].x) * W - 0.1) < 1e-6 && Math.abs((dAfter[dSel].y - dBefore[dSel].y) * H - 1) < 1e-6 && dAfter[dSel].h > dBefore[dSel].h && dAfter[dSel].rotate === 1 && (await focused()) === ck,
  JSON.stringify({ before: dBefore[dSel], after: dAfter[dSel] }));
// マウスでドラッグして動かす（選ばれている丸の中心から右へ 30 px）
const cbox = await page.locator(`[data-key="${ck}"]`).boundingBox();
const dcss = Math.min(330 / W, 250 / H), dpad = 16;
const dcx = cbox.x + dpad + dAfter[dSel].x * W * dcss, dcy = cbox.y + dpad + dAfter[dSel].y * H * dcss;
await page.mouse.move(dcx, dcy); await page.mouse.down(); await page.mouse.move(dcx + 15, dcy, { steps: 3 }); await page.mouse.move(dcx + 30, dcy, { steps: 3 }); await page.mouse.up();
await page.waitForTimeout(150);
const dragged = await shapeState();
c('マウス: 図形をドラッグすると、動かした分だけ移動する', Math.abs((dragged[dSel].x - dAfter[dSel].x) * W * dcss - 30) < 2, `${((dragged[dSel].x - dAfter[dSel].x) * W * dcss).toFixed(1)} px`);
await page.click('#btn-undo');
await page.waitForTimeout(100);
const undone = await shapeState();
c('ドラッグ 1 回分を「元に戻す」1 回で戻せる', Math.abs(undone[dSel].x - dAfter[dSel].x) < 1e-9, `${undone[dSel].x} / ${dAfter[dSel].x}`);
await page.click('#btn-redo');
await page.waitForTimeout(100);
// 三角を追加し、一覧から選び、頂点を数値で動かして頂点を追加する
await page.click(`[data-key="${dId}:図形の編集:＋ 三角"]`);
await page.waitForTimeout(100);
let dTri = (await shapeState()).at(-1);
c('「＋ 三角」で 3 頂点の多角形が手前に追加され、キャンバスにフォーカスが移る', dTri.kind === 'polygon' && dTri.n === 3 && (await focused()) === ck, JSON.stringify(dTri));
await page.click(`[data-key="${dId}:多角形の頂点:頂点を追加"]`);
await page.waitForTimeout(100);
dTri = (await shapeState()).at(-1);
{ const f = await focused(); c('「頂点を追加」で 4 頂点になり、フォーカスはボタンに残る', dTri.n === 4 && f === `${dId}:多角形の頂点:頂点を追加`, JSON.stringify(dTri) + ' focus=' + f); }
await page.focus(`[data-key="${ck}"]`);
await page.keyboard.press('Delete');
await page.waitForTimeout(100);
const afterDel = await shapeState();
c('キャンバスで Delete を押すと選んでいる図形が消え、フォーカスはキャンバスに残る', afterDel.length === dragged.length && (await focused()) === ck, String(afterDel.length));
const shapePickKey = `${dId}:図形:${afterDel[0].id}:選ぶ`;
await page.focus(`[data-key="${shapePickKey}"]`);
await page.keyboard.press('Enter');
await page.waitForTimeout(100);
dState = await page.evaluate(k => ({ pressed: document.querySelector(`[data-key="${k}"]`).getAttribute('aria-pressed'), focus: document.activeElement.dataset.key }), shapePickKey);
c('一覧の図形を Enter で選ぶと、選択中になりフォーカスが残る', dState.pressed === 'true' && dState.focus === shapePickKey, JSON.stringify(dState));
c('「このシールだけ画像で保存」ボタンがある', await page.evaluate(id => !!document.querySelector(`[data-key="${id}::画像で保存"]`), dId));

// 図形の固定: 一覧で固定すると、キャンバスで触っても選ばれず動かず、数値欄と削除が無効になる
let shs = await shapeState();
const lockTarget = shs.at(-1);   // 一番手前の図形
await page.click(`[data-key="${dId}:図形:${lockTarget.id}:選ぶ"]`);
await page.click(`[data-key="${dId}:図形:${lockTarget.id}:固定する"]`);
await page.waitForTimeout(100);
let lk = await page.evaluate(([id, sid]) => ({ locked: window.__app.project.items.find(i => i.id === id).shapes.find(s => s.id === sid).locked,
  pressed: document.querySelector(`[data-key="${id}:図形:${sid}:固定を外す"]`)?.getAttribute('aria-pressed'), focus: document.activeElement.dataset.key,
  del: document.querySelector(`[data-key="${id}:図形:${sid}:削除"]`).disabled, field: document.querySelector(`[data-key^="${id}:選択中の図形:幅 mm"]`).disabled }), [dId, lockTarget.id]);
c('図形を固定すると、ボタンが「固定中」になり、削除と数値欄が無効になる。フォーカスはボタンに残る', lk.locked && lk.pressed === 'true' && lk.del && lk.field && lk.focus === `${dId}:図形:${lockTarget.id}:固定を外す`, JSON.stringify(lk));
await page.focus(`[data-key="${ck}"]`);
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(80);
shs = await shapeState();
c('固定中の図形は矢印キーでも動かない', shs.at(-1).x === lockTarget.x, `${shs.at(-1).x} / ${lockTarget.x}`);
const cb2 = await page.locator(`[data-key="${ck}"]`).boundingBox();
const lx = cb2.x + 16 + lockTarget.x * 6 * Math.min(330 / 6, 250 / 4), ly = cb2.y + 16 + lockTarget.y * 4 * Math.min(330 / 6, 250 / 4);
await page.mouse.move(lx, ly); await page.mouse.down(); await page.mouse.move(lx + 30, ly, { steps: 4 }); await page.mouse.up();
await page.waitForTimeout(120);
shs = await shapeState();
c('固定中の図形はドラッグしても動かない（タップは下の図形に届く）', shs.find(x => x.id === lockTarget.id).x === lockTarget.x, JSON.stringify(shs.find(x => x.id === lockTarget.id)));
await page.click(`[data-key="${dId}:図形:${lockTarget.id}:選ぶ"]`).catch(() => {});
await page.click(`[data-key="${dId}:図形:${lockTarget.id}:固定を外す"]`);
await page.waitForTimeout(100);

// タッチ: まだ選んでいない図形は、1 回目は選ぶだけで動かない
shs = await shapeState();
const other = shs.find(x => x.id !== lockTarget.id && x.kind !== 'rect') || shs[0];
const tch = await page.evaluate(([k, sid, W2, H2]) => {
  const cv = document.querySelector(`[data-key="${k}"]`), r = cv.getBoundingClientRect(), it = window.__app.project.items.at(-1), sh = it.shapes.find(s => s.id === sid);
  const css = Math.min(330 / W2, 250 / H2), x = r.left + 16 + sh.x * W2 * css, y = r.top + 16 + sh.y * H2 * css;
  const ev = (type, dx) => cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x + dx, clientY: y, isPrimary: true }));
  ev('pointerdown', 0); ev('pointermove', 20); ev('pointerup', 20);
  return { x0: sh.x };
}, [ck, other.id, 6, 4]);
await page.waitForTimeout(120);
shs = await shapeState();
const selNow = await page.evaluate(id => document.querySelector(`[data-key^="${id}:図形:"][aria-pressed="true"].shape-pick`)?.dataset.key, dId);
c('タッチ: まだ選んでいない図形は、1 回目のタップで選ぶだけで動かない', shs.find(x => x.id === other.id).x === tch.x0 && selNow === `${dId}:図形:${other.id}:選ぶ`, JSON.stringify({ selNow, x: shs.find(x => x.id === other.id).x, x0: tch.x0 }));

// 画像を図形として重ねる: 縦横比のまま入り、画像の設定欄に名前がある
const png2x1 = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 100; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 200, 100); x.fillStyle = '#1d3f8f'; x.fillRect(40, 20, 120, 60); return c.toDataURL('image/png').split(',')[1]; });
const nBefore = (await shapeState()).length;
await page.setInputFiles('#editor input[aria-label="重ねる画像ファイル"]', { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(png2x1, 'base64') });
await page.waitForFunction(n => window.__app.project.items.at(-1).shapes.length > n, nBefore);
await page.waitForTimeout(200);
const imgSh = (await shapeState()).at(-1);
const imgInfo = await page.evaluate(() => {
  const nameOf = el => el.getAttribute('aria-label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent.trim()) || el.closest('label')?.textContent.trim() || (el.textContent || '').trim();
  return { focus: document.activeElement.dataset.key, unnamed: [...document.querySelectorAll('#editor input, #editor select, #editor button')].filter(el => el.getClientRects().length > 0 && !nameOf(el)).map(el => el.dataset.key || el.type),
    hasRemove: [...document.querySelectorAll('#editor label')].some(l => l.textContent.includes('背景を透明にする')) };
});
c('「＋ 画像」で画像が縦横比のまま（2:1）手前に入り、キャンバスにフォーカスが移る', imgSh.kind === 'image' && Math.abs((imgSh.w * W) / (imgSh.h * H) - 2) < 0.01 && imgInfo.focus === ck, JSON.stringify({ imgSh, f: imgInfo.focus }));
c('画像の欄（差し替え・背景の透明化・切り詰め・縦横比）に名前がある', imgInfo.unnamed.length === 0 && imgInfo.hasRemove, imgInfo.unnamed.join(', '));

// シールの固定: 一覧で L を押すと固定され、Delete でも消えず、編集欄が無効になる
const itemKey = `item:${dId}`;
const nItems = await page.evaluate(() => window.__app.project.items.length);
await page.focus(`[data-key="${itemKey}"]`);
await page.keyboard.press('l');
await page.waitForTimeout(100);
await page.keyboard.press('Delete');
await page.waitForTimeout(100);
lk = await page.evaluate(([id, n]) => ({ n: window.__app.project.items.length, locked: window.__app.project.items.find(i => i.id === id)?.locked,
  disabled: [...document.querySelectorAll('#editor input, #editor select, #editor button')].filter(el => !el.disabled).map(el => el.dataset.key || el.textContent),
  canvasTab: document.querySelector(`#editor canvas.shape-canvas`)?.tabIndex }), [dId, nItems]);
c('シールを L で固定すると、Delete でも消えず、編集欄は「固定を外す」以外すべて無効になる', lk.n === nItems && lk.locked && lk.disabled.length === 1 && lk.disabled[0] === `${dId}:固定を外す` && lk.canvasTab === -1, JSON.stringify(lk));
await page.click(`[data-key="${dId}:固定を外す"]`);
await page.waitForTimeout(100);
lk = await page.evaluate(id => ({ locked: window.__app.project.items.find(i => i.id === id).locked, focus: document.activeElement.dataset.key }), dId);
c('「固定を外す」で編集できるようになり、フォーカスは「このシールを固定する」に移る', !lk.locked && lk.focus === `${dId}:固定する`, JSON.stringify(lk));

// ---------------------------------------------------------------- 8c. プリセットの選択画面
await page.focus('#btn-preset');
await page.keyboard.press('Enter');
await page.waitForTimeout(100);
let pd = await page.evaluate(() => ({ open: document.getElementById('preset-dialog').open, focus: document.activeElement.dataset.preset,
  nav: document.querySelectorAll('#preset-nav a').length, unnamed: [...document.querySelectorAll('#preset-list button')].filter(b => !b.textContent.trim()).length,
  headings: [...document.querySelectorAll('#preset-list h3')].map(h => h.textContent) }));
c('「プリセットから選ぶ」で選択画面が開き、最初のプリセットにフォーカスが移る', pd.open && !!pd.focus, JSON.stringify(pd));
c('プリセットはカテゴリの見出しごとに並び、カテゴリへ飛ぶリンクと名前がある', pd.nav === 7 && pd.headings.length === 7 && pd.unnamed === 0, pd.headings.join(' / '));
await page.click('#preset-nav a:nth-child(3)');
pd = await page.evaluate(() => document.activeElement.closest('section')?.id);
c('カテゴリのリンクでその最初のプリセットにフォーカスが移る', pd === 'preset-cat-lamp-combo', pd);
const before = await page.evaluate(() => window.__app.project.items.length);
await page.keyboard.press('Enter');
await page.waitForTimeout(150);
pd = await page.evaluate(n => ({ added: window.__app.project.items.length - n, open: document.getElementById('preset-dialog').open, focus: document.activeElement.dataset.key,
  last: 'item:' + window.__app.project.items.at(-1).id }), before);
c('Enter で追加され、画面が閉じて、追加したシールにフォーカスが移る', pd.added === 1 && !pd.open && pd.focus === pd.last, JSON.stringify(pd));
await page.click('#btn-preset');
await page.keyboard.press('Escape');
await page.waitForTimeout(50);
c('Escape で閉じると「プリセットから選ぶ」にフォーカスが戻る', (await focused()) === '#btn-preset');

// ---------------------------------------------------------------- 9. 色補正ダイアログ
await page.addScriptTag({ content: SIM_SRC });
const shot = await page.evaluate(async () => {
  const cal = await import('./js/colorcal.js');
  const ex = await import('./js/export.js');
  const app = window.__app, p = app.project;
  const chart = ex.chartCanvas(p, 150);
  const s = 150 / 25.4, k = p.scaleK / 100, W = p.paper.w, H = p.paper.h;
  const f = cal.chartFrame(app.layout().area);
  const toPx = (u, v) => { const x = (f.x + u * f.w) * s, y = (f.y + v * f.h) * s; return [W * s / 2 + (x - W * s / 2) * k, H * s / 2 + (y - H * s / 2) * k]; };
  const { photo, pts } = window.__sim.shoot(chart, [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => toPx(u, v)));
  return { b64: photo.toDataURL('image/png').split(',')[1], w: photo.width, h: photo.height, pts };
});
let ccState = await page.evaluate(() => [document.getElementById('cc-enabled').disabled, document.getElementById('cc-status').textContent]);
c('補正がないうちは「色補正をかける」は押せず、作り方を案内する', ccState[0] === true && ccState[1].includes('まだ補正はありません'), ccState[1]);
await page.focus('#btn-cc-setup');
await page.keyboard.press('Enter');
c('「色見本から補正を作る」でダイアログが開く', await page.evaluate(() => document.getElementById('color-dialog').open));

// --- 目で合わせる（既定）: 合成プリンタの印刷を「見た目どおりに一番近い候補を選ぶ人」を模す
let vs = await page.evaluate(() => ({ visual: !document.getElementById('cc-visual').hidden, photo: !document.getElementById('cc-photo-mode').hidden,
  pressed: document.getElementById('cc-mode-visual').getAttribute('aria-pressed'), n: document.querySelectorAll('#cc-v-grid button').length,
  prog: document.getElementById('cc-v-progress').textContent }));
c('既定は「目で見て合わせる」で、3×3 の候補と何番のマスかが表示される', vs.visual && !vs.photo && vs.pressed === 'true' && vs.n === 9 && /印刷の \d+ 番/.test(vs.prog), JSON.stringify(vs));
const vNames = await page.evaluate(() => [...document.querySelectorAll('#cc-v-grid button')].map(b => b.getAttribute('aria-label')));
c('候補のボタンにはそれぞれ名前（明るい・鮮やか 等）がある', vNames.every(Boolean) && new Set(vNames).size === 9, vNames.join(' / '));
const vStops = await page.evaluate(() => [...document.querySelectorAll('#cc-v-grid button')].filter(b => b.tabIndex === 0).length);
c('候補は Tab 停止 1 つ（矢印キーで移動）', vStops === 1);
// キーボードで候補を移動して選ぶ
await page.locator('#cc-v-grid button[tabindex="0"]').focus();
await page.keyboard.press('ArrowUp');
let fl = await page.evaluate(() => document.activeElement.getAttribute('aria-label'));
c('↑ で上（明るい）の候補に移る', /明るい/.test(fl), fl);
await page.keyboard.press('ArrowDown');
await page.keyboard.press('Enter');     // 真ん中 = いまの色が一番近い → 細かい段階へ
vs = await page.evaluate(() => ({ prog: document.getElementById('cc-v-progress').textContent, focus: document.activeElement.getAttribute('aria-label') }));
c('真ん中を Enter で選ぶと候補の幅が細かくなり、フォーカスは真ん中に残る', /候補の幅: 中くらい/.test(vs.prog) && /真ん中/.test(vs.focus), JSON.stringify(vs));
// スライダー: 名前と読み上げ値があり、動かすと候補の真ん中の色が変わる
const sl = await page.evaluate(() => ['l', 'c', 'h'].map(id => { const el = document.getElementById('cc-s-' + id);
  return { label: document.querySelector(`label[for="cc-s-${id}"]`)?.textContent, valuetext: el.getAttribute('aria-valuetext'), disabled: el.disabled }; }));
c('スライダー 3 本に名前と読み上げ用の値がある', sl.every(x => x.label && x.valuetext && !x.disabled), JSON.stringify(sl));
const centerBefore = await page.evaluate(() => document.querySelector('#cc-v-grid button.center').style.background);
await page.focus('#cc-s-l');
for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowLeft');
await page.waitForTimeout(50);
const centerAfter = await page.evaluate(() => ({ bg: document.querySelector('#cc-v-grid button.center').style.background, focus: document.activeElement.id, prog: document.getElementById('cc-v-progress').textContent }));
c('明るさのスライダーを ← で動かすと真ん中の色が暗くなり、フォーカスはスライダーに残る', centerAfter.bg !== centerBefore && centerAfter.focus === 'cc-s-l', JSON.stringify({ centerBefore, ...centerAfter }));
await page.click('#btn-cc-v-restart');
// 12 マスを人の代わりに選ぶ（一番近い候補。差がわずかなら真ん中）
const vres = await page.evaluate(async () => {
  const cal = await import('./js/colorcal.js');
  const w = window.__sim.printer([255, 255, 255]);
  const seen = rgb => window.__sim.printer(rgb).map((v, i) => Math.min(255, v * 255 / w[i]));
  const ui = window.__app.colorUI; let clicks = 0;
  while (!ui.state.v.finished && clicks < 400) {
    const st = ui.state.v.st, g = cal.visualGrid(st), goal = seen(st.target);
    let best = 4, bd = cal.deltaE(g[4], goal);
    g.forEach((c, k) => { const d = cal.deltaE(c, goal); if (d < bd - 0.3) { bd = d; best = k; } });
    document.querySelectorAll('#cc-v-grid button')[best].click(); clicks++;
  }
  return { clicks, finished: ui.state.v.finished, res: document.getElementById('cc-result').textContent, use: !document.getElementById('btn-cc-use').hidden,
    sw: document.querySelectorAll('#cc-swatches span').length, focus: document.activeElement.id };
});
const vm = vres.res.match(/ΔE）は\s*([\d.]+)、補正後の推定は\s*([\d.]+)/);
c('12 マスを選び終えると結果が出て、補正でずれが縮む', vres.finished && vm && Number(vm[2]) < Number(vm[1]) * 0.6 && vres.use && vres.sw === 12, `${vres.clicks} 回の選択、${vres.res}`);
c('選び終えると「この補正を使う」にフォーカスが移る', vres.focus === 'btn-cc-use', vres.focus);
await page.click('#btn-cc-v-back');
vs = await page.evaluate(() => ({ prog: document.getElementById('cc-v-progress').textContent, use: document.getElementById('cc-step4').hidden }));
c('「前のマスに戻る」で最後のマスを選び直せる（結果は一度消える）', /12 \/ 12 マス目/.test(vs.prog) && vs.use, JSON.stringify(vs));
await page.click('#btn-cc-v-accept');

// --- 写真・スキャンで読み取る
await page.click('#cc-mode-photo');
vs = await page.evaluate(() => ({ visual: !document.getElementById('cc-visual').hidden, photo: !document.getElementById('cc-photo-mode').hidden, step4: document.getElementById('cc-step4').hidden }));
c('「写真・スキャンで読み取る」に切り替えると写真の手順だけが出る（目で合わせた結果は混ざらない）', !vs.visual && vs.photo && vs.step4, JSON.stringify(vs));
await page.setInputFiles('#cc-photo', { name: 'chart.png', mimeType: 'image/png', buffer: Buffer.from(shot.b64, 'base64') });
await page.waitForFunction(() => !document.getElementById('cc-step3').hidden);
c('写真を取り込むとマーク指定の画面に進み、画像にフォーカスが移る', (await focused()) === '#cc-canvas');

const clickPhoto = async ([x, y]) => {
  const loc = page.locator('#cc-canvas');
  const b = await loc.boundingBox();
  await loc.click({ position: { x: x / shot.w * b.width, y: y / shot.h * b.height } });
};
// わざと 1 と 2 を逆に指定 → 案内が出る
await clickPhoto(shot.pts[1]); await clickPhoto(shot.pts[0]); await clickPhoto(shot.pts[2]); await clickPhoto(shot.pts[3]);
let instr = await page.textContent('#cc-instr');
c('マークの順番を間違えると、正しい順番を案内する', /順番/.test(instr) && await page.evaluate(() => document.getElementById('cc-step4').hidden), instr);
await page.click('#btn-cc-reset');
// 少しずらしてクリック（中心への吸着を確かめる）
for (const [x, y] of shot.pts) await clickPhoto([x + 6, y + 4]);
await page.waitForFunction(() => !document.getElementById('cc-step4').hidden);
const res = await page.textContent('#cc-result');
const m = res.match(/ΔE）は\s*([\d.]+)、補正後の推定は\s*([\d.]+)/);
c('4 点を指定すると結果が出て、補正でずれが縮む', m && Number(m[2]) < Number(m[1]) * 0.5, res);

// キーボード: 1 で点を選び、矢印で動かす
await page.focus('#cc-canvas');
const before1 = await page.evaluate(() => window.__app.colorUI.state.pts[0].slice());
await page.keyboard.press('1');
await page.keyboard.press('Shift+ArrowRight');
const after1 = await page.evaluate(() => window.__app.colorUI.state.pts[0].slice());
c('キーボード: 1 で点を選び、Shift+→ で大きく動かせる', after1[0] - before1[0] > 5 && Math.abs(after1[1] - before1[1]) < 0.01, `${before1.map(v => v.toFixed(1))} → ${after1.map(v => v.toFixed(1))}`);
await page.keyboard.press('Enter');   // マークに合わせ直す
const snapped = await page.evaluate(() => window.__app.colorUI.state.pts[0].slice());
c('キーボード: Enter で近くのマークの中心に合わせ直す', Math.hypot(snapped[0] - shot.pts[0][0], snapped[1] - shot.pts[0][1]) < 3, snapped.map(v => v.toFixed(1)).join(','));

await page.click('#btn-cc-use');
await page.waitForTimeout(100);
ccState = await page.evaluate(() => ({ open: document.getElementById('color-dialog').open, en: window.__app.project.colorCorr.enabled, prof: !!window.__app.project.colorCorr.profile,
  checked: document.getElementById('cc-enabled').checked, status: document.getElementById('cc-status').textContent }));
c('「この補正を使う」で補正が有効になり、ダイアログが閉じ、状態が表示される', !ccState.open && ccState.en && ccState.prof && ccState.checked && /ΔE/.test(ccState.status), JSON.stringify(ccState));
c('ダイアログを閉じるとフォーカスが「色見本から補正を作る」に戻る', (await focused()) === '#btn-cc-setup');
await page.focus('#cc-enabled');
await page.keyboard.press('Space');
await page.waitForTimeout(50);
// 画像ファイルに色補正をかける（補正があるときだけ押せる）
const filesBtn = await page.evaluate(() => !document.getElementById('btn-cc-files').disabled);
c('補正を作ると「画像ファイルに色補正をかける」が押せる', filesBtn);
const pngs = await page.evaluate(async () => {
  const mk = async col => { const c = document.createElement('canvas'); c.width = 30; c.height = 20; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 30, 20); x.fillStyle = col; x.fillRect(5, 5, 20, 10);
    return c.toDataURL('image/png').split(',')[1]; };
  return [await mk('#c8102e'), await mk('#1d3f8f')];
});
await page.setInputFiles('#cc-files', [{ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(pngs[0], 'base64') }, { name: 'b.png', mimeType: 'image/png', buffer: Buffer.from(pngs[1], 'base64') }]);
await page.waitForFunction(() => document.getElementById('cc-files-dialog').open);
const fd = await page.evaluate(() => ({ entries: document.querySelectorAll('#cc-files-list .cc-file').length, focus: document.activeElement.id,
  names: [...document.querySelectorAll('#cc-files-list button')].map(b => b.getAttribute('aria-label')), imgs: [...document.querySelectorAll('#cc-files-list canvas')].map(c => c.getAttribute('aria-label')) }));
c('画像を 2 枚選ぶと、補正前後を並べた画面が開き、「すべて保存」にフォーカスが移る', fd.entries === 2 && fd.focus === 'btn-cc-files-all', JSON.stringify(fd));
c('保存ボタンと補正前後の画像に名前がある', fd.names.every(n => /_color\.png/.test(n)) && fd.imgs.length === 4 && fd.imgs.every(Boolean), fd.names.join(' / '));
await page.keyboard.press('Escape');
await page.waitForTimeout(50);

c('「書き出しに色補正をかける」を Space でオフにでき、フォーカスが残る', !(await page.evaluate(() => window.__app.project.colorCorr.enabled)) && (await focused()) === '#cc-enabled');

// ---------------------------------------------------------------- 10. モバイル幅: 編集 / プレビュー切替
await page.setViewportSize({ width: 400, height: 800 });
await page.waitForTimeout(100);
const vis = () => page.evaluate(() => ({
  panel: document.querySelector('.panel').getClientRects().length > 0,
  preview: document.querySelector('.preview').getClientRects().length > 0,
  bar: document.querySelector('.view-switch').getClientRects().length > 0,
  pressed: document.getElementById('view-preview').getAttribute('aria-pressed'),
  scrollW: document.documentElement.scrollWidth <= window.innerWidth,
}));
let v = await vis();
c('モバイル幅では切替バーが出て、初期状態はプレビュー非表示', v.bar && v.panel && !v.preview && v.pressed === 'false', JSON.stringify(v));
c('モバイル幅で横スクロールが出ない', v.scrollW);
await page.click('#view-preview');
await page.waitForTimeout(100);
v = await vis();
const canvasDrawn = await page.evaluate(() => document.getElementById('preview').width > 0 && document.getElementById('preview').getBoundingClientRect().width > 100);
c('「プレビュー」でプレビューだけが表示され、キャンバスが描画される', !v.panel && v.preview && v.pressed === 'true' && canvasDrawn, JSON.stringify(v));
await page.focus('#view-preview');
await page.keyboard.press('ArrowLeft');
await page.waitForTimeout(50);
v = await vis();
c('← キーで「編集」に戻り、フォーカスも移る', v.panel && !v.preview && (await focused()) === '#view-edit', JSON.stringify(v));
await page.reload();
await page.waitForFunction(() => window.__app && document.querySelectorAll('#item-list li').length > 0);
await page.click('#view-preview');
await page.reload();
await page.waitForFunction(() => window.__app && document.querySelectorAll('#item-list li').length > 0);
v = await vis();
c('選んだ表示が再読み込み後も保持される', v.preview && !v.panel, JSON.stringify(v));
await page.setViewportSize({ width: 1400, height: 900 });
await page.waitForTimeout(100);
v = await vis();
c('デスクトップ幅に戻すと両方表示され、切替バーは消える', v.panel && v.preview && !v.bar, JSON.stringify(v));

c('エラーなし', errors.length === 0, errors.join(' | '));
await close();
process.exit(checker.failed ? 1 : 0);
