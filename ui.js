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
    'pick-rot':'выбор точек поворота', 'pick-xaxis':'калибровка X', 'pick-yaxis':'калибровка Y'};
  document.getElementById('statusMode').innerHTML = 'Режим: <b>'+(labels[m]||m)+'</b>';
  let hint = '';
  if (m === 'addpoint'){
    const p = activeProp();
    hint = p ? ('клик — добавить точку для «'+p.name+'»') : 'выберите активное свойство слева';
  } else if (m === 'select') hint = 'клик по точке — перетаскивание, Delete — удалить';
  else if (m === 'pan') hint = 'зажмите и тащите для панорамирования';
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
  const curveSamples = document.getElementById('curveSamples');
  curveSamples.value = state.curveSamples;
  curveSamples.addEventListener('input', e=>{
    const value = Math.round(parseFloat(e.target.value));
    state.curveSamples = Number.isFinite(value) ? Math.min(2000, Math.max(20, value)) : 120;
    render();
  });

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
    state.rotPick = {p1:null, p2:null};
    setMode('pick-rot');
    document.getElementById('btnPickRotation').classList.add('active');
    toast('Кликните 2 точки, которые должны быть на одной горизонтали');
  };

  document.getElementById('rotationDeg').addEventListener('change', (e)=>{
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
  const originalP1 = workingToOriginal(p1, state.rotationDeg);
  const originalP2 = workingToOriginal(p2, state.rotationDeg);
  const dx = p2.px-p1.px, dy = p2.py-p1.py;
  const angleRad = Math.atan2(dy,dx);
  const angleDeg = angleRad*180/Math.PI;
  const newRot = (state.rotationDeg||0) - angleDeg;
  state.rotationDeg = round2(normalizeAngle(newRot));
  document.getElementById('rotationDeg').value = state.rotationDeg;
  state.xAxis.p1 = originalToWorking(originalP1, state.rotationDeg);
  state.xAxis.p2 = originalToWorking(originalP2, state.rotationDeg);
  state.rotPick = {p1:null, p2:null};
  document.getElementById('btnPickRotation').classList.remove('active');
  setMode('select');
  rebuildWorkingImage();
  fitView();
  refreshXAxisUI();
  render();
  toast('Поворот применён: ' + state.rotationDeg + '°');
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
    setYAxisPoint(target.axisId, target.which, img);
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

/* ---- Y axes ---- */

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
  dupBtn.title = 'Дублировать ось (с общими точками Y1/Y2)';
  dupBtn.onclick = ()=>{
    duplicateYAxis(axis.id);
    refreshYAxesUI();
    refreshPropsList();
    toast('Ось продублирована: точки Y1/Y2 связаны');
  };
  head.appendChild(dupBtn);

  const delBtn = document.createElement('button');
  delBtn.className = 'btn ghost danger small'; delBtn.textContent = '✕';
  delBtn.title = 'Удалить ось';
  delBtn.onclick = ()=>{
    if (state.properties.some(p=>p.yAxisId===axis.id)){
      toast('Сначала отвяжите свойства от этой оси', true); return;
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
    axisField.innerHTML = '<label>Ось Y</label>';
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
    handleIncomingFile(f);
    e.target.value = '';
  });

  initFileDropAndPaste();
}

function fileKind(f){
  const name = (f.name || '').toLowerCase();
  if ((f.type || '').startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/.test(name)) return 'image';
  if (f.type === 'application/json' || /\.json$/.test(name)) return 'project';
  return null;
}

function handleIncomingFile(f){
  const kind = fileKind(f);
  if (kind === 'image') loadImageFile(f);
  else if (kind === 'project') loadProjectFile(f);
  else toast('Поддерживаются изображения и проекты JSON', true);
}

function initFileDropAndPaste(){
  const dropTarget = document.getElementById('canvas-wrap');
  let dragDepth = 0;

  dropTarget.addEventListener('dragenter', e=>{
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    dragDepth++;
    dropTarget.classList.add('file-dragging');
  });
  dropTarget.addEventListener('dragover', e=>{
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  dropTarget.addEventListener('dragleave', ()=>{
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropTarget.classList.remove('file-dragging');
  });
  dropTarget.addEventListener('drop', e=>{
    e.preventDefault();
    dragDepth = 0;
    dropTarget.classList.remove('file-dragging');
    const files = Array.from(e.dataTransfer.files || []);
    if (!files.length) return;
    if (files.length > 1) toast('Будет открыт только первый файл');
    handleIncomingFile(files[0]);
  });

  window.addEventListener('paste', e=>{
    const target = e.target;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    const files = Array.from(e.clipboardData && e.clipboardData.files || []);
    const file = files.find(f=>fileKind(f));
    if (file){
      e.preventDefault();
      handleIncomingFile(file);
      return;
    }

    const text = (e.clipboardData && e.clipboardData.getData('text/plain') || '').trim();
    if (!text.startsWith('{')) return;
    try {
      const data = JSON.parse(text);
      if (data.format !== 'plot-digitizer-project' && (!data.calibration || !data.properties)) return;
      e.preventDefault();
      importProjectPayload(data, 'из буфера');
    } catch(err){
      // Ignore ordinary clipboard text that only happens to start with a brace.
    }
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
      document.getElementById('rotationDeg').value = 0;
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
    handleIncomingFile(f);
    e.target.value = '';
  });
}

function loadProjectFile(f){
  const reader = new FileReader();
  reader.onload = (ev)=>{
    try {
      const data = JSON.parse(ev.target.result);
      importProjectPayload(data, f.name || 'из буфера');
    } catch(err){
      console.error(err);
      toast('Ошибка чтения проекта: ' + err.message, true);
    }
  };
  reader.onerror = ()=> toast('Ошибка чтения файла проекта', true);
  reader.readAsText(f);
}

function importProjectPayload(data, sourceName){
  try {
    importProjectData(data, ()=>{
      onProjectImported();
      toast('Проект импортирован: ' + sourceName);
    });
  } catch(err){
    console.error(err);
    toast('Ошибка чтения проекта: ' + err.message, true);
  }
}

function onProjectImported(){
  document.getElementById('projectName').value = state.projectName;
  document.getElementById('rotationDeg').value = state.rotationDeg;
  document.getElementById('curveSamples').value = state.curveSamples;
  if (state.image) document.getElementById('noImageMsg').style.display = 'none';

  rebuildWorkingImage();
  refreshXAxisUI();
  refreshYAxesUI();
  refreshPropsList();
  setMode('select');

  // same layout-settle fix as initial load: wait a frame before fitting/rendering
  requestAnimationFrame(()=>{
    resizeCanvasToWrap();
    fitView();
    render();
  });
}
