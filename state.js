"use strict";

/* ======================================================================
   STATE
   ====================================================================== */

const state = {
  projectName: 'Без названия',

  image: null,          // HTMLImageElement
  imageDataURL: null,
  imgW: 0, imgH: 0,
  rotationDeg: 0,

  view: { scale: 1, panX: 0, panY: 0 },
  curveSamples: 240,

  xAxis: { p1: null, p2: null, val1: 0, val2: 1 }, // p1/p2 = {px,py} in working-image space

  yAxes: [], // {id,name,color,p1,p2,val1,val2,pointLinkId}
  properties: [], // {id,name,yAxisId,color,multiplier,visible,points:[{px,py}]}

  activePropId: null,

  mode: 'select', // select | addpoint | pan | pick-rot | pick-xaxis | pick-yaxis
  pickTarget: null, // context for pick modes: {type:'xaxis'|'yaxis', which:1|2, axisId}

  dragging: null, // {kind:'point', propId, idx} or {kind:'xaxis',which} or {kind:'yaxis',axisId,which} or {kind:'corner',which}
  rotPick: { p1: null, p2: null }, // temp px points on working image for rotation calc

  panning: false,
  panStart: null,
  selectedPoint: null,
};

function activeProp(){
  return state.properties.find(p => p.id === state.activePropId) || null;
}
function getYAxis(id){ return state.yAxes.find(a=>a.id===id) || null; }

function setYAxisPoint(axisId, which, point){
  const axis = getYAxis(axisId);
  if (!axis) return;
  const key = which===1 ? 'p1' : 'p2';
  const linkedAxes = axis.pointLinkId
    ? state.yAxes.filter(a=>a.pointLinkId === axis.pointLinkId)
    : [axis];
  for (const linkedAxis of linkedAxes){
    linkedAxis[key] = {px: point.px, py: point.py};
  }
}

/* ======================================================================
   AXIS CALIBRATION MATH
   ====================================================================== */

function xPixToVal(px){
  const a = state.xAxis;
  if (!a.p1 || !a.p2) return null;
  const t = (px - a.p1.px) / (a.p2.px - a.p1.px);
  return a.val1 + t*(a.val2 - a.val1);
}
function yPixToVal(axis, py){
  if (!axis || !axis.p1 || !axis.p2) return null;
  const t = (py - axis.p1.py) / (axis.p2.py - axis.p1.py);
  return axis.val1 + t*(axis.val2 - axis.val1);
}

function propPhysicalPoints(prop){
  const axis = getYAxis(prop.yAxisId);
  const out = [];
  for (const p of prop.points){
    const xv = xPixToVal(p.px);
    const yv = axis ? yPixToVal(axis, p.py) : null;
    if (xv === null || yv === null) continue;
    out.push({ x: xv, y: yv * prop.multiplier });
  }
  out.sort((a,b)=>a.x-b.x);
  // merge duplicate x (keep last) to keep PCHIP well-defined
  const dedup = [];
  for (const pt of out){
    if (dedup.length && Math.abs(dedup[dedup.length-1].x - pt.x) < 1e-12){
      dedup[dedup.length-1] = pt;
    } else dedup.push(pt);
  }
  return dedup;
}

function propPchip(prop){
  const pts = propPhysicalPoints(prop);
  if (pts.length < 2) return null;
  const x = pts.map(p=>p.x), y = pts.map(p=>p.y);
  const d = pchipSlopes(x,y);
  return { x, y, d };
}

/* ======================================================================
   Y AXES
   ====================================================================== */

function addYAxis(preset){
  const axis = Object.assign({
    id: uid('yaxis'),
    name: 'Ось ' + (state.yAxes.length+1),
    color: nextColor(),
    p1: null, p2: null,
    pointLinkId: null,
    val1: 0, val2: 1
  }, preset||{});
  state.yAxes.push(axis);
  return axis;
}

function duplicateYAxis(axisId){
  const src = getYAxis(axisId);
  if (!src) return null;
  const pointLinkId = src.pointLinkId || uid('yaxislink');
  src.pointLinkId = pointLinkId;
  const copy = {
    id: uid('yaxis'),
    name: src.name + ' (копия)',
    color: nextColor(),
    pointLinkId,
    p1: src.p1 ? {px:src.p1.px, py:src.p1.py} : null,
    p2: src.p2 ? {px:src.p2.px, py:src.p2.py} : null,
    val1: src.val1, val2: src.val2
  };
  state.yAxes.push(copy);
  return copy;
}

/* ======================================================================
   PROPERTIES
   ====================================================================== */

function addProperty(){
  if (state.yAxes.length === 0) addYAxis();
  const prop = {
    id: uid('prop'),
    name: 'Свойство ' + (state.properties.length+1),
    yAxisId: state.yAxes[0].id,
    color: nextColor(),
    multiplier: 1,
    visible: true,
    points: []
  };
  state.properties.push(prop);
  state.activePropId = prop.id;
  return prop;
}

/* ======================================================================
   EXPORT / IMPORT PROJECT
   ====================================================================== */

function buildExportData(){
  const propsOut = state.properties.map(prop=>{
    const model = propPchip(prop);
    const physPts = propPhysicalPoints(prop);
    return {
      id: prop.id,
      name: prop.name,
      y_axis_id: prop.yAxisId,
      color: prop.color,
      multiplier: prop.multiplier,
      visible: prop.visible,
      points_px: prop.points.map(p=>({px:p.px, py:p.py})),
      points_physical: physPts.map(p=>({x:p.x, y:p.y})),
      pchip: model ? { x: model.x, y: model.y, dydx: model.d } : null
    };
  });

  return {
    format: 'plot-digitizer-project',
    version: 1,
    name: state.projectName,
    exported_at: new Date().toISOString(),
    image: {
      data_url: state.imageDataURL,
      rotation_deg: state.rotationDeg,
      working_width: state.imgW,
      working_height: state.imgH
    },
    display: {
      curve_samples: state.curveSamples
    },
    calibration: {
      x_axis: {
        p1: state.xAxis.p1, p2: state.xAxis.p2,
        val1: state.xAxis.val1, val2: state.xAxis.val2
      },
      y_axes: state.yAxes.map(a=>({
        id: a.id, name: a.name, color: a.color,
        p1: a.p1, p2: a.p2, point_link_id: a.pointLinkId || null,
        val1: a.val1, val2: a.val2
      }))
    },
    properties: propsOut
  };
}

function exportProject(){
  if (!state.image){ toast('Нечего экспортировать — загрузите изображение', true); return; }
  const data = buildExportData();
  const blob = new Blob([JSON.stringify(data, null, 2)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
  const safeName = (state.projectName||'project').replace(/[^\w\-\u0400-\u04FF]+/g,'_').slice(0,60);
  a.href = url; a.download = safeName + '_' + stamp + '.json';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url), 4000);
  toast('Проект экспортирован');
}

function importProjectData(data, onDone){
  if (!data || (data.format !== 'plot-digitizer-project' && (!data.calibration || !data.properties))){
    throw new Error('неизвестный формат файла');
  }

  const finish = ()=>{
    state.projectName = data.name || 'Без названия';
    state.rotationDeg = (data.image && data.image.rotation_deg) || 0;
    state.curveSamples = data.display && data.display.curve_samples !== undefined
      ? Math.min(2000, Math.max(20, Math.round(Number(data.display.curve_samples) || 120)))
      : 120;

    const xa = (data.calibration && data.calibration.x_axis) || {};
    state.xAxis = { p1: xa.p1||null, p2: xa.p2||null, val1: xa.val1||0, val2: (xa.val2===undefined?1:xa.val2) };

    state.yAxes = ((data.calibration && data.calibration.y_axes) || []).map(a=>({
      id: a.id || uid('yaxis'), name: a.name||'Ось', color: a.color||nextColor(),
      p1: a.p1||null, p2: a.p2||null, pointLinkId: a.point_link_id||null,
      val1: a.val1||0, val2: (a.val2===undefined?1:a.val2)
    }));

    state.properties = (data.properties||[]).map(p=>({
      id: p.id || uid('prop'), name: p.name||'Свойство', yAxisId: p.y_axis_id,
      color: p.color || nextColor(), multiplier: (p.multiplier===undefined?1:p.multiplier),
      visible: p.visible===undefined?true:p.visible,
      points: (p.points_px||[]).map(pt=>({px:pt.px, py:pt.py}))
    }));
    state.activePropId = state.properties.length ? state.properties[0].id : null;

    if (onDone) onDone();
  };

  if (data.image && data.image.data_url){
    const img = new Image();
    img.onload = ()=>{
      state.image = img;
      state.imageDataURL = data.image.data_url;
      finish();
    };
    img.onerror = ()=>{ toast('Не удалось восстановить изображение из проекта', true); finish(); };
    img.src = data.image.data_url;
  } else {
    finish();
  }
}
