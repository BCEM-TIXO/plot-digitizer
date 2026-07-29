"use strict";

/* ======================================================================
   CANVAS / VIEW TRANSFORM
   Image space: pixel coords in the (rotated) working image, origin top-left.
   We keep ONE working canvas-image (rotation baked in) so that all
   calibration/points are simply in "image space" of that baked image.
   ====================================================================== */

let workImageCanvas = null; // offscreen canvas with rotation (or homography) baked in

// While picking the 4 frame corners, we deliberately show the RAW image
// (no rotation, no homography) so that the 4 clicks are recorded in the
// same coordinate space as state.frameCorners is defined in (original
// image pixels). This avoids having to invert a not-yet-computed transform.
function showRawImageForCornerPicking(){
  if (!state.image) return;
  const srcW = state.image.naturalWidth, srcH = state.image.naturalHeight;
  workImageCanvas = document.createElement('canvas');
  workImageCanvas.width = srcW; workImageCanvas.height = srcH;
  workImageCanvas.getContext('2d').drawImage(state.image, 0, 0);
  state.imgW = srcW; state.imgH = srcH;
}

function rebuildWorkingImage(){
  if (!state.image) { workImageCanvas = null; return; }

  // If 4 frame corners are set, use full perspective correction (homography)
  // instead of a plain rotation. This is mutually exclusive with rotationDeg:
  // picking corners is a replacement for rotation, not an addition to it.
  if (state.frameCorners){
    const c = state.frameCorners;
    const warped = warpImageByCorners(state.image, c);
    if (warped){
      workImageCanvas = warped;
      state.imgW = warped.width;
      state.imgH = warped.height;
      return;
    }
    // fall through to plain rotation if the homography solve failed
    // (e.g. degenerate/collinear corners)
  }

  const srcW = state.image.naturalWidth, srcH = state.image.naturalHeight;
  const rad = state.rotationDeg * Math.PI/180;
  const cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
  const newW = Math.round(srcW*cos + srcH*sin);
  const newH = Math.round(srcW*sin + srcH*cos);
  workImageCanvas = document.createElement('canvas');
  workImageCanvas.width = newW; workImageCanvas.height = newH;
  const ctx2 = workImageCanvas.getContext('2d');
  ctx2.translate(newW/2, newH/2);
  ctx2.rotate(rad);
  ctx2.drawImage(state.image, -srcW/2, -srcH/2);
  state.imgW = newW; state.imgH = newH;
}

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const wrap = document.getElementById('canvas-wrap');

function resizeCanvasToWrap(){
  const r = wrap.getBoundingClientRect();
  canvas.width = Math.round(r.width);
  canvas.height = Math.round(r.height);
  render();
}

// image-space -> screen-space
function imgToScreen(px, py){
  return {
    x: px * state.view.scale + state.view.panX,
    y: py * state.view.scale + state.view.panY
  };
}
function screenToImg(sx, sy){
  return {
    px: (sx - state.view.panX) / state.view.scale,
    py: (sy - state.view.panY) / state.view.scale
  };
}

function fitView(){
  if (!state.imgW) return;
  const r = wrap.getBoundingClientRect();
  const margin = 40;
  const sx = (r.width - margin*2) / state.imgW;
  const sy = (r.height - margin*2) / state.imgH;
  const s = Math.max(0.02, Math.min(sx, sy));
  state.view.scale = s;
  state.view.panX = (r.width - state.imgW*s)/2;
  state.view.panY = (r.height - state.imgH*s)/2;
  updateZoomReadout();
}

function updateZoomReadout(){
  document.getElementById('zoomReadout').textContent = Math.round(state.view.scale*100) + '%';
}

function zoomBy(factor, atX, atY){
  const before = screenToImg(atX, atY);
  state.view.scale = Math.max(0.02, Math.min(60, state.view.scale*factor));
  const after = imgToScreen(before.px, before.py);
  state.view.panX += atX-after.x;
  state.view.panY += atY-after.y;
  updateZoomReadout();
  render();
}

/* ======================================================================
   RENDER
   ====================================================================== */

function render(){
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if (!workImageCanvas){ return; }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  const topLeft = imgToScreen(0,0);
  ctx.drawImage(workImageCanvas, topLeft.x, topLeft.y, state.imgW*state.view.scale, state.imgH*state.view.scale);
  ctx.restore();

  const dimOthers = document.getElementById('chkDimOthers').checked;
  const showCalib = document.getElementById('chkShowCalib').checked;
  const active = activeProp();

  // draw properties: points + PCHIP curve
  for (const prop of state.properties){
    if (!prop.visible) continue;
    const isActive = active && prop.id === active.id;
    const alpha = (dimOthers && active && !isActive) ? 0.25 : 1.0;
    drawPropertyCurve(prop, alpha, isActive);
    drawPropertyPoints(prop, alpha, isActive);
  }

  // draw axis calibration markers
  if (showCalib){
    drawXAxisCalib();
    if (active){
      const ax = getYAxis(active.yAxisId);
      if (ax) drawYAxisCalib(ax);
    } else {
      for (const ax of state.yAxes) drawYAxisCalib(ax, 0.5);
    }
  }

  drawRotationPicks();
  drawCornerPicks();
  drawAppliedCornersIfRaw();
}

function drawPropertyPoints(prop, alpha, isActive){
  ctx.save();
  ctx.globalAlpha = alpha;
  for (let i=0;i<prop.points.length;i++){
    const p = prop.points[i];
    const s = imgToScreen(p.px, p.py);
    if (s.x < -20 || s.x > canvas.width+20 || s.y < -20 || s.y > canvas.height+20) continue;
    const r = isActive ? 5.5 : 4;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI*2);
    ctx.fillStyle = prop.color;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.stroke();
    if (isActive){
      ctx.beginPath();
      ctx.arc(s.x, s.y, r+2.5, 0, Math.PI*2);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawPropertyCurve(prop, alpha, isActive){
  const model = propPchip(prop);
  if (!model) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = prop.color;
  ctx.lineWidth = isActive ? 2.2 : 1.5;
  ctx.beginPath();
  const axis = getYAxis(prop.yAxisId);
  if (!axis || !axis.p1 || !axis.p2 || !state.xAxis.p1 || !state.xAxis.p2){ ctx.restore(); return; }

  const pxs = prop.points.map(p=>p.px);
  const pxMin = Math.min(...pxs), pxMax = Math.max(...pxs);
  const steps = 120;
  let started = false;
  for (let i=0;i<=steps;i++){
    const px = pxMin + (pxMax-pxMin)*i/steps;
    const xv = xPixToVal(px);
    const yv = hermiteEval(model.x, model.y, model.d, xv);
    const axisVal1 = axis.val1, axisVal2 = axis.val2;
    const rawY = yv / prop.multiplier;
    const t = (rawY - axisVal1) / (axisVal2 - axisVal1);
    const py = axis.p1.py + t*(axis.p2.py - axis.p1.py);
    const s = imgToScreen(px, py);
    if (!started){ ctx.moveTo(s.x, s.y); started = true; }
    else ctx.lineTo(s.x, s.y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawCross(s, color, label, sub){
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(s.x-8, s.y); ctx.lineTo(s.x+8, s.y);
  ctx.moveTo(s.x, s.y-8); ctx.lineTo(s.x, s.y+8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(s.x,s.y,3.5,0,Math.PI*2);
  ctx.fillStyle = color; ctx.fill();
  if (label){
    ctx.font = '10.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#0c0e11';
    const w = ctx.measureText(label).width;
    ctx.fillRect(s.x+10, s.y-16, w+8, 14);
    ctx.fillStyle = color;
    ctx.fillText(label, s.x+14, s.y-5);
    if (sub){
      const w2 = ctx.measureText(sub).width;
      ctx.fillStyle = '#0c0e11';
      ctx.fillRect(s.x+10, s.y, w2+8, 14);
      ctx.fillStyle = color;
      ctx.fillText(sub, s.x+14, s.y+11);
    }
  }
  ctx.restore();
}

function drawXAxisCalib(){
  const a = state.xAxis;
  ctx.save();
  ctx.globalAlpha = 0.95;
  if (a.p1 && a.p2){
    const s1 = imgToScreen(a.p1.px, a.p1.py), s2 = imgToScreen(a.p2.px, a.p2.py);
    ctx.strokeStyle = '#5cb3ff'; ctx.setLineDash([4,4]); ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(s1.x,s1.y); ctx.lineTo(s2.x,s2.y); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (a.p1) drawCross(imgToScreen(a.p1.px,a.p1.py), '#5cb3ff', 'X1='+fmtNum(a.val1));
  if (a.p2) drawCross(imgToScreen(a.p2.px,a.p2.py), '#5cb3ff', 'X2='+fmtNum(a.val2));
  ctx.restore();
}

function drawYAxisCalib(axis, forceAlpha){
  ctx.save();
  ctx.globalAlpha = forceAlpha !== undefined ? forceAlpha : 0.95;
  const col = axis.color;
  if (axis.p1 && axis.p2){
    const s1 = imgToScreen(axis.p1.px, axis.p1.py), s2 = imgToScreen(axis.p2.px, axis.p2.py);
    ctx.strokeStyle = col; ctx.setLineDash([4,4]); ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(s1.x,s1.y); ctx.lineTo(s2.x,s2.y); ctx.stroke();
    ctx.setLineDash([]);
  }
  if (axis.p1) drawCross(imgToScreen(axis.p1.px,axis.p1.py), col, axis.name+' Y1='+fmtNum(axis.val1));
  if (axis.p2) drawCross(imgToScreen(axis.p2.px,axis.p2.py), col, axis.name+' Y2='+fmtNum(axis.val2));
  ctx.restore();
}

function drawRotationPicks(){
  const rp = state.rotPick;
  if (!rp.p1 && !rp.p2) return;
  ctx.save();
  if (rp.p1){
    const s = imgToScreen(rp.p1.px, rp.p1.py);
    drawCross(s, '#f0d858', 'rot-1');
  }
  if (rp.p2){
    const s = imgToScreen(rp.p2.px, rp.p2.py);
    drawCross(s, '#f0d858', 'rot-2');
  }
  if (rp.p1 && rp.p2){
    const s1 = imgToScreen(rp.p1.px, rp.p1.py), s2 = imgToScreen(rp.p2.px, rp.p2.py);
    ctx.strokeStyle = '#f0d858'; ctx.lineWidth = 1.2; ctx.setLineDash([3,3]);
    ctx.beginPath(); ctx.moveTo(s1.x,s1.y); ctx.lineTo(s2.x,s2.y); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

const CORNER_LABELS = ['TL','TR','BR','BL'];

function drawCornerPicks(){
  const cp = state.cornerPick;
  if (!cp || !cp.length) return;
  ctx.save();
  for (let i=0;i<cp.length;i++){
    const s = imgToScreen(cp[i].px, cp[i].py);
    drawCross(s, '#d0a8ff', CORNER_LABELS[i]);
  }
  if (cp.length > 1){
    ctx.strokeStyle = '#d0a8ff'; ctx.lineWidth = 1.2; ctx.setLineDash([3,3]);
    ctx.beginPath();
    const s0 = imgToScreen(cp[0].px, cp[0].py);
    ctx.moveTo(s0.x, s0.y);
    for (let i=1;i<cp.length;i++){
      const s = imgToScreen(cp[i].px, cp[i].py);
      ctx.lineTo(s.x, s.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

// Draw the already-applied frame corners (once frameCorners is set) as a
// persistent quad overlay, so the user can see/re-pick them later. These
// corners are in ORIGINAL image space, but once frameCorners is active the
// working image IS the warped rectangle — so we only show this overlay
// while corner-picking mode is showing the raw image.
function drawAppliedCornersIfRaw(){
  if (!state.frameCorners) return;
  if (state.mode !== 'pick-corners') return;
  const c = state.frameCorners;
  const order = [c.tl, c.tr, c.br, c.bl];
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = '#d0a8ff'; ctx.lineWidth = 1; ctx.setLineDash([2,3]);
  ctx.beginPath();
  const s0 = imgToScreen(order[0].x, order[0].y);
  ctx.moveTo(s0.x, s0.y);
  for (let i=1;i<order.length;i++){ const s = imgToScreen(order[i].x, order[i].y); ctx.lineTo(s.x,s.y); }
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

/* ======================================================================
   HIT TESTING
   ====================================================================== */

const HIT_RADIUS = 9; // screen px

function dist2(s,sx,sy){ const dx=s.x-sx, dy=s.y-sy; return dx*dx+dy*dy; }

function findPointAt(sx, sy){
  const order = [];
  const active = activeProp();
  if (active) order.push(active);
  for (const p of state.properties) if (!active || p.id !== active.id) order.push(p);

  for (const prop of order){
    if (!prop.visible) continue;
    for (let i=prop.points.length-1;i>=0;i--){
      const p = prop.points[i];
      const s = imgToScreen(p.px, p.py);
      if (dist2(s,sx,sy) <= HIT_RADIUS*HIT_RADIUS) return { prop, idx: i };
    }
  }
  return null;
}

function findCalibHandleAt(sx, sy){
  const a = state.xAxis;
  if (a.p1){ const s = imgToScreen(a.p1.px,a.p1.py); if (dist2(s,sx,sy) <= HIT_RADIUS*HIT_RADIUS) return {kind:'xaxis', which:1}; }
  if (a.p2){ const s = imgToScreen(a.p2.px,a.p2.py); if (dist2(s,sx,sy) <= HIT_RADIUS*HIT_RADIUS) return {kind:'xaxis', which:2}; }
  const active = activeProp();
  const axesToCheck = active ? [getYAxis(active.yAxisId)] : state.yAxes;
  for (const axis of axesToCheck){
    if (!axis) continue;
    if (axis.p1){ const s = imgToScreen(axis.p1.px,axis.p1.py); if (dist2(s,sx,sy) <= HIT_RADIUS*HIT_RADIUS) return {kind:'yaxis', axisId:axis.id, which:1}; }
    if (axis.p2){ const s = imgToScreen(axis.p2.px,axis.p2.py); if (dist2(s,sx,sy) <= HIT_RADIUS*HIT_RADIUS) return {kind:'yaxis', axisId:axis.id, which:2}; }
  }
  return null;
}

/* ======================================================================
   CANVAS INTERACTION
   ====================================================================== */

function initCanvasInteraction(){
  canvas.addEventListener('wheel', (e)=>{
    e.preventDefault();
    if (!workImageCanvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX-rect.left, sy = e.clientY-rect.top;
    const factor = Math.pow(1.0016, -e.deltaY);
    zoomBy(factor, sx, sy);
  }, { passive:false });

  canvas.addEventListener('mousedown', (e)=>{
    if (!workImageCanvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX-rect.left, sy = e.clientY-rect.top;

    if (e.button === 1 || e.button === 2){
      e.preventDefault();
      state.panning = true; state.panStart = {sx,sy,panX:state.view.panX,panY:state.view.panY};
      canvas.classList.add('panning');
      return;
    }

    if (state.mode === 'pan'){
      state.panning = true; state.panStart = {sx,sy,panX:state.view.panX,panY:state.view.panY};
      canvas.classList.add('panning');
      return;
    }

    if (state.mode === 'pick-rot'){
      const img = screenToImg(sx,sy);
      if (!state.rotPick.p1) state.rotPick.p1 = {px:img.px, py:img.py};
      else if (!state.rotPick.p2){
        state.rotPick.p2 = {px:img.px, py:img.py};
        applyRotationFromPicks();
      }
      render();
      return;
    }

    if (state.mode === 'pick-corners'){
      const img = screenToImg(sx,sy);
      state.cornerPick.push({px: img.px, py: img.py});
      if (state.cornerPick.length === 4){
        applyCornerPicks();
      } else {
        setMode('pick-corners'); // refresh the "N/4" hint in the status bar
      }
      render();
      return;
    }

    if (state.mode === 'pick-xaxis' || state.mode === 'pick-yaxis'){
      const img = screenToImg(sx,sy);
      handleAxisPick(img);
      render();
      return;
    }

    if (state.mode === 'select'){
      const handle = findCalibHandleAt(sx,sy);
      if (handle){ state.dragging = handle; return; }
      const hit = findPointAt(sx,sy);
      if (hit){
        state.dragging = {kind:'point', propId: hit.prop.id, idx: hit.idx};
        state.selectedPoint = hit;
        return;
      }
      state.selectedPoint = null;
      return;
    }

    if (state.mode === 'addpoint'){
      const prop = activeProp();
      if (!prop){ toast('Сначала выберите активное свойство слева', true); return; }
      const img = screenToImg(sx,sy);
      prop.points.push({px: img.px, py: img.py});
      refreshPropsList();
      render();
      return;
    }
  });

  window.addEventListener('mousemove', (e)=>{
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX-rect.left, sy = e.clientY-rect.top;

    if (state.panning){
      state.view.panX = state.panStart.panX + (sx-state.panStart.sx);
      state.view.panY = state.panStart.panY + (sy-state.panStart.sy);
      render();
      return;
    }

    if (state.dragging){
      const img = screenToImg(sx,sy);
      const d = state.dragging;
      if (d.kind === 'point'){
        const prop = state.properties.find(p=>p.id===d.propId);
        if (prop && prop.points[d.idx]){ prop.points[d.idx].px = img.px; prop.points[d.idx].py = img.py; }
      } else if (d.kind === 'xaxis'){
        const key = d.which===1?'p1':'p2';
        state.xAxis[key] = {px: img.px, py: img.py};
      } else if (d.kind === 'yaxis'){
        const axis = getYAxis(d.axisId);
        if (axis){ const key = d.which===1?'p1':'p2'; axis[key] = {px: img.px, py: img.py}; }
      }
      render();
      return;
    }

    if (workImageCanvas && sx>=0 && sy>=0 && sx<=canvas.width && sy<=canvas.height){
      const img = screenToImg(sx,sy);
      updateStatusReadout(img.px, img.py);
    }
  });

  window.addEventListener('mouseup', ()=>{
    state.panning = false;
    state.dragging = null;
    canvas.classList.remove('panning');
  });

  canvas.addEventListener('contextmenu', (e)=> e.preventDefault());

  wrap.addEventListener('dragover', e=>{ e.preventDefault(); });
  wrap.addEventListener('drop', e=>{
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f && /image\//.test(f.type)) loadImageFile(f);
  });

  new ResizeObserver(resizeCanvasToWrap).observe(wrap);
}

function updateStatusReadout(px, py){
  document.getElementById('statusPx').innerHTML = 'px: <b>'+Math.round(px)+', '+Math.round(py)+'</b>';
  const xv = xPixToVal(px);
  const active = activeProp();
  const axis = active ? getYAxis(active.yAxisId) : (state.yAxes[0]||null);
  const yv = axis ? yPixToVal(axis, py) : null;
  let s = '—';
  if (xv !== null) s = 'x=' + fmtNum(xv);
  if (yv !== null) s += '  y=' + fmtNum(active ? yv*active.multiplier : yv);
  document.getElementById('statusPhys').innerHTML = 'знач.: <b>'+s+'</b>';
}
