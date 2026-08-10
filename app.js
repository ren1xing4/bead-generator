/* 拼豆图纸生成器核心逻辑 */
'use strict';

/* ========== 色号库初始化 ========== */
const SERIES_COLOR = {
  A: '#2ecc71', B: '#3498db', C: '#9b59b6', D: '#fd79a8',
  E: '#e74c3c', F: '#e67e22', G: '#95a5a6', H: '#a2845e', M: '#8395a7'
};

// 可用的色号列表（过滤掉 RGB 为 null 的）
let palette = [];
for (const [code, rgb] of Object.entries(BEAD_COLORS)) {
  if (rgb) palette.push({ code, rgb: [...rgb] });
}
// 预计算 LAB
let paletteLab = palette.map(c => ({ code: c.code, rgb: c.rgb, lab: rgbToLab(c.rgb[0], c.rgb[1], c.rgb[2]) }));

document.getElementById('colorCount').textContent = palette.length;

/* ========== 颜色工具：sRGB -> LAB ========== */
function rgbToLab(r, g, b) {
  let r1 = r / 255, g1 = g / 255, b1 = b / 255;
  r1 = r1 > 0.04045 ? Math.pow((r1 + 0.055) / 1.055, 2.4) : r1 / 12.92;
  g1 = g1 > 0.04045 ? Math.pow((g1 + 0.055) / 1.055, 2.4) : g1 / 12.92;
  b1 = b1 > 0.04045 ? Math.pow((b1 + 0.055) / 1.055, 2.4) : b1 / 12.92;
  let x = (r1 * 0.4124 + g1 * 0.3576 + b1 * 0.1805) / 0.95047;
  let y = (r1 * 0.2126 + g1 * 0.7152 + b1 * 0.0722) / 1.0;
  let z = (r1 * 0.0193 + g1 * 0.1192 + b1 * 0.9505) / 1.08883;
  const f = t => t > 0.008856 ? Math.cbrt(t) : (7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function deltaE(l1, l2) {
  const dL = l1[0] - l2[0], da = l1[1] - l2[1], db = l1[2] - l2[2];
  return Math.sqrt(dL * dL + da * da + db * db);
}
// 用更接近人眼的加权 ΔE2000 简化版（对低饱和区做补偿）
function deltaE2000(lab1, lab2) {
  const [L1, a1, b1] = lab1, [L2, a2, b2] = lab2;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
  const Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const h1p = C1p ? Math.atan2(b1, a1p) * 180 / Math.PI : 0;
  const h2p = C2p ? Math.atan2(b2, a2p) * 180 / Math.PI : 0;
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = h2p - h1p;
  if (C1p * C2p === 0) dhp = 0;
  else if (dhp > 180) dhp -= 360;
  else if (dhp < -180) dhp += 360;
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * Math.PI / 360);
  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p === 0) hbp = h1p + h2p;
  else if (Math.abs(h1p - h2p) > 180) hbp = (h1p + h2p + 360) / 2;
  else hbp = (h1p + h2p) / 2;
  const T = 1 - 0.17 * Math.cos((hbp - 30) * Math.PI / 180) + 0.24 * Math.cos(2 * hbp * Math.PI / 180)
          + 0.32 * Math.cos((3 * hbp + 6) * Math.PI / 180) - 0.20 * Math.cos((4 * hbp - 63) * Math.PI / 180);
  const SL = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const SC = 1 + 0.045 * Cbp;
  const SH = 1 + 0.015 * Cbp * T;
  const RT = -2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7)) * Math.sin(60 * Math.exp(-Math.pow((hbp - 275) / 25, 2)) * Math.PI / 180);
  const dE = Math.sqrt(
    (dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2
    + RT * (dCp / SC) * (dHp / SH)
  );
  return dE;
}
function matchColor(r, g, b) {
  const lab = rgbToLab(r, g, b);
  let best = null, bestD = Infinity;
  for (const c of paletteLab) {
    const d = deltaE2000(lab, c.lab);
    if (d < bestD) { bestD = d; best = c; }
  }
  return { code: best.code, rgb: best.rgb, dE: bestD };
}

/* ========== 状态 ========== */
let sourceImage = null;      // Image 对象
let sourceData = null;       // ImageData（原始像素）
let grid = null;             // 生成的图纸 [{code, rgb}...] 宽×高
let gridW = 0, gridH = 0;
let selectedCell = null;     // 编辑模式选中的格子 {x, y}

/* ========== 图片上传 ========== */
const drop = document.getElementById('drop');
const fileInput = document.getElementById('fileInput');
const genBtn = document.getElementById('genBtn');

drop.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', e => { if (e.target.files[0]) loadFile(e.target.files[0]); });
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('dragover'); });
drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
drop.addEventListener('drop', e => {
  e.preventDefault();
  drop.classList.remove('dragover');
  const f = e.dataTransfer.files[0];
  if (f && f.type.startsWith('image/')) loadFile(f);
});

function loadFile(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    sourceImage = img;
    const info = document.getElementById('imgInfo');
    info.style.display = 'block';
    info.innerHTML = `已载入：<b>${file.name}</b><br>原始尺寸：${img.naturalWidth} × ${img.naturalHeight}px`;
    genBtn.disabled = false;
    updateAspectInfo();
    // 锁定比例时，自动把尺寸调整为原图比例（以当前宽度为基准）
    if (document.getElementById('lockAspect').checked) applyAspect();
  };
  img.src = url;
}

/* ========== 原图比例锁定 ========== */
const widthInput = document.getElementById('width');
const heightInput = document.getElementById('height');
const lockAspectEl = document.getElementById('lockAspect');
const aspectInfo = document.getElementById('aspectInfo');

// 更新比例提示（显示原图比例和当前图纸比例是否一致）
function updateAspectInfo() {
  if (!sourceImage) return;
  const w = sourceImage.naturalWidth, h = sourceImage.naturalHeight;
  const g = (a, b) => { while (b) { [a, b] = [b, a % b]; } return a || 1; };
  const gcd = g(w, h);
  const cw = parseInt(widthInput.value) || 1, ch = parseInt(heightInput.value) || 1;
  const same = Math.abs(cw / ch - w / h) < 0.02;
  aspectInfo.style.display = 'block';
  aspectInfo.innerHTML = `原图比例 <b>${w / gcd}:${h / gcd}</b>（${w}×${h}px） · 图纸 ${cw}:${ch} ${same ? '✅ 一致' : '⚠️ 不一致'}`;
}

// 锁定联动：改宽度 → 高度按比例同步；改高度 → 宽度按比例同步
function syncAspect(changed) {
  if (!lockAspectEl.checked || !sourceImage) return;
  const w = sourceImage.naturalWidth, h = sourceImage.naturalHeight;
  if (changed === 'width') {
    const v = parseInt(widthInput.value) || 1;
    heightInput.value = Math.max(1, Math.min(200, Math.round(v * h / w)));
  } else if (changed === 'height') {
    const v = parseInt(heightInput.value) || 1;
    widthInput.value = Math.max(1, Math.min(200, Math.round(v * w / h)));
  }
  updateAspectInfo();
}

// 一键重算：以当前宽度为基准，按原图比例算高度
function applyAspect() {
  if (!sourceImage) { alert('请先上传图片'); return; }
  const w = sourceImage.naturalWidth, h = sourceImage.naturalHeight;
  const v = parseInt(widthInput.value) || 50;
  widthInput.value = Math.max(1, Math.min(200, v));
  heightInput.value = Math.max(1, Math.min(200, Math.round(v * h / w)));
  updateAspectInfo();
}

widthInput.addEventListener('input', () => { syncAspect('width'); });
heightInput.addEventListener('input', () => { syncAspect('height'); });
lockAspectEl.addEventListener('change', () => { updateAspectInfo(); });

/* ========== 尺寸预设 ========== */
function setPreset(w, h) {
  document.getElementById('width').value = w;
  document.getElementById('height').value = h;
  updateAspectInfo();
  // 锁定比例时，按宽度为准同步高度
  if (lockAspectEl.checked && sourceImage) syncAspect('width');
}

/* ========== 生成图纸 ========== */
function samplePixels() {
  const W = gridW, H = gridH;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;   // 平滑缩放
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceImage, 0, 0, W, H);
  return ctx.getImageData(0, 0, W, H);
}

document.getElementById('genBtn').addEventListener('click', () => {
  if (!sourceImage) return;
  // 锁定比例时，生成前再同步一次（以宽度为准）
  if (lockAspectEl.checked) syncAspect('width');
  gridW = parseInt(document.getElementById('width').value) || 50;
  gridH = parseInt(document.getElementById('height').value) || 50;
  gridW = Math.max(1, Math.min(200, gridW));
  gridH = Math.max(1, Math.min(200, gridH));

  const useAvg = document.getElementById('useAvg').checked;
  const full = document.createElement('canvas');
  full.width = gridW * 3; full.height = gridH * 3;   // 放大采样提高精度
  const fctx = full.getContext('2d', { willReadFrequently: true });
  fctx.imageSmoothingEnabled = true;
  fctx.imageSmoothingQuality = 'high';
  fctx.drawImage(sourceImage, 0, 0, gridW * 3, gridH * 3);
  const data = fctx.getImageData(0, 0, gridW * 3, gridH * 3).data;

  // 每个豆格：取 3×3 块的平均色（或中心 1px）
  grid = [];
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      let r = 0, g = 0, b = 0, n = 0;
      const off = 1;   // 3×3 块的中心
      for (let dy = -off; dy <= off; dy++) {
        for (let dx = -off; dx <= off; dx++) {
          const px = gx * 3 + 1 + dx, py = gy * 3 + 1 + dy;
          const idx = (py * gridW * 3 + px) * 4;
          if (!useAvg && dx === 0 && dy === 0) { r = data[idx]; g = data[idx+1]; b = data[idx+2]; n = 1; break; }
          r += data[idx]; g += data[idx+1]; b += data[idx+2]; n++;
        }
        if (!useAvg && n === 1) break;
      }
      r /= n; g /= n; b /= n;
      const m = matchColor(Math.round(r), Math.round(g), Math.round(b));
      grid.push({ code: m.code, rgb: m.rgb, dE: m.dE, src: [Math.round(r), Math.round(g), Math.round(b)] });
    }
  }
  // ④ 减少杂色：先限制用色数，再去除孤立杂点
  applyColorLimit();
  if (document.getElementById('denoise').checked) denoiseGrid();
  drawChart();
});

/* ========== 减少杂色 ========== */
// 限制用色数：保留用量最多的前 N 种色号，其余格子用保留色号重新匹配
function applyColorLimit() {
  const enable = document.getElementById('limitColors').checked;
  const maxN = parseInt(document.getElementById('maxColors').value) || 16;
  if (!enable) return;
  const count = {};
  for (const it of grid) count[it.code] = (count[it.code] || 0) + 1;
  const sorted = Object.entries(count).sort((a, b) => b[1] - a[1]);
  if (sorted.length <= maxN) return;
  const allowedCodes = new Set(sorted.slice(0, maxN).map(e => e[0]));
  const allowedSet = palette
    .filter(p => allowedCodes.has(p.code))
    .map(p => ({ code: p.code, rgb: p.rgb, lab: rgbToLab(p.rgb[0], p.rgb[1], p.rgb[2]) }));
  for (const it of grid) {
    if (allowedCodes.has(it.code)) continue;
    const m = matchWithSet(it.src[0], it.src[1], it.src[2], allowedSet);
    it.code = m.code; it.rgb = m.rgb; it.dE = m.dE;
  }
}

function matchWithSet(r, g, b, set) {
  const lab = rgbToLab(r, g, b);
  let best = null, bestD = Infinity;
  for (const c of set) {
    const d = deltaE2000(lab, c.lab);
    if (d < bestD) { bestD = d; best = c; }
  }
  return { code: best.code, rgb: best.rgb, dE: bestD };
}

// 去除孤立杂点：若某格子与周围 8 格中 ≥5 格的颜色都不同，则同化成周围主色
function denoiseGrid() {
  const W = gridW, H = gridH;
  for (let pass = 0; pass < 2; pass++) {
    const codes = grid.map(g => g.code);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const me = codes[y * W + x];
        const counts = {};
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const c = codes[ny * W + nx];
            counts[c] = (counts[c] || 0) + 1;
          }
        }
        let best = null, bestN = 0;
        for (const [c, n] of Object.entries(counts)) {
          if (n > bestN) { bestN = n; best = c; }
        }
        if (best && bestN >= 5 && best !== me) {
          const it = grid[y * W + x];
          it.code = best;
          const rgb = BEAD_COLORS[best];
          if (rgb) it.rgb = [...rgb];
        }
      }
    }
  }
}

// 用色数滑块联动显示
const maxColorsEl = document.getElementById('maxColors');
const maxColorsVal = document.getElementById('maxColorsVal');
maxColorsEl.addEventListener('input', () => { maxColorsVal.textContent = maxColorsEl.value; });

// 参考线参数变化时自动重绘
document.getElementById('guideStep').addEventListener('input', () => drawChart());
document.getElementById('showGuide').addEventListener('change', () => drawChart());

/* ========== 绘制图纸 ========== */
function drawChart() {
  if (!grid || !grid.length) return;
  const cell = parseInt(document.getElementById('cellSize').value) || 36;
  const showLabel = document.getElementById('showLabel').checked;
  const showBorder = document.getElementById('showBorder').checked;
  const canvas = document.createElement('canvas');
  canvas.width = gridW * cell;
  canvas.height = gridH * cell;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const fontSize = Math.max(7, Math.round(cell * 0.30));
  ctx.font = `bold ${fontSize}px "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const item = grid[gy * gridW + gx];
      const rgb = BEAD_COLORS[item.code] || item.rgb;   // 以色号为准（去噪后颜色同步）
      const x = gx * cell, y = gy * cell;
      ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      // 圆角方块模拟拼豆
      const r = Math.max(2, cell * 0.12);
      roundRect(ctx, x + 0.5, y + 0.5, cell - 1, cell - 1, r);
      ctx.fill();
      if (showLabel) {
        const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
        if (lum > 248) {
          // 纯白/近白格子不显示色号（白底上写白字看不清，白色用量可从用料清单查）
        } else {
          // 自动选择文字颜色（亮底深字，暗底白字）
          ctx.fillStyle = lum > 150 ? '#333' : '#fff';
          ctx.fillText(item.code, x + cell / 2, y + cell / 2 + 0.5);
        }
      }
      if (showBorder) {
        ctx.strokeStyle = 'rgba(0,0,0,0.12)';
        ctx.lineWidth = 0.6;
        ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
      }
    }
  }

  // 参考线：每隔 step 格画一条粗线（默认每 10 格），方便定位数格子
  if (document.getElementById('showGuide').checked) {
    const step = parseInt(document.getElementById('guideStep').value) || 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let gx = 0; gx <= gridW; gx += step) {
      const px = gx * cell;
      ctx.moveTo(px + 0.5, 0);
      ctx.lineTo(px + 0.5, canvas.height);
    }
    for (let gy = 0; gy <= gridH; gy += step) {
      const py = gy * cell;
      ctx.moveTo(0, py + 0.5);
      ctx.lineTo(canvas.width, py + 0.5);
    }
    ctx.stroke();
  }

  // 编辑模式：选中格高亮（红色粗框）
  if (selectedCell) {
    ctx.strokeStyle = '#ff4757';
    ctx.lineWidth = Math.max(2, cell * 0.10);
    ctx.strokeRect(selectedCell.x * cell + 1.5, selectedCell.y * cell + 1.5, cell - 3, cell - 3);
    // 再画一层白色细线让高亮更醒目（深色格子上红色可能看不清）
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(selectedCell.x * cell + 4, selectedCell.y * cell + 4, cell - 8, cell - 8);
  }

  // 点击格子进入编辑
  canvas.addEventListener('click', onCanvasClick);

  const box = document.getElementById('chartBox');
  box.innerHTML = '';
  box.appendChild(canvas);

  // 统计
  const count = {};
  for (const it of grid) count[it.code] = (count[it.code] || 0) + 1;
  const total = grid.length;
  const entries = Object.entries(count).sort((a, b) => b[1] - a[1]);
  const stats = document.getElementById('statsBox');
  stats.innerHTML = `总豆数：<b>${total}</b> 颗（${gridW}×${gridH}） · 用色：<b>${entries.length}</b> 种 · 最大色号差 ΔE：<b>${Math.max(...grid.map(i => i.dE)).toFixed(1)}</b>（越小越接近原图）`;

  // 用料清单
  const tbody = document.querySelector('#usageTable tbody');
  tbody.innerHTML = '';
  for (const [code, num] of entries) {
    const rgb = BEAD_COLORS[code];
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><b>${code}</b></td>
      <td><span class="swatch" style="background:rgb(${rgb[0]},${rgb[1]},${rgb[2]})"></span>${rgb[0]},${rgb[1]},${rgb[2]}</td>
      <td>${num}</td>
      <td>${(num / total * 100).toFixed(1)}%</td>`;
    tbody.appendChild(tr);
  }
  document.getElementById('usageBox').style.display = 'block';
  document.getElementById('downloadBtn').style.display = 'inline-block';
  document.getElementById('downloadUsage').style.display = 'inline-block';

  // 保存 canvas 供下载
  window._chartCanvas = canvas;
  window._usageEntries = entries;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ========== 图纸编辑（点击格子换色号） ========== */
function onCanvasClick(e) {
  const canvas = e.currentTarget;
  const rect = canvas.getBoundingClientRect();
  const gx = Math.floor((e.clientX - rect.left) / rect.width * gridW);
  const gy = Math.floor((e.clientY - rect.top) / rect.height * gridH);
  if (gx < 0 || gy < 0 || gx >= gridW || gy >= gridH) return;
  // 再次点击已选中格子 → 取消选中
  if (selectedCell && selectedCell.x === gx && selectedCell.y === gy) {
    selectedCell = null;
  } else {
    selectedCell = { x: gx, y: gy };
  }
  document.getElementById('editBox').style.display = 'block';
  updateEditInfo();
  drawChart();
}

function updateEditInfo() {
  const info = document.getElementById('editInfo');
  if (selectedCell && grid) {
    const it = grid[selectedCell.y * gridW + selectedCell.x];
    info.textContent = `已选中：第 ${selectedCell.y + 1} 行 第 ${selectedCell.x + 1} 列，当前色号 ${it.code}。点下方色块替换，或点「恢复自动匹配」。`;
  } else {
    info.textContent = '点击图纸上的格子选中，再点下面的色块即可替换色号；再次点击已选中的格子可取消选中。';
  }
}

// 应用色号到选中的格子
function applyColorToSelected(code) {
  if (!selectedCell) { alert('请先点击图纸上的一个格子'); return; }
  const it = grid[selectedCell.y * gridW + selectedCell.x];
  it.code = code;
  it.rgb = [...BEAD_COLORS[code]];
  it.dE = 0;
  drawChart();
  updateEditInfo();
}

// 恢复该格子为自动匹配的颜色
function resetSelected() {
  if (!selectedCell) return;
  const it = grid[selectedCell.y * gridW + selectedCell.x];
  const m = matchColor(it.src[0], it.src[1], it.src[2]);
  it.code = m.code; it.rgb = m.rgb; it.dE = m.dE;
  drawChart();
  updateEditInfo();
}

// 构建色号选择面板：按完整编号顺序（A1→A25、B1→B31…）排列
// 缺失编号显示灰色占位（色号表中未收录）
function buildColorPicker() {
  const picker = document.getElementById('colorPicker');
  picker.innerHTML = '';

  const colorMap = {};
  for (const p of palette) colorMap[p.code] = p;

  // 推断每个系列的最大编号（含暂无颜色数据的色号，如 H21/H22）
  const seriesMax = {};
  for (const code of Object.keys(BEAD_COLORS)) {
    const m = code.match(/^([A-Z]+)(\d+)$/);
    if (m) {
      const s = m[1], n = parseInt(m[2]);
      seriesMax[s] = Math.max(seriesMax[s] || 0, n);
    }
  }
  // 补充包等非纯数字编号的色号（如 C12b）
  const special = Object.values(colorMap).filter(p => !/^[A-Z]+\d+$/.test(p.code));

  const seriesOrder = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'M', 'W', 'K'];
  for (const s of seriesOrder) {
    if (s === 'W' || s === 'K') {
      if (colorMap[s]) addSwatch(s, colorMap[s].rgb);
      continue;
    }
    const maxN = seriesMax[s] || 0;
    for (let n = 1; n <= maxN; n++) {
      const code = s + n;
      const p = colorMap[code];
      if (p) addSwatch(code, p.rgb);
      else addSwatchMissing(code);
    }
  }
  // 补充包色号放在最后
  for (const p of special) addSwatch(p.code, p.rgb);
}

function addSwatch(code, rgb) {
  const d = document.createElement('div');
  const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  d.title = `${code}  RGB(${rgb.join(',')})`;
  d.style.cssText = `width:34px;height:26px;background:rgb(${rgb[0]},${rgb[1]},${rgb[2]});` +
    `border:1px solid #ccc;border-radius:4px;cursor:pointer;display:flex;align-items:center;justify-content:center;` +
    `font-size:9px;font-weight:bold;color:${lum > 150 ? '#333' : '#fff'};`;
  d.textContent = code;
  d.addEventListener('click', () => applyColorToSelected(code));
  document.getElementById('colorPicker').appendChild(d);
}

function addSwatchMissing(code) {
  const d = document.createElement('div');
  d.title = `${code}（色号表中未收录，无法使用）`;
  d.style.cssText = `width:34px;height:26px;background:#f1f2f6;border:1px dashed #bbb;border-radius:4px;` +
    `display:flex;align-items:center;justify-content:center;font-size:9px;color:#b2bec3;cursor:not-allowed;`;
  d.textContent = code;
  d.addEventListener('click', () => alert(`色号 ${code} 在色号表中没有颜色数据（图中未收录），暂不可用。\n如果你有它的颜色，可以告诉我补充进色号库。`));
  document.getElementById('colorPicker').appendChild(d);
}
buildColorPicker();

/* ========== 下载 ========== */
document.getElementById('downloadBtn').addEventListener('click', () => {
  if (!window._chartCanvas) return;
  const a = document.createElement('a');
  a.href = window._chartCanvas.toDataURL('image/png');
  a.download = `拼豆图纸_${gridW}x${gridH}.png`;
  a.click();
});

document.getElementById('downloadUsage').addEventListener('click', () => {
  if (!window._usageEntries) return;
  const rows = [['色号', 'RGB', '颗数', '占比%']];
  for (const [code, num] of window._usageEntries) {
    const rgb = BEAD_COLORS[code];
    rows.push([code, `#${rgb.map(v => v.toString(16).padStart(2, '0')).join('')}`, String(num), (num / (gridW * gridH) * 100).toFixed(1)]);
  }
  const csv = '\uFEFF' + rows.map(r => r.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `用料清单_${gridW}x${gridH}.csv`;
  a.click();
});
