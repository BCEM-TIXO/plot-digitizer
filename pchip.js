"use strict";

/* ======================================================================
   GENERIC UTILITIES
   ====================================================================== */

function uid(prefix){ return prefix + '_' + Math.random().toString(36).slice(2,9); }

const PALETTE = ['#ff8a3d','#5fd3a3','#5cb3ff','#e8637a','#d0a8ff','#f0d858','#7de8d8','#ff9ec7','#a3e04a','#8fa3ff'];
let paletteIdx = 0;
function nextColor(){ const c = PALETTE[paletteIdx % PALETTE.length]; paletteIdx++; return c; }

function toast(msg, isErr){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.toggle('err', !!isErr);
  t.classList.add('show');
  clearTimeout(toast._h);
  toast._h = setTimeout(()=> t.classList.remove('show'), 2600);
}

function fmtNum(n, digits){
  if (n === null || n === undefined || isNaN(n)) return '—';
  digits = digits === undefined ? 4 : digits;
  const a = Math.abs(n);
  if (a !== 0 && (a < 1e-4 || a >= 1e6)) return n.toExponential(3);
  let s = n.toFixed(digits);
  s = s.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
  return s;
}

function escapeHtml(s){ return s.replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

function pluralPoints(n){
  const mod10 = n%10, mod100 = n%100;
  if (mod10===1 && mod100!==11) return 'ка';
  if ([2,3,4].includes(mod10) && ![12,13,14].includes(mod100)) return 'ки';
  return 'ек';
}

function normalizeAngle(a){ while(a>180)a-=360; while(a<-180)a+=360; return a; }
function round2(n){ return Math.round(n*100)/100; }

/* ======================================================================
   PCHIP (Fritsch-Carlson monotone cubic Hermite interpolation)
   Given sorted unique x[], y[] -> returns derivatives d[] at each node,
   such that CubicHermiteSpline(x, y, d) in scipy reproduces the same curve.
   ====================================================================== */

function pchipSlopes(x, y){
  const n = x.length;
  const d = new Array(n).fill(0);
  if (n < 2) return d;
  if (n === 2){
    const s = (y[1]-y[0])/(x[1]-x[0]);
    d[0] = s; d[1] = s;
    return d;
  }
  const h = new Array(n-1), delta = new Array(n-1);
  for (let i=0;i<n-1;i++){
    h[i] = x[i+1]-x[i];
    delta[i] = (y[i+1]-y[i]) / h[i];
  }
  // interior points
  for (let i=1;i<n-1;i++){
    if (delta[i-1] === 0 || delta[i] === 0 || (delta[i-1] > 0) !== (delta[i] > 0)){
      d[i] = 0;
    } else {
      const w1 = 2*h[i] + h[i-1];
      const w2 = h[i] + 2*h[i-1];
      d[i] = (w1 + w2) / (w1/delta[i-1] + w2/delta[i]);
    }
  }
  // endpoints (non-centered three-point formula, then limited for monotonicity)
  function endSlope(h0,h1,d0,d1){
    let m = ((2*h0+h1)*d0 - h0*d1) / (h0+h1);
    if ((m>0) !== (d0>0) && m !== 0 && d0 !== 0) m = 0;
    else if ((d0>0) !== (d1>0) && Math.abs(m) > 3*Math.abs(d0)) m = 3*d0;
    return m;
  }
  d[0] = endSlope(h[0],h[1],delta[0],delta[1]);
  d[n-1] = endSlope(h[n-2],h[n-3],delta[n-2],delta[n-3]);
  return d;
}

function hermiteEval(x, y, d, xq){
  const n = x.length;
  if (n === 0) return NaN;
  if (n === 1) return y[0];
  if (xq <= x[0]) {
    // linear extrapolation using slope at first node
    return y[0] + d[0]*(xq-x[0]);
  }
  if (xq >= x[n-1]) {
    return y[n-1] + d[n-1]*(xq-x[n-1]);
  }
  let lo=0, hi=n-1;
  while (hi-lo>1){ const mid=(lo+hi)>>1; if (x[mid] <= xq) lo=mid; else hi=mid; }
  const i=lo, h=x[i+1]-x[i], t=(xq-x[i])/h;
  const h00=(1+2*t)*(1-t)*(1-t), h10=t*(1-t)*(1-t), h01=t*t*(3-2*t), h11=t*t*(t-1);
  return h00*y[i] + h10*h*d[i] + h01*y[i+1] + h11*h*d[i+1];
}
