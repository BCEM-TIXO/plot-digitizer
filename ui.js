"use strict";

/* ======================================================================
   MODE / TOOLBAR
   ====================================================================== */

function setMode(m){
  state.mode = m;
  document.getElementById('modeSelect').classList.toggle('on', m==='select');
  document.getElementById('modeAddPoint').classList.toggle('on', m==='addpoint');
  document.getElementById('modePan').classList.toggle('on', m==='pan');
  canvas.classList.toggle('pan-mode', m==='pan');
  const labels = {select:'выбор', addpoint:'добавление точки', pan:'панорамирование',
    'pick-rot':'выбор точек поворота', 'pick-xaxis':'калибровка X', 'pick-yaxis':'калибровка Y',
    'pick-corners':'выбор углов рамки'};
  document.getElementById('statusMode').innerHTML = 'Режим: <b>'+(labels[m]||m)+'</b>';
  let hint = '';
  if (m === 'addpoint'){
    const p = activeProp();
    hint = p ? ('клик — добавить точку для «'+p.name+'»') : 'выберите активное свойство слева';
  } else if (m === 'select') hint = 'клик по точке — перетаскивание, Delete — удалить';
  else if (m === 'pan') hint = 'зажмите и тащите для панорамирования';
  else if (m === 'pick-corners'){
    const n = state.cornerPick.length;
    const names = ['верх-лево','верх-право','низ-право','низ-лево'];
    hint = n < 4 ? ('клик — угол «'+names[n]+'» ('+(n+1)+'/4)') : '';
  }
  document.getElementById('statusHint').textContent = hint;
}

function initToolbar(){
  document.getElementById('modeSelect').onclick = ()=> setMode('select');
  document.getElementById('modeAddPoint').onclick = ()=> setMode('addpoint');
  document.getElementById('modePan').onclick = ()=> setMode('pan');

  document.getElementById('btnZoomIn').onclick = ()=> zoomBy(1.25, canvas.width/2, canvas.height/2);
  document.getElementById('btnZoomOut').onclick = ()=> zoomBy(1/1.25, canvas.width/2, canvas.height/2);
  document.getElementById('btnZoomFit').onclick = ()=> { fitView(); render(); };

  document.getElementById('chkDimOthers').onchange = render;
  document.getElementById('chkShowCalib').onchange = render;

  window.addEventListener('keydown', (e)=>{
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space'){ if(state.mode!=='pan'){ e.preventDefault(); state._prevMode = state.mode; setMode('pan'); } }
    else if (e.key === 'v' || e.key==='V') setMode('select');
    else if (e.key === 'a' || e.key==='A') setMode('addpoint');
    else if (e.key === 'Delete' || e.key === 'Backspace'){
      if (state.selectedPoint){
        const {prop, idx} = state.selectedPoint;
        prop.points.splice(idx,1);
        state.selectedPoint = null;
        refreshPropsList();
        render();
      }
    }
  });
  window.addEventListener('keyup', (e)=>{
    if (e.code === 'Space' && state.mode === 'pan' && state._prevMode){
      setMode(state._prevMode); state._prevMode = null;
    }
  });
}

/* ======================================================================
   PROJECT NAME
   ====================================================================== */

function initProjectName(){
  const inp = document.getElementById('projectName');
  inp.value = state.projectName;
  inp.addEventListener('input', e=>{ state.projectName = e.target.value; });
}

/* ======================================================================
   ROTATION
   ====================================================================== */

function initRotation(){
  document.getElementById('btnPickRotation').onclick = ()=>{
    if (!state.image){ toast('Сначала загрузите изображение', true); return; }
    if (state.frameCorners){
      toast('Коррекция по 4 углам активна — сначала отключите её (кнопка ниже), чтобы использовать простой поворот', true);
      return;
    }
    state.rotPick = {p1:null, p2:null};
    setMode('pick-rot');
    document.getElementById('btnPickRotation').classList.add('active');
    toast('Кликните 2 точки, которые должны быть на одной горизонтали');
  };

  document.getElementById('rotationDeg').addEventListener('change', (e)=>{
    if (state.frameCorners){ toast('Коррекция по 4 углам активна — поворот сейчас не действует', true); }
    const v = parseFloat(e.target.value);
    state.rotationDeg = isNaN(v)?0:v;
    rebuildWorkingImage();
    fitView();
    render();
  });
}

function applyRotationFromPicks(){
  const {p1,p2} = state.rotPick;
  if (!p1 || !p2) return;
  const dx = p2.px-p1.px, dy = p2.py-p1.py;
  const angleRad = Math.atan2(dy,dx);
  const angleDeg = angleRad*180/Math.PI;
  const newRot = (state.rotationDeg||0) - angleDeg;
  state.rotationDeg = round2(normalizeAngle(newRot));
  document.getElementById('rotationDeg').value = state.rotationDeg;
  state.rotPick = {p1:null, p2:null};
  document.getElementById('btnPickRotation').classList.remove('active');
  setMode('select');
  rebuildWorkingImage();
  fitView();
  render();
  toast('Поворот применён: ' + state.rotationDeg + '°');
}

/* ======================================================================
   FRAME CORNERS (perspective / homography correction)

   Optional alternative to the plain rotation above. Only relevant if the
   plot has a visible rectangular border on the scan/photo and that border
   looks like a non-parallelogram (perspective skew) rather than a simple
   tilt. Mutually exclusive with rotationDeg-based correction.
   ====================================================================== */

function initFrameCorners(){
  document.getElementById('btnPickCorners').onclick = ()=>{
    if (!state.image){ toast('Сначала загрузите изображение', true); return; }
    state.cornerPick = [];
    // show the raw, untransformed image so clicks are recorded in the same
    // coordinate space frameCorners is defined in
    showRawImageForCornerPicking();
    setMode('pick-corners');
    document.getElementById('btnPickCorners').classList.add('active');
    fitView();
    render();
    toast('Кликните 4 угла рамки графика по порядку: верх-лево, верх-право, низ-право, низ-лево');
  };

  document.getElementById('btnResetCorners').onclick = ()=>{
    state.frameCorners = null;
    state.cornerPick = [];
    refreshFrameCornersUI();
    rebuildWorkingImage();
    fitView();
    render();
    toast('Коррекция по 4 углам отключена — используется обычный поворот');
  };
}

function applyCornerPicks(){
  const cp = state.cornerPick;
  if (cp.length !== 4) return;
  state.frameCorners = { tl: {x:cp[0].px,y:cp[0].py}, tr: {x:cp[1].px,y:cp[1].py},
                          br: {x:cp[2].px,y:cp[2].py}, bl: {x:cp[3].px,y:cp[3].py} };
  state.cornerPick = [];
  document.getElementById('btnPickCorners').classList.remove('active');
  setMode('select');
  refreshFrameCornersUI();
  rebuildWorkingImage();
  fitView();
  render();
  toast('Коррекция перспективы применена');
}

function refreshFrameCornersUI(){
  const status = document.getElementById('frameCornersStatus');
  const resetBtn = document.getElementById('btnResetCorners');
  if (state.frameCorners){
    status.textContent = 'активна (4 угла заданы)';
    status.classList.add('set'); status.classList.remove('unset');
    resetBtn.disabled = false;
  } else {
    status.textContent = 'не используется';
    status.classList.remove('set'); status.classList.add('unset');
    resetBtn.disabled = true;
  }
}

/* ======================================================================
   AXIS CALIBRATION UI
   ====================================================================== */

function handleAxisPick(img){
  const target = state.pickTarget;
  if (!target) return;
  if (target.type === 'xaxis'){
    state.xAxis[target.which===1?'p1':'p2'] = {px: img.px, py: img.py};
  } else if (target.type === 'yaxis'){
    const axis = getYAxis(target.axisId);
    if (axis) axis[target.which===1?'p1':'p2'] = {px: img.px, py: img.py};
  }
  state.pickTarget = null;
  setMode('select');
  refreshXAxisUI();
  refreshYAxesUI();
}

function refreshXAxisUI(){
  const box = document.getElementById('xAxisPoints');
  const a = state.xAxis;
  box.innerHTML = '';
  box.appendChild(makeCalibPointRow('X1', a.p1, ()=>startPick('xaxis', 1)));
  box.appendChild(makeCalibPointRow('X2', a.p2, ()=>startPick('xaxis', 2)));
  document.getElementById('xVal1').value = a.val1;
  document.getElementById('xVal2').value = a.val2;
}

function initXAxisInputs(){
  document.getElementById('xVal1').addEventListener('input', e=>{ state.xAxis.val1 = parseFloat(e.target.value)||0; render(); });
  document.getElementById('xVal2').addEventListener('input', e=>{ state.xAxis.val2 = parseFloat(e.target.value)||0; render(); });
}

function makeCalibPointRow(label, pt, onPick){
  const div = document.createElement('div');
  div.className = 'calib-point';
  const head = document.createElement('div');
  head.className = 'calib-point-head';
  head.innerHTML = '<span>'+label+'</span><span class="status '+(pt?'set':'unset')+'">'+(pt? ('px '+Math.round(pt.px)+','+Math.round(pt.py)) : 'не задано')+'</span>';
  div.appendChild(head);
  const btn = document.createElement('button');
  btn.className = 'pick-btn' + (pt?' done':'');
  btn.textContent = pt ? 'Переставить точку' : 'Указать на изображении →';
  btn.onclick = onPick;
  div.appendChild(btn);
  return div;
}

function startPick(type, which, axisId){
  if (!workImageCanvas){ toast('Сначала загрузите изображение', true); return; }
  state.pickTarget = {type, which, axisId};
  setMode(type === 'xaxis' ? 'pick-xaxis' : 'pick-yaxis');
  toast('Кликните на изображении, где находится точка ' + which);
}

/* ---- Y sub-axes ---- */

function initYAxesSection(){
  document.getElementById('btnAddYAxis').onclick = ()=>{ addYAxis(); refreshYAxesUI(); };
}

function refreshYAxesUI(){
  const list = document.getElementById('yAxesList');
  list.innerHTML = '';
  document.getElementById('yAxesCount').textContent = state.yAxes.length ? '('+state.yAxes.length+')' : '';
  for (const axis of state.yAxes){
    list.appendChild(renderYAxisCard(axis));
  }
}

function renderYAxisCard(axis){
  const card = document.createElement('div');
  card.className = 'axis-card';

  const head = document.createElement('div');
  head.className = 'axis-card-head';
  const sw = document.createElement('div');
  sw.className = 'axis-swatch';
  sw.style.background = axis.color;
  head.appendChild(sw);
  const nameInp = document.createElement('input');
  nameInp.type = 'text'; nameInp.value = axis.name;
  nameInp.addEventListener('input', e=>{
    axis.name = e.target.value;
    updatePropMetaLabels(axis.id, axis.name);
    render();
  });
  head.appendChild(nameInp);

  const dupBtn = document.createElement('button');
  dupBtn.className = 'btn ghost small'; dupBtn.textContent = '⧉';
  dupBtn.title = 'Дублировать подось (с той же калибровкой)';
  dupBtn.onclick = ()=>{
    duplicateYAxis(axis.id);
    refreshYAxesUI();
    refreshPropsList();
    toast('Подось продублирована');
  };
  head.appendChild(dupBtn);

  const delBtn = document.createElement('button');
  delBtn.className = 'btn ghost danger small'; delBtn.textContent = '✕';
  delBtn.title = 'Удалить подось';
  delBtn.onclick = ()=>{
    if (state.properties.some(p=>p.yAxisId===axis.id)){
      toast('Сначала отвяжите свойства от этой подоси', true); return;
    }
    state.yAxes = state.yAxes.filter(a=>a.id!==axis.id);
    refreshYAxesUI();
    render();
  };
  head.appendChild(delBtn);
  card.appendChild(head);

  const pointsBox = document.createElement('div');
  pointsBox.appendChild(makeCalibPointRow('Y1', axis.p1, ()=>startPick('yaxis',1,axis.id)));
  pointsBox.appendChild(makeCalibPointRow('Y2', axis.p2, ()=>startPick('yaxis',2,axis.id)));
  card.appendChild(pointsBox);

  const row = document.createElement('div');
  row.className = 'field-row';
  row.style.marginTop = '6px';
  row.innerHTML = '<div class="field"><label>Значение Y1</label><input type="number" step="any" value="'+axis.val1+'"></div>'+
                  '<div class="field"><label>Значение Y2</label><input type="number" step="any" value="'+axis.val2+'"></div>';
  row.children[0].querySelector('input').addEventListener('input', e=>{ axis.val1 = parseFloat(e.target.value)||0; render(); });
  row.children[1].querySelector('input').addEventListener('input', e=>{ axis.val2 = parseFloat(e.target.value)||0; render(); });
  card.appendChild(row);

  return card;
}

/* ======================================================================
   PROPERTIES UI
   ====================================================================== */

function initPropsSection(){
  document.getElementById('btnAddProp').onclick = ()=>{ addProperty(); refreshPropsList(); render(); };
}

// Update just the meta label (axis name) shown on each collapsed property head,
// without rebuilding the whole list (keeps focus intact elsewhere).
function updatePropMetaLabels(axisId, newName){
  document.querySelectorAll('.prop-card[data-yaxis-id="'+axisId+'"] .prop-meta').forEach(el=>{
    el.textContent = newName;
  });
}

function refreshPropsList(){
  const list = document.getElementById('propsList');
  list.innerHTML = '';
  document.getElementById('propsCount').textContent = state.properties.length ? '('+state.properties.length+')' : '';
  document.getElementById('propsEmptyHint').style.display = state.properties.length ? 'none' : 'block';
  for (const prop of state.properties){
    list.appendChild(renderPropCard(prop));
  }
  const active = activeProp();
  document.getElementById('activePropIndicator').innerHTML = active
    ? ('активно: <b style="color:'+active.color+'">●</b> '+escapeHtml(active.name))
    : '';
}

// Re-render only the list, but if the user is currently focused inside the
// active property's name field, don't touch that input (avoids focus loss).
function refreshPropsListPreserveFocus(){
  const activeEl = document.activeElement;
  if (activeEl && activeEl.classList && activeEl.classList.contains('prop-name-input')){
    // just update axis-select / meta text elsewhere, skip full rebuild
    return;
  }
  refreshPropsList();
}

function renderPropCard(prop){
  const card = document.createElement('div');
  card.className = 'prop-card' + (prop.id===state.activePropId?' active':'');
  card.dataset.yaxisId = prop.yAxisId;

  const head = document.createElement('div');
  head.className = 'prop-head';
  head.onclick = (e)=>{
    if (e.target.closest('.prop-vis-toggle')) return;
    if (e.target.closest('.prop-name-input')) return;
    state.activePropId = prop.id;
    refreshPropsList();
    render();
  };
  const sw = document.createElement('div'); sw.className='prop-swatch'; sw.style.background = prop.color;
  head.appendChild(sw);

  // Name shown as text in collapsed state, editable input only when active —
  // but we keep it as a live-updating <span> here and use a separate input in body.
  const nameEl = document.createElement('div'); nameEl.className='prop-name'; nameEl.textContent = prop.name;
  head.appendChild(nameEl);

  const axis = getYAxis(prop.yAxisId);
  const meta = document.createElement('div'); meta.className = 'prop-meta';
  meta.textContent = axis ? axis.name : '—';
  head.appendChild(meta);
  const vis = document.createElement('div');
  vis.className = 'prop-vis-toggle' + (prop.visible?'':' hidden-eye');
  vis.textContent = prop.visible ? '👁' : '⦻';
  vis.onclick = ()=>{ prop.visible = !prop.visible; refreshPropsList(); render(); };
  head.appendChild(vis);
  card.appendChild(head);

  if (prop.id === state.activePropId){
    const body = document.createElement('div');
    body.className = 'prop-body';

    const nameField = document.createElement('div'); nameField.className='field';
    nameField.innerHTML = '<label>Название</label>';
    const nameInp = document.createElement('input');
    nameInp.type='text'; nameInp.value = prop.name; nameInp.className = 'prop-name-input';
    nameInp.addEventListener('input', e=>{
      prop.name = e.target.value;
      // update the collapsed-head label + active indicator directly,
      // WITHOUT rebuilding the DOM (that would kill focus/caret position)
      nameEl.textContent = prop.name;
      const indicator = document.getElementById('activePropIndicator');
      indicator.innerHTML = 'активно: <b style="color:'+prop.color+'">●</b> '+escapeHtml(prop.name);
    });
    nameField.appendChild(nameInp);
    body.appendChild(nameField);

    const row1 = document.createElement('div'); row1.className='field-row';
    const axisField = document.createElement('div'); axisField.className='field';
    axisField.innerHTML = '<label>Подось Y</label>';
    const sel = document.createElement('select');
    for (const a of state.yAxes){
      const opt = document.createElement('option'); opt.value=a.id; opt.textContent = a.name;
      if (a.id === prop.yAxisId) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', e=>{
      prop.yAxisId = e.target.value;
      card.dataset.yaxisId = prop.yAxisId;
      const newAxis = getYAxis(prop.yAxisId);
      meta.textContent = newAxis ? newAxis.name : '—';
      render();
    });
    axisField.appendChild(sel);
    row1.appendChild(axisField);

    const multField = document.createElement('div'); multField.className='field';
    multField.innerHTML = '<label>Множитель</label>';
    const multInp = document.createElement('input'); multInp.type='number'; multInp.step='any'; multInp.value = prop.multiplier;
    multInp.addEventListener('input', e=>{ prop.multiplier = parseFloat(e.target.value); if(isNaN(prop.multiplier)) prop.multiplier=1; render(); });
    multField.appendChild(multInp);
    row1.appendChild(multField);
    body.appendChild(row1);

    const colorField = document.createElement('div'); colorField.className='field';
    colorField.innerHTML = '<label>Цвет</label>';
    const chipWrap = document.createElement('div'); chipWrap.className='chip-select';
    for (const c of PALETTE){
      const dot = document.createElement('div');
      dot.className = 'color-dot' + (c===prop.color?' sel':'');
      dot.style.background = c;
      dot.onclick = ()=>{ prop.color = c; refreshPropsList(); render(); };
      chipWrap.appendChild(dot);
    }
    colorField.appendChild(chipWrap);
    body.appendChild(colorField);

    const npts = document.createElement('div'); npts.className = 'prop-npts';
    npts.textContent = prop.points.length + ' точ' + pluralPoints(prop.points.length);
    body.appendChild(npts);

    const rowBtns = document.createElement('div'); rowBtns.className='btn-row'; rowBtns.style.marginTop='8px';
    const btnClear = document.createElement('button'); btnClear.className='btn small danger'; btnClear.textContent='Очистить точки';
    btnClear.onclick = ()=>{ prop.points = []; refreshPropsList(); render(); };
    const btnDel = document.createElement('button'); btnDel.className='btn small danger'; btnDel.textContent='Удалить свойство';
    btnDel.onclick = ()=>{
      state.properties = state.properties.filter(p=>p.id!==prop.id);
      if (state.activePropId === prop.id) state.activePropId = state.properties.length? state.properties[0].id : null;
      refreshPropsList(); render();
    };
    rowBtns.appendChild(btnClear); rowBtns.appendChild(btnDel);
    body.appendChild(rowBtns);

    card.appendChild(body);
  }
  return card;
}

/* ======================================================================
   IMAGE LOADING
   ====================================================================== */

function initImageLoading(){
  document.getElementById('btnLoadImage').onclick = ()=> document.getElementById('fileImage').click();
  document.getElementById('fileImage').addEventListener('change', (e)=>{
    const f = e.target.files[0];
    if (!f) return;
    loadImageFile(f);
    e.target.value = '';
  });
}

function loadImageFile(f){
  const reader = new FileReader();
  reader.onload = (ev)=>{
    const img = new Image();
    img.onload = ()=>{
      state.image = img;
      state.imageDataURL = ev.target.result;
      state.rotationDeg = 0;
      state.frameCorners = null; // corners from a previous image no longer apply
      document.getElementById('rotationDeg').value = 0;
      refreshFrameCornersUI();
      rebuildWorkingImage();
      document.getElementById('noImageMsg').style.display = 'none';
      // wait a frame so the canvas/wrap layout is settled before fitting the view
      requestAnimationFrame(()=>{
        resizeCanvasToWrap();
        fitView();
        render();
      });
      toast('Изображение загружено: ' + f.name);
    };
    img.onerror = ()=> toast('Не удалось загрузить изображение', true);
    img.src = ev.target.result;
  };
  reader.onerror = ()=> toast('Ошибка чтения файла', true);
  reader.readAsDataURL(f);
}

/* ======================================================================
   EXPORT / IMPORT PROJECT (UI wiring)
   ====================================================================== */

function initProjectIO(){
  document.getElementById('btnExportProject').onclick = exportProject;

  document.getElementById('btnImportProject').onclick = ()=> document.getElementById('fileProject').click();
  document.getElementById('fileProject').addEventListener('change', (e)=>{
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = (ev)=>{
      try {
        const data = JSON.parse(ev.target.result);
        importProjectData(data, onProjectImported);
        toast('Проект импортирован');
      } catch(err){
        console.error(err);
        toast('Ошибка чтения проекта: ' + err.message, true);
      }
    };
    reader.readAsText(f);
    e.target.value = '';
  });
}

function onProjectImported(){
  document.getElementById('projectName').value = state.projectName;
  document.getElementById('rotationDeg').value = state.rotationDeg;
  if (state.image) document.getElementById('noImageMsg').style.display = 'none';

  rebuildWorkingImage();
  refreshXAxisUI();
  refreshYAxesUI();
  refreshPropsList();
  refreshFrameCornersUI();
  setMode('select');

  // same layout-settle fix as initial load: wait a frame before fitting/rendering
  requestAnimationFrame(()=>{
    resizeCanvasToWrap();
    fitView();
    render();
  });
}
