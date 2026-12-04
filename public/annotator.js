// Border Annotator v2 — lines + intersections
// 2 points per edge = infinite line, intersections = corner points

const REGIONS = [
  { key: 'outer_top',    label: 'Outer Border — Top',    color: '#8B7355', shortcut: 'O' },
  { key: 'outer_right',  label: 'Outer Border — Right',  color: '#A0825A', shortcut: 'R' },
  { key: 'outer_bottom', label: 'Outer Border — Bottom', color: '#B8946A', shortcut: 'B' },
  { key: 'outer_left',   label: 'Outer Border — Left',   color: '#9B7B50', shortcut: 'L' },
  { key: 'inner_top',    label: 'Inner Border — Top',    color: '#4A90D9', shortcut: 'I' },
  { key: 'inner_right',  label: 'Inner Border — Right',  color: '#5BA0E9', shortcut: 'T' },
  { key: 'inner_bottom', label: 'Inner Border — Bottom', color: '#6BB0F9', shortcut: 'M' },
  { key: 'inner_left',   label: 'Inner Border — Left',   color: '#3B80C9', shortcut: 'N' },
  { key: 'card_edge',    label: 'Card Edge',             color: '#00CED1', shortcut: 'C' },
  { key: 'custom',       label: 'Custom',                color: '#FF1493', shortcut: 'X' },
];

// State
let currentImage = null;
let imageEl = new Image();
let imageW = 0, imageH = 0;
let scale = 1.0;
let annotations = {};
let selectedRegion = null;
let activeTab = 'regions';
let allAnnotations = [];
let imageList = [];
let currentImageIdx = -1;
let hoveredPoint = null;
let draggedPoint = null;
let mousePos = null;

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const canvasWrap = document.getElementById('canvas-wrap');

// ============================================================
// COORDINATE HELPERS
// ============================================================
function imgToCanvas(x, y) { return { x: x * scale, y: y * scale }; }
function canvasToImg(x, y) { return { x: x / scale, y: y / scale }; }
function imgToNorm(x, y) { return { x: x / imageW, y: y / imageH }; }
function normToImg(nx, ny) { return { x: nx * imageW, y: ny * imageH }; }

// ============================================================
// LINE MATH
// ============================================================

// Convert 2 points to line equation: ax + by + c = 0
function pointsToLine(p1, p2) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  // Normal: (-dy, dx)
  const a = -dy;
  const b = dx;
  const c = -(a * p1.x + b * p1.y);
  return { a, b, c };
}

// Intersection of two lines (in image pixel coords)
function lineIntersection(l1, l2) {
  const det = l1.a * l2.b - l2.a * l1.b;
  if (Math.abs(det) < 1e-6) return null; // parallel
  const x = (l1.b * l2.c - l2.b * l1.c) / det;
  const y = (l2.a * l1.c - l1.a * l2.c) / det;
  return { x, y };
}

// Get all lines from annotations (returns [{region, line, p1, p2}])
function getAllLines() {
  const lines = [];
  for (const [key, data] of Object.entries(annotations)) {
    if (!data.points || data.points.length < 2) continue;
    const p1 = normToImg(data.points[0].x, data.points[0].y);
    const p2 = normToImg(data.points[1].x, data.points[1].y);
    lines.push({ region: key, line: pointsToLine(p1, p2), p1, p2 });
  }
  return lines;
}

// Compute all intersections, grouped by border type (outer/inner)
function getIntersections() {
  const lines = getAllLines();
  const intersections = [];
  
  // Group lines by prefix (outer_ / inner_ / card_ / custom)
  const groups = {};
  for (const ln of lines) {
    const prefix = ln.region.split('_')[0];
    if (!groups[prefix]) groups[prefix] = [];
    groups[prefix].push(ln);
  }
  
  // Within each group, find intersections between perpendicular-ish lines
  for (const [prefix, groupLines] of Object.entries(groups)) {
    for (let i = 0; i < groupLines.length; i++) {
      for (let j = i + 1; j < groupLines.length; j++) {
        const l1 = groupLines[i];
        const l2 = groupLines[j];
        const pt = lineIntersection(l1.line, l2.line);
        if (pt) {
          // Check it's within or near the image bounds
          if (pt.x >= -imageW * 0.2 && pt.x <= imageW * 1.2 &&
              pt.y >= -imageH * 0.2 && pt.y <= imageH * 1.2) {
            intersections.push({
              x: pt.x, y: pt.y,
              region1: l1.region, region2: l2.region,
              group: prefix
            });
          }
        }
      }
    }
  }
  
  return intersections;
}

// ============================================================
// CANVAS SIZING
// ============================================================
function resizeCanvas() {
  if (imageW > 0) {
    canvas.width = imageW * scale;
    canvas.height = imageH * scale;
  } else {
    canvas.width = canvasWrap.clientWidth;
    canvas.height = canvasWrap.clientHeight;
  }
  render();
}

function zoomFit() {
  if (!imageW) return;
  const wrapW = canvasWrap.clientWidth - 20;
  const wrapH = canvasWrap.clientHeight - 20;
  scale = Math.min(wrapW / imageW, wrapH / imageH, 1);
  canvas.width = imageW * scale;
  canvas.height = imageH * scale;
  canvasWrap.scrollLeft = 0;
  canvasWrap.scrollTop = 0;
  updateImageCounter();
  render();
}

// ============================================================
// RENDER
// ============================================================
function render() {
  ctx.fillStyle = '#0d0d0d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!imageEl.complete || !imageW) { drawPlaceholder(); return; }

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(imageEl, 0, 0, canvas.width, canvas.height);

  const lines = getAllLines();
  const intersections = getIntersections();

  // Draw infinite lines (extended across image)
  for (const ln of lines) {
    const regionDef = REGIONS.find(r => r.key === ln.region);
    if (!regionDef) continue;
    const isSelected = selectedRegion === ln.region;

    // Draw the infinite line by extending p1→p2 to image bounds
    const c1 = imgToCanvas(ln.p1.x, ln.p1.y);
    const c2 = imgToCanvas(ln.p2.x, ln.p2.y);
    
    // Extend line to canvas edges
    const dx = c2.x - c1.x;
    const dy = c2.y - c1.y;
    let extX, extY;
    if (Math.abs(dx) > Math.abs(dy)) {
      const t = (dx > 0 ? canvas.width : 0 - c1.x) / dx;
      extX = canvas.width * (dx > 0 ? 1 : 0);
      extY = c1.y + dy * t;
      // Also extend backwards
      const t2 = (dx > 0 ? 0 - c1.x : canvas.width - c1.x) / dx;
      const extX2 = 0;
      const extY2 = c1.y + dy * t2;
      ctx.strokeStyle = regionDef.color;
      ctx.lineWidth = isSelected ? 2 : 1.5;
      ctx.setLineDash(isSelected ? [] : [6, 4]);
      ctx.beginPath();
      ctx.moveTo(extX2, extY2);
      ctx.lineTo(extX, extY);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      const t = (dy > 0 ? canvas.height : 0 - c1.y) / dy;
      extX = c1.x + dx * t;
      extY = canvas.height * (dy > 0 ? 1 : 0);
      const t2 = (dy > 0 ? 0 - c1.y : canvas.height - c1.y) / dy;
      const extX2 = c1.x + dx * t2;
      const extY2 = 0;
      ctx.strokeStyle = regionDef.color;
      ctx.lineWidth = isSelected ? 2 : 1.5;
      ctx.setLineDash(isSelected ? [] : [6, 4]);
      ctx.beginPath();
      ctx.moveTo(extX2, extY2);
      ctx.lineTo(extX, extY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Draw intersection points (corner markers)
  const groupColors = { outer: '#FFD700', inner: '#00FF00', card: '#FF00FF', custom: '#FF1493' };
  for (const ix of intersections) {
    const c = imgToCanvas(ix.x, ix.y);
    const color = groupColors[ix.group] || '#FFD700';
    
    // Draw as diamond + circle
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(c.x, c.y, 18, 0, Math.PI * 2);
    ctx.stroke();
    
    // Diamond
    ctx.beginPath();
    ctx.moveTo(c.x, c.y - 10);
    ctx.lineTo(c.x + 10, c.y);
    ctx.lineTo(c.x, c.y + 10);
    ctx.lineTo(c.x - 10, c.y);
    ctx.closePath();
    ctx.stroke();
    
    // Center dot
    ctx.fillStyle = color;
    ctx.fillRect(c.x - 2, c.y - 2, 4, 4);
    
    // Label with pixel coords
    ctx.fillStyle = color;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`(${Math.round(ix.x)}, ${Math.round(ix.y)})`, c.x + 22, c.y + 8);
  }

  // Draw the actual marked points (on top)
  for (const [key, data] of Object.entries(annotations)) {
    const regionDef = REGIONS.find(r => r.key === key);
    if (!regionDef) continue;
    const pts = (data.points || []);
    const isSelected = selectedRegion === key;

    for (let i = 0; i < pts.length; i++) {
      const ip = normToImg(pts[i].x, pts[i].y);
      const cp = imgToCanvas(ip.x, ip.y);
      const isHovered = hoveredPoint && hoveredPoint.regionKey === key && hoveredPoint.pointIdx === i;
      drawCrosshair(cp, isSelected ? '#fff' : regionDef.color, regionDef.color, i, isHovered, isSelected);
    }
  }

  // Full crosshair tracking mouse
  if (mousePos && imageW) {
    const s = imgToCanvas(mousePos.x, mousePos.y);
    ctx.strokeStyle = 'rgba(255,50,50,0.5)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(0, s.y); ctx.lineTo(canvas.width, s.y);
    ctx.moveTo(s.x, 0); ctx.lineTo(s.x, canvas.height);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,40,40,0.9)';
    ctx.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
    
    // Coord readout
    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    ctx.fillRect(s.x + 8, s.y + 8, 130, 18);
    ctx.fillStyle = '#0f0';
    ctx.font = '11px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`(${Math.round(mousePos.x)}, ${Math.round(mousePos.y)})`, s.x + 12, s.y + 20);
  }

  // Intersection count
  if (intersections.length > 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    ctx.fillRect(10, canvas.height - 30, 250, 22);
    ctx.fillStyle = '#FFD700';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${intersections.length} intersections (gold=outer, green=inner)`, 14, canvas.height - 14);
  }
}

function drawPlaceholder() {
  ctx.fillStyle = '#555';
  ctx.font = '18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Load an image to begin', canvas.width / 2, canvas.height / 2);
}

function drawCrosshair(p, color, ringColor, label, isHovered, isDraggable) {
  const size = isHovered ? 10 : 8;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(p.x - size, p.y); ctx.lineTo(p.x + size, p.y);
  ctx.moveTo(p.x, p.y - size); ctx.lineTo(p.x, p.y + size);
  ctx.stroke();
  ctx.fillStyle = ringColor;
  ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  if (isDraggable || isHovered) {
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (label !== undefined && label !== null) {
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeText(label, p.x, p.y - 18);
    ctx.fillText(label, p.x, p.y - 18);
  }
}

// ============================================================
// IMAGE LOADING
// ============================================================
document.getElementById('load-btn').addEventListener('click', async () => {
  const resp = await fetch('/api/images');
  const data = await resp.json();
  imageList = data.images.map(name => ({ name, url: '/api/image/' + encodeURIComponent(name) }));
  if (imageList.length > 0) loadImage(0);
  updateImageList();
});

function loadImage(idx) {
  currentImageIdx = idx;
  currentImage = imageList[idx];
  
  fetch('/api/load/' + encodeURIComponent(currentImage.name))
    .then(r => r.json())
    .then(data => {
      if (data.found) {
        annotations = data.annotations || {};
        allAnnotations = allAnnotations.filter(a => a.image_name !== currentImage.name);
        allAnnotations.push(data);
      } else {
        annotations = {};
      }
    });
  
  imageEl = new Image();
  imageEl.onload = () => {
    imageW = imageEl.naturalWidth;
    imageH = imageEl.naturalHeight;
    document.getElementById('empty-state').style.display = 'none';
    canvas.style.display = 'block';
    zoomFit();
    render();
    updateRegionList();
    updateForm();
    updateImageList();
    updateImageCounter();
  };
  imageEl.src = currentImage.url;
}

// ============================================================
// ZOOM
// ============================================================
canvasWrap.addEventListener('wheel', (e) => {
  if (!imageW) return;
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  const oldScale = scale;
  const delta = e.deltaY < 0 ? 1.15 : 1 / 1.15;
  scale = Math.max(0.05, Math.min(30, scale * delta));
  const factor = scale / oldScale;
  canvasWrap.scrollLeft = (canvasWrap.scrollLeft + mx) * factor - mx;
  canvasWrap.scrollTop = (canvasWrap.scrollTop + my) * factor - my;
  canvas.width = imageW * scale;
  canvas.height = imageH * scale;
  updateImageCounter();
  render();
}, { passive: false });

// ============================================================
// MOUSE EVENTS
// ============================================================
canvas.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || !imageW) return;
  const rect = canvas.getBoundingClientRect();
  const p = canvasToImg(e.clientX - rect.left, e.clientY - rect.top);

  const hit = findPointAt(p);
  if (hit) {
    draggedPoint = hit;
    selectedRegion = hit.regionKey;
    updateRegionList();
    updateForm();
    render();
    canvas.style.cursor = 'grabbing';
    return;
  }

  if (selectedRegion) {
    if (!annotations[selectedRegion]) annotations[selectedRegion] = { points: [] };
    const np = imgToNorm(p.x, p.y);
    np.x = Math.max(0, Math.min(1, np.x));
    np.y = Math.max(0, Math.min(1, np.y));
    annotations[selectedRegion].points.push(np);
    render();
    updateForm();
  }
});

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  const p = canvasToImg(e.clientX - rect.left, e.clientY - rect.top);
  mousePos = p;

  if (draggedPoint) {
    const np = imgToNorm(p.x, p.y);
    np.x = Math.max(0, Math.min(1, np.x));
    np.y = Math.max(0, Math.min(1, np.y));
    annotations[draggedPoint.regionKey].points[draggedPoint.pointIdx] = np;
    render();
    updateForm();
    return;
  }

  const hit = findPointAt(p);
  if (hit !== hoveredPoint) {
    hoveredPoint = hit;
    canvas.style.cursor = hit ? 'grab' : 'crosshair';
  }
  render();
});

canvas.addEventListener('mouseup', () => {
  if (draggedPoint) { draggedPoint = null; canvas.style.cursor = hoveredPoint ? 'grab' : 'crosshair'; }
});

canvas.addEventListener('mouseleave', () => {
  if (draggedPoint) { draggedPoint = null; canvas.style.cursor = 'crosshair'; }
  hoveredPoint = null;
  mousePos = null;
  render();
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const p = canvasToImg(e.clientX - rect.left, e.clientY - rect.top);
  const hit = findPointAt(p);
  if (hit && annotations[hit.regionKey]) {
    annotations[hit.regionKey].points.splice(hit.pointIdx, 1);
    hoveredPoint = null;
    render();
    updateForm();
  }
});

// ============================================================
// HIT TESTING
// ============================================================
function findPointAt(pt) {
  const th = 12 / scale;
  for (const [key, data] of Object.entries(annotations)) {
    if (!data.points) continue;
    for (let i = 0; i < data.points.length; i++) {
      const ip = normToImg(data.points[i].x, data.points[i].y);
      if (Math.abs(pt.x - ip.x) < th && Math.abs(pt.y - ip.y) < th) {
        return { regionKey: key, pointIdx: i };
      }
    }
  }
  return null;
}

// ============================================================
// KEYBOARD
// ============================================================
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const key = e.key.toLowerCase();
  const region = REGIONS.find(r => r.shortcut.toLowerCase() === key);
  if (region) {
    selectedRegion = region.key;
    if (!annotations[selectedRegion]) annotations[selectedRegion] = { points: [] };
    updateRegionList();
    updateForm();
    render();
  }
  if (key === 'delete' || key === 'backspace') {
    if (selectedRegion && annotations[selectedRegion]) {
      if (hoveredPoint && hoveredPoint.regionKey === selectedRegion) {
        annotations[selectedRegion].points.splice(hoveredPoint.pointIdx, 1);
        hoveredPoint = null;
      } else {
        delete annotations[selectedRegion];
        selectedRegion = null;
      }
      updateRegionList();
      updateForm();
      render();
    }
  }
  if (key === 'arrowright' && currentImageIdx < imageList.length - 1) loadImage(currentImageIdx + 1);
  if (key === 'arrowleft' && currentImageIdx > 0) loadImage(currentImageIdx - 1);
  if (key === '+' || key === '=') { scale = Math.min(30, scale * 1.2); canvas.width = imageW * scale; canvas.height = imageH * scale; updateImageCounter(); render(); }
  if (key === '-') { scale = Math.max(0.05, scale / 1.2); canvas.width = imageW * scale; canvas.height = imageH * scale; updateImageCounter(); render(); }
  if (key === '0') zoomFit();
});

// ============================================================
// REGION LIST
// ============================================================
function updateRegionList() {
  const container = document.getElementById('region-list-items');
  container.innerHTML = '';
  REGIONS.forEach(r => {
    const has = annotations[r.key];
    const count = has ? (has.points ? has.points.length : 0) : 0;
    const status = count === 0 ? ' <i style="color:#666">(empty)</i>' : count === 1 ? ' <span style="color:#f80">(1 pt — need 2)</span>' : ' <span style="color:#0f0">(line ✓)</span>';
    const item = document.createElement('div');
    item.className = 'region-item' + (selectedRegion === r.key ? ' selected' : '');
    item.innerHTML = `
      <div class="region-color-dot" style="background:${r.color}"></div>
      <span class="region-name">${r.label}${status}</span>
      <span class="region-shortcut">${r.shortcut}</span>
    `;
    item.addEventListener('click', () => {
      selectedRegion = r.key;
      if (!annotations[r.key]) annotations[r.key] = { points: [] };
      updateRegionList();
      updateForm();
      render();
    });
    container.appendChild(item);
  });
}

// ============================================================
// FORM
// ============================================================
function updateForm() {
  const formContainer = document.getElementById('form-content');
  const pointDisplay = document.getElementById('point-display');

  if (!selectedRegion || !annotations[selectedRegion]) {
    formContainer.innerHTML = '<div style="color:#666;text-align:center;padding:20px">Select a region (left panel or keyboard shortcut)<br><br>Then click on the image to drop 2 points along the edge.<br>The tool draws an infinite line and finds intersections.</div>';
    pointDisplay.textContent = 'No region selected';
    return;
  }

  const regionDef = REGIONS.find(r => r.key === selectedRegion);
  const data = annotations[selectedRegion];
  const pts = data.points || [];
  
  let status = `${pts.length} point${pts.length !== 1 ? 's' : ''}`;
  if (pts.length >= 2) status += ' — LINE READY ✓';
  else status += ' — need 2 for a line';
  
  pointDisplay.textContent = `${status} — ${selectedRegion}`;

  let pointsHtml = '';
  if (pts.length > 0) {
    pointsHtml = '<div style="margin-bottom:12px;"><table style="width:100%;font-size:12px;font-family:monospace;border-collapse:collapse;">';
    pointsHtml += '<tr style="color:#888"><th style="text-align:left;padding:2px 4px">#</th><th>px X</th><th>px Y</th><th></th></tr>';
    pts.forEach((p, i) => {
      const ip = normToImg(p.x, p.y);
      pointsHtml += `<tr><td style="padding:2px 4px;color:#888">${i}</td><td style="padding:2px 4px">${Math.round(ip.x)}</td><td style="padding:2px 4px">${Math.round(ip.y)}</td><td style="padding:2px 4px"><button onclick="removePoint(${i})" style="background:none;border:none;color:#f66;cursor:pointer;font-size:14px;">✕</button></td></tr>`;
    });
    pointsHtml += '</table></div>';
  }

  // Show intersections involving this region
  const intersections = getIntersections().filter(ix => ix.region1 === selectedRegion || ix.region2 === selectedRegion);
  let ixHtml = '';
  if (intersections.length > 0) {
    ixHtml = '<div style="margin-top:12px;font-size:12px;color:#FFD700;"><b>Intersections:</b></div>';
    ixHtml += '<div style="font-size:11px;font-family:monospace;color:#aaa;">';
    intersections.forEach(ix => {
      ixHtml += `<div>(${Math.round(ix.x)}, ${Math.round(ix.y)}) — ${ix.region1} × ${ix.region2}</div>`;
    });
    ixHtml += '</div>';
  }

  formContainer.innerHTML = `
    <div style="margin-bottom:8px;font-size:13px;color:#aaa;">Region: <span style="color:${regionDef.color}">${regionDef.label}</span></div>
    ${pointsHtml}
    ${ixHtml}
    <div style="display:flex;gap:8px;margin-top:12px;">
      <button onclick="clearPoints()" style="flex:1;background:#444;color:#e0e0e0;border:none;padding:6px;border-radius:4px;cursor:pointer;">Clear Points</button>
      <button onclick="deleteRegion()" style="flex:1;background:#5a2222;color:#e0e0e0;border:none;padding:6px;border-radius:4px;cursor:pointer;">Delete Region</button>
    </div>
  `;
}

function removePoint(idx) {
  if (selectedRegion && annotations[selectedRegion] && annotations[selectedRegion].points) {
    annotations[selectedRegion].points.splice(idx, 1);
    render(); updateForm(); updateRegionList();
  }
}
function clearPoints() {
  if (selectedRegion && annotations[selectedRegion]) {
    annotations[selectedRegion].points = [];
    render(); updateForm(); updateRegionList();
  }
}
function deleteRegion() {
  if (selectedRegion && annotations[selectedRegion]) {
    delete annotations[selectedRegion];
    selectedRegion = null;
    updateRegionList(); updateForm(); render();
  }
}

// ============================================================
// TABS
// ============================================================
document.querySelectorAll('#panel-tabs button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#panel-tabs button').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    activeTab = btn.dataset.tab;
    document.querySelectorAll('.tab-panel').forEach(p => p.style.display = 'none');
    document.getElementById(`tab-${activeTab}`).style.display = 'block';
  });
});

// ============================================================
// IMAGE LIST
// ============================================================
function updateImageList() {
  const container = document.getElementById('image-list-items');
  container.innerHTML = '';
  imageList.forEach((img, i) => {
    const item = document.createElement('div');
    item.className = 'image-list-item' + (i === currentImageIdx ? ' active' : '');
    item.innerHTML = `<span>${i+1}. ${img.name}</span>`;
    item.addEventListener('click', () => loadImage(i));
    container.appendChild(item);
  });
}

function updateImageCounter() {
  const el = document.getElementById('image-counter');
  if (el) el.textContent = imageList.length ? `${currentImageIdx + 1} / ${imageList.length} • ${Math.round(scale * 100)}%` : '';
}

// ============================================================
// SAVE / EXPORT
// ============================================================
document.getElementById('save-btn').addEventListener('click', () => {
  if (!currentImage) return;
  const intersections = getIntersections();
  const payload = {
    image_name: currentImage.name,
    image_dimensions: { w: imageW, h: imageH },
    annotations: JSON.parse(JSON.stringify(annotations)),
    intersections: intersections.map(ix => ({
      x: ix.x, y: ix.y,
      region1: ix.region1, region2: ix.region2,
      group: ix.group
    }))
  };
  fetch('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
  .then(r => r.json())
  .then(data => {
    const idx = allAnnotations.findIndex(a => a.image_name === currentImage.name);
    if (idx >= 0) allAnnotations[idx] = payload;
    else allAnnotations.push(payload);
    alert(`Saved!\n${intersections.length} intersections captured`);
  });
});

document.getElementById('export-btn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(allAnnotations, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'border-annotations.json';
  a.click();
});

document.getElementById('import-btn').addEventListener('click', () => {
  document.getElementById('annotation-loader').click();
});

document.getElementById('annotation-loader').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const data = JSON.parse(reader.result);
    if (Array.isArray(data)) allAnnotations = data;
    else allAnnotations = [data];
    alert(`Loaded ${allAnnotations.length} annotations`);
  };
  reader.readAsText(file);
});

// ============================================================
// RESIZE
// ============================================================
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (imageW > 0) resizeCanvas(); }, 150);
});

// ============================================================
// INIT
// ============================================================
updateRegionList();
updateForm();
