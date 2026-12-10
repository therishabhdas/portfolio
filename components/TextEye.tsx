"use client";

import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";

/**
 * A giant ASCII-art eye that fills its parent (give the parent a size).
 * The eye is shaded into a grid of characters on the CPU; WebGL expands the grid with a
 * glyph atlas and a radial bulge warp, so characters are bigger near the eye and smaller at the edges.
 *   <div style={{ position: 'fixed', inset: 0 }}><TextEye /></div>
 */

/* ===================== ASCII eye core (pure, no DOM) ===================== */
const RAMP = " .`',:;-~\"_^!ilI+=<>?rcvunxzjftLCJUYXZO0Qoahkbdpqwm*#MW&8%B@$";
const EXTRA = "|/\\()[]{}1";
const ATLAS: string = Array.from(new Set(RAMP + EXTRA)).join("");
const NR = RAMP.length;
const ix = (c: string) => ATLAS.indexOf(c);
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dens = (b: number) => {
  const k = Math.round(b * (NR - 1));
  return k < 0 ? 0 : k >= NR ? NR - 1 : k;
};
const IB = ix("|"),
  IS_ = ix("/"),
  IBS = ix("\\"),
  ID = ix("-"),
  IT = ix("~"),
  IE = ix("="),
  IAT = ix("@");
const IO = ix("o"),
  IST = ix("*"),
  IHS = ix("#"),
  IDOT = ix("."),
  ISEMI = ix(";"),
  I1 = ix("1"),
  IPL = ix("+");
const dirChar = (a0: number) => {
  const a = ((a0 % Math.PI) + Math.PI) % Math.PI;
  return a < Math.PI / 8 || a > (7 * Math.PI) / 8
    ? ID
    : a < (3 * Math.PI) / 8
      ? IBS
      : a < (5 * Math.PI) / 8
        ? IB
        : IS_;
};
const hash = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// eye geometry: u across the eye width (-1..1), v vertical (units of A, down is +)
let EX = 1.5;
const S_ = (u: number) => Math.max(0, 1 - u * u);
const oU = (u: number) => -0.68 * Math.pow(S_(u + 0.2 * S_(u)), 0.8) - 0.07 * u; // open upper lid
const oL = (u: number) =>
  0.42 * Math.pow(S_(u - 0.12 * S_(u)), 0.95) - 0.07 * u; // open lower lid
const cL = (u: number) => 0.22 * Math.pow(S_(u), 0.9) - 0.07 * u; // closed lid line
// the upper lid follows the gaze: it rises more when looking up so the iris can go high
const lg = (iv: number) => (iv < 0 ? 0.8 * iv : 0.8 * iv);
const browY = (u: number) => -1.02 - 0.12 * (1 - u * u) + 0.07 * u;

// bulge warp: radial map screen->grid; grid cells are uniform, so on screen they are bigger near the eye centre
const D0 = 0.62,
  D1 = 1.25,
  RK = 1.3;
const rhoOf = (r: number) => {
  const x = Math.min(r / RK, 1);
  return (
    D0 * r +
    (D1 - D0) *
      (r <= RK ? RK * (x * x * x - 0.5 * x * x * x * x) : r - 0.5 * RK)
  );
};
const dOf = (r: number) => {
  const x = Math.min(r / RK, 1);
  return D0 + (D1 - D0) * (x * x * (3 - 2 * x));
};
const invRho = (rho: number) => {
  const rk = rhoOf(RK);
  if (rho >= rk) return RK + (rho - rk) / D1;
  let r = rho / D0;
  for (let i = 0; i < 8; i++) r -= (rhoOf(r) - rho) / dOf(r);
  return Math.max(0, r);
};

type Grid = {
  cols: number;
  rows: number;
  n: number;
  q0x: number;
  q0y: number;
  UX: Float32Array;
  U: Float32Array;
  V: Float32Array;
  CSX: Float32Array;
  CSY: Float32Array;
  HH: Float32Array;
  H2: Float32Array;
  N1: Float32Array;
  N2: Float32Array;
  RR: Float32Array;
  VIG: Float32Array;
  out: Uint8Array;
};
type St = {
  t: number;
  op: number;
  iu: number;
  iv: number;
  sx: number;
  sy: number;
  dil: number;
};

function makeGrid(
  W: number,
  H: number,
  A: number,
  ex: number,
  cx: number,
  cy: number,
  cw: number,
  ch: number,
): Grid {
  EX = ex;
  const Aw = A * ex;
  const fwd = (x: number, y: number): [number, number] => {
    const dx = x - cx,
      dy = y - cy,
      r = Math.hypot(dx, dy) / Aw,
      k = r > 1e-6 ? rhoOf(r) / r : D0;
    return [cx + dx * k, cy + dy * k];
  };
  let mnx = 1e9,
    mny = 1e9,
    mxx = -1e9,
    mxy = -1e9;
  const acc = (x: number, y: number) => {
    const q = fwd(x, y);
    mnx = Math.min(mnx, q[0]);
    mxx = Math.max(mxx, q[0]);
    mny = Math.min(mny, q[1]);
    mxy = Math.max(mxy, q[1]);
  };
  for (let x = 0; x <= W; x += 6) {
    acc(x, 0);
    acc(x, H);
  }
  for (let y = 0; y <= H; y += 6) {
    acc(0, y);
    acc(W, y);
  }
  const q0x = mnx - cw,
    q0y = mny - ch,
    cols = Math.ceil((mxx - mnx) / cw) + 3,
    rows = Math.ceil((mxy - mny) / ch) + 3,
    n = cols * rows;
  const g: Grid = {
    cols,
    rows,
    n,
    q0x,
    q0y,
    UX: new Float32Array(n),
    U: new Float32Array(n),
    V: new Float32Array(n),
    CSX: new Float32Array(n),
    CSY: new Float32Array(n),
    HH: new Float32Array(n),
    H2: new Float32Array(n),
    N1: new Float32Array(n),
    N2: new Float32Array(n),
    RR: new Float32Array(n),
    VIG: new Float32Array(n),
    out: new Uint8Array(n * 4),
  };
  const vn = (x: number, y: number, s: number) => {
    const xi = Math.floor(x),
      yi = Math.floor(y),
      fx = x - xi,
      fy = y - yi,
      a = hash(xi * 57 + yi * 131 + s),
      b = hash((xi + 1) * 57 + yi * 131 + s),
      c = hash(xi * 57 + (yi + 1) * 131 + s),
      d = hash((xi + 1) * 57 + (yi + 1) * 131 + s),
      sx = fx * fx * (3 - 2 * fx),
      sy = fy * fy * (3 - 2 * fy);
    return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
  };
  const fbm = (x: number, y: number, s: number) =>
    0.55 * vn(x, y, s) +
    0.28 * vn(x * 2.1, y * 2.1, s + 7) +
    0.17 * vn(x * 4.3, y * 4.3, s + 13);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i,
        qx = q0x + (i + 0.5) * cw,
        qy = q0y + (j + 0.5) * ch,
        dx = qx - cx,
        dy = qy - cy,
        rho = Math.hypot(dx, dy) / Aw;
      const r = invRho(rho),
        f = rho > 1e-6 ? r / rho : 1 / D0,
        X = cx + dx * f,
        Y = cy + dy * f;
      g.UX[k] = (X - cx) / A;
      g.U[k] = (X - cx) / Aw;
      g.V[k] = (Y - cy) / A;
      const sc = 0.5 * (dOf(r) + (r > 1e-6 ? rho / r : D0));
      g.CSX[k] = cw / sc / Aw;
      g.CSY[k] = ch / sc / A;
      g.HH[k] = hash(k * 1.7 + 3);
      g.H2[k] = hash(k * 2.9 + 11);
      g.N1[k] = fbm(g.UX[k] * 1.6 + 5, g.V[k] * 1.6 + 9, 1);
      g.N2[k] = fbm(g.UX[k] * 0.9 + 21, g.V[k] * 0.9 + 3, 5);
      g.RR[k] = Math.hypot(g.UX[k], g.V[k]);
      g.VIG[k] =
        1 -
        0.6 *
          sstep(
            0.55,
            1.15,
            Math.hypot(((X - W / 2) / W) * 1.5, ((Y - H / 2) / H) * 1.2),
          );
    }
  return g;
}

let CR = 0,
  CG = 0,
  CB = 0,
  CI = 0;
function hsv(h0: number, s: number, v: number) {
  const h = (((h0 % 360) + 360) % 360) / 60,
    c = v * s,
    x = c * (1 - Math.abs((h % 2) - 1)),
    m = v - c;
  let r: number, g: number, b: number;
  if (h < 1) {
    r = c;
    g = x;
    b = 0;
  } else if (h < 2) {
    r = x;
    g = c;
    b = 0;
  } else if (h < 3) {
    r = 0;
    g = c;
    b = x;
  } else if (h < 4) {
    r = 0;
    g = x;
    b = c;
  } else if (h < 5) {
    r = x;
    g = 0;
    b = c;
  } else {
    r = c;
    g = 0;
    b = x;
  }
  CR = (r + m) * 255;
  CG = (g + m) * 255;
  CB = (b + m) * 255;
}
const setc = (r: number, g: number, b: number, i: number) => {
  CR = r;
  CG = g;
  CB = b;
  CI = i;
};

const NL = 34;
const lash = {
  bv: new Float32Array(NL),
  dx: new Float32Array(NL),
  dy: new Float32Array(NL),
  ui: new Float32Array(NL),
  len: new Float32Array(NL),
  curl: new Float32Array(NL),
  ang: new Float32Array(NL),
};
for (let i = 0; i < NL; i++) {
  lash.ui[i] = -0.96 + ((i + 0.5) * 1.92) / NL + (hash(i + 5) - 0.5) * 0.02;
  lash.len[i] =
    (0.18 + 0.14 * hash(i)) * (0.55 + 0.45 * Math.sqrt(S_(lash.ui[i])));
  lash.curl[i] = (0.25 + 0.5 * hash(i + 99)) * (lash.ui[i] < 0 ? -1 : 1);
}

function prepare(st: St) {
  // per-frame: lash positions follow the moving lid
  for (let i = 0; i < NL; i++) {
    const u = lash.ui[i],
      S = Math.sqrt(S_(u)),
      oUv = oU(u) + lg(st.iv) * S;
    lash.bv[i] = cL(u) + (oUv - cL(u)) * st.op;
    const sg = u < 0 ? -1 : 1,
      a = -Math.PI / 2 + u * 0.8 + (1 - st.op) * 1.75 * sg;
    lash.ang[i] = a;
    lash.dx[i] = Math.cos(a);
    lash.dy[i] = Math.sin(a);
  }
}
function lashHit(u: number, v: number, cs: number) {
  const i0 = Math.floor(((u + 0.96) / 1.92) * NL);
  for (let d = -1; d <= 1; d++) {
    const i = i0 + d;
    if (i < 0 || i >= NL) continue;
    const wxv = (u - lash.ui[i]) * EX,
      wy = v - lash.bv[i],
      dx = lash.dx[i],
      dy = lash.dy[i],
      len = lash.len[i];
    const t = wxv * dx + wy * dy;
    if (t < 0 || t > len) continue;
    const perp = -wxv * dy + wy * dx,
      ex = (lash.curl[i] * t * t) / len;
    if (Math.abs(perp - ex) < 0.5 * cs + 0.004)
      return dirChar(lash.ang[i] + (lash.curl[i] * t) / len);
  }
  return -1;
}
function veinAt(u: number, v: number) {
  for (let s = -1; s <= 1; s += 2) {
    const wx = (u - s) * EX,
      rr = Math.hypot(wx, v);
    if (
      rr > 0.14 &&
      rr < 0.85 &&
      Math.abs(Math.sin(Math.atan2(v, wx) * 6 + 3 * Math.sin(rr * 11 + s))) <
        0.06
    )
      return true;
  }
  return false;
}
function skinB(ux: number, u: number, v: number) {
  const nx = ux / 2.6,
    ny = (v + 0.05) / 1.8,
    n2 = nx * nx + ny * ny,
    nz = Math.sqrt(Math.max(0, 1 - n2 * 0.8));
  let s = 0.2 + 0.34 * clamp(-0.42 * nx - 0.5 * ny + 0.75 * nz);
  const dEye = Math.hypot(u, (v + 0.1) * 1.2);
  s -= 0.2 * Math.exp(-Math.pow((dEye - 0.62) / 0.42, 2));
  s +=
    0.16 *
    Math.exp(-Math.pow((v - (browY(u) + 0.16)) / 0.1, 2)) *
    sstep(1.05, 0.5, Math.abs(u));
  s -=
    0.26 *
    Math.exp(
      -Math.pow((v - (oU(u) - 0.17 * Math.pow(S_(u), 0.7))) / 0.022, 2),
    ) *
    sstep(1, 0.85, Math.abs(u));
  s += 0.1 * Math.exp(-Math.pow((v - (oL(u) + 0.22)) / 0.08, 2));
  s -=
    0.14 *
    Math.exp(-Math.pow((v - (oL(u) + 0.1)) / 0.025, 2)) *
    sstep(1, 0.8, Math.abs(u));
  return clamp(s, 0, 1);
}

// shade one cell -> writes CR/CG/CB/CI
function shade(g: Grid, i: number, st: St) {
  const ux = g.UX[i],
    u = g.U[i],
    v = g.V[i],
    csy = g.CSY[i],
    h = g.HH[i],
    h2 = g.H2[i],
    S = S_(u),
    au = Math.abs(u);
  const oUv = oU(u) + lg(st.iv) * Math.sqrt(S),
    oLv = oL(u) + 0.3 * st.iv * Math.sqrt(S),
    cLv = cL(u); // lower lid also shifts slightly with the gaze
  const upv = cLv + (oUv - cLv) * st.op,
    lov = cLv + (oLv - cLv) * st.op;
  if (au < 1 && v > upv && v < lov) {
    // ---- the eyeball
    const nx = u / 1.05,
      ny = (v - 0.02) / 0.9,
      nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const lam = clamp(-0.3 * nx - 0.42 * ny + 0.85 * nz);
    let b = 0.14 + 0.86 * Math.pow(lam, 0.9);
    b *=
      (0.4 + 0.6 * sstep(0, 0.2, v - upv)) *
      (0.7 + 0.3 * sstep(0, 0.09, lov - v)) *
      (0.5 + 0.5 * sstep(1.0, 0.7, au));
    b +=
      0.1 *
      Math.pow(
        Math.max(0, Math.sin((ux * 0.8 - v * 0.7) * 3 - st.t * 0.7)),
        8,
      ) *
      lam; // wet shimmer
    const dx = (ux - st.iu) / st.sx,
      dy = (v - st.iv) / st.sy,
      rr = Math.hypot(dx, dy) / 0.5;
    if (rr < 1) {
      const rp = 0.34 + 0.1 * st.dil;
      const cl = Math.hypot(dx + 0.3, dy + 0.34);
      if (cl < 0.075) {
        setc(255, 255, 255, IAT);
        return;
      } // catchlight
      if (cl < 0.13) {
        setc(190, 240, 255, IO);
        return;
      }
      if (Math.hypot(dx - 0.28, dy - 0.32) < 0.06) {
        setc(120, 170, 200, IST);
        return;
      }
      if (rr < rp) {
        setc(10 + 8 * h2, 18 + 10 * h2, 40 + 20 * h2, h > 0.82 ? IDOT : 0);
        return;
      } // pupil
      const ang = Math.atan2(dy, dx),
        rn = (rr - rp) / (1 - rp);
      const f1 =
          0.5 + 0.5 * Math.sin(ang * 38 + Math.sin(ang * 5 + rn * 7) * 2.2),
        f2 = 0.5 + 0.5 * Math.sin(ang * 17 - rn * 9 + 1.7);
      let bI =
        0.42 +
        0.5 * f1 * (0.6 + 0.4 * f2) +
        0.28 * sstep(0.3, 0, Math.abs(rn - 0.1));
      bI *=
        (1 - 0.8 * sstep(0.78, 1, rn)) *
        (0.65 + 0.35 * lam) *
        (0.45 + 0.55 * sstep(0, 0.2, v - upv));
      hsv(
        lerp(38, 205, sstep(0.05, 0.95, rn)) + 14 * f2,
        0.92 - 0.25 * sstep(0.5, 1, rn),
        clamp(0.35 + bI),
      );
      CI = bI > 0.52 ? dirChar(ang) : rn > 0.88 ? IHS : dens(bI * 0.95); // radial fibres use direction characters
      if (rn > 0.9) {
        CR *= 0.5;
        CG *= 0.55;
      }
      return;
    }
    if (u < -0.8) {
      const c = sstep(-0.8, -0.95, u);
      setc(
        lerp(230, 225, c),
        lerp(235, 100, c) * (0.5 + 0.5 * b),
        lerp(245, 115, c) * (0.5 + 0.5 * b),
        dens(0.45 + 0.5 * b + (h - 0.5) * 0.15),
      );
      return;
    } // tear duct
    const l = clamp(b),
      red = au > 0.55 ? sstep(0.55, 1, au) * 0.35 : 0;
    setc(
      lerp(30, 238, l) + 60 * red * l,
      lerp(36, 240, l) - 60 * red * l,
      lerp(52, 248, l) - 70 * red * l,
      dens(0.1 + 0.82 * l + (h - 0.5) * 0.14),
    );
    if (l > 0.25 && veinAt(u, v)) setc(205, 60, 70, h > 0.5 ? IT : ISEMI); // veins
    return;
  }
  const rt = Math.max(0.03, 0.9 * csy); // ---- lid rims
  if (au < 1.03) {
    if (v <= upv && upv - v < rt * 1.2) {
      setc(255, 225, 205, dens(0.78 + 0.2 * h));
      return;
    }
    if (v >= lov && v - lov < rt) {
      setc(225, 120, 130, h > 0.5 ? ID : IT);
      return;
    }
  }
  if (au < 1 && v < upv + 0.05 && v > upv - 0.55) {
    // ---- lashes
    const lc = lashHit(u, v, csy);
    if (lc >= 0) {
      setc(238, 214, 195, lc);
      return;
    }
  }
  const bt =
      0.105 *
      (1 - 0.55 * Math.min(1, au)) *
      (0.55 + 0.45 * Math.sqrt(S_(au * 0.9))),
    bd = v - browY(u);
  if (au < 1.12 && Math.abs(bd) < bt) {
    // ---- eyebrow strokes
    const c = 1 - Math.abs(bd) / bt,
      sl = ((browY(u + 0.02) - browY(u - 0.02)) / 0.04) * 1.5;
    let ci =
      h < 0.5
        ? sl < -0.25
          ? IS_
          : sl > 0.25
            ? IBS
            : ID
        : h < 0.78
          ? ID
          : h < 0.9
            ? IT
            : IE;
    if (c > 0.55 && h2 > 0.6) ci = IHS;
    setc(120 + 80 * c * h2, 98 + 62 * c * h2, 84 + 50 * c * h2, ci);
    return;
  }
  // ---- skin of the face fading into a flowing ASCII field
  const rr = g.RR[i],
    n1 = g.N1[i],
    n2 = g.N2[i],
    mf = Math.hypot(ux * 0.6, (v + 0.05) * 0.8),
    fm = 1 - sstep(0.85, 1.55, mf);
  const flow = 0.5 + 0.5 * Math.sin(6.2832 * n1 * 1.5 + st.t * 0.3 + rr * 1.2),
    ripple = 0.5 + 0.5 * Math.sin(rr * 7 - st.t * 0.9);
  let bb = 0.07 + 0.2 * flow * (0.6 + 0.4 * ripple) + 0.1 * Math.exp(-rr * 0.9);
  const tw = (h * 91.7 + st.t * 0.07 * (1 + h2)) % 1,
    spark = tw < 0.012;
  if (spark) bb += 0.5;
  const sk = clamp(skinB(ux, u, v) + (h - 0.5) * 0.1, 0, 1),
    fb = lerp(bb, sk, fm);
  hsv(
    lerp(205 + 50 * n2, 22 + 12 * sk, fm),
    lerp(0.75, 0.42 - 0.15 * sk, fm),
    clamp(lerp(0.2 + 0.7 * bb, 0.1 + 0.5 * sk, fm)),
  );
  CI =
    spark && fm < 0.5
      ? h2 > 0.5
        ? I1
        : IPL
      : dens(fb * (0.55 + 0.4 * (1 - fm)));
}

/* ===================== WebGL renderer + React component ===================== */
const FAM = "'Space Mono', 'DejaVu Sans Mono', Menlo, Consolas, 'Liberation Mono', monospace";
const ACOLS = 16,
  AROWS = 8,
  GW = 16,
  GH = 32; // glyph atlas: 16x8 slots of 16x32 px (256x256)

const VERT = "attribute vec2 aPos;void main(){gl_Position=vec4(aPos,0.0,1.0);}";
const FRAG = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes; uniform vec2 uEye; uniform vec2 uQ0; uniform vec2 uCell; uniform vec2 uGrid;
uniform float uAw; uniform vec3 uW;
uniform sampler2D uCells; uniform sampler2D uAtlas;
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 d = p - uEye;
  float r = length(d) / uAw;
  float x = min(r / uW.z, 1.0);
  float rho = uW.x * r + (uW.y - uW.x) * (r <= uW.z ? uW.z * (x*x*x - 0.5*x*x*x*x) : r - 0.5 * uW.z);
  float k = r > 0.00001 ? rho / r : uW.x;
  vec2 g = (uEye + d * k - uQ0) / uCell;
  vec2 id = floor(g);
  vec2 f = g - id;
  if (id.x < 0.0 || id.y < 0.0 || id.x >= uGrid.x || id.y >= uGrid.y) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec2 t = (id + 0.5) / uGrid;
  vec4 c = texture2D(uCells, t);
  float idx = floor(c.a * 255.0 + 0.5);
  float row = floor(idx / 16.0);
  float col = idx - row * 16.0;
  vec2 uv = (vec2(col, row) + clamp(f, 0.03, 0.97)) / vec2(16.0, 8.0);
  float cov = texture2D(uAtlas, uv).r;
  vec2 ox = vec2(1.0 / uGrid.x, 0.0); vec2 oy = vec2(0.0, 1.0 / uGrid.y);
  vec3 halo = texture2D(uCells, t + ox).rgb + texture2D(uCells, t - ox).rgb + texture2D(uCells, t + oy).rgb + texture2D(uCells, t - oy).rgb;
  gl_FragColor = vec4(c.rgb * (cov * 1.1 + 0.035) + halo * 0.035, 1.0);
}`;

const c8 = (x: number) => (x < 0 ? 0 : x > 255 ? 255 : x | 0);
const dim = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export default function TextEye({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cv: HTMLCanvasElement = el;
    const maybeGl = (cv.getContext("webgl", {
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    }) || cv.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!maybeGl) {
      console.warn("TextEye: WebGL is not available");
      return;
    }
    const gl: WebGLRenderingContext = maybeGl;

    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        console.error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(prog));
      return;
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    ); // one big triangle
    const aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(prog, n);

    // glyph atlas (white glyphs on black), uploaded once
    const ac = document.createElement("canvas");
    ac.width = ACOLS * GW;
    ac.height = AROWS * GH;
    const ax = ac.getContext("2d")!;
    ax.fillStyle = "#000";
    ax.fillRect(0, 0, ac.width, ac.height);
    ax.fillStyle = "#fff";
    ax.font = `bold 25px ${FAM}`;
    ax.textAlign = "center";
    ax.textBaseline = "middle";
    for (let i = 0; i < ATLAS.length; i++)
      ax.fillText(
        ATLAS[i],
        (i % ACOLS) * GW + GW / 2,
        Math.floor(i / ACOLS) * GH + GH / 2 + 1,
      );
    const atlasTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ac);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(U("uAtlas"), 0);

    const cellTex = gl.createTexture();
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    let grid: Grid | null = null;
    let W = 0,
      H = 0,
      A = 1,
      cx = 0,
      cy = 0,
      dpr = 1;
    let raf = 0,
      resizeTimer: ReturnType<typeof setTimeout> | undefined;

    function size() {
      const w = cv.clientWidth,
        h = cv.clientHeight;
      if (!w || !h) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = w;
      H = h;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      gl.viewport(0, 0, cv.width, cv.height);
      A = Math.min(W * 0.3, H * 0.5);
      const ex = Math.min(1.5, (W * 0.47) / A);
      cx = W / 2;
      cy = H * 0.6;
      const cw = dim(Math.max(A / 58, Math.sqrt((W * H) / 30000)), 5, 16),
        ch = cw * 2; // cap the cell count (~15k) on huge screens
      grid = makeGrid(W, H, A, ex, cx, cy, cw, ch);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, cellTex);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        grid.cols,
        grid.rows,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        grid.out,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(U("uCells"), 1);
      gl.uniform2f(U("uRes"), cv.width, cv.height);
      gl.uniform2f(U("uEye"), cx * dpr, cy * dpr);
      gl.uniform2f(U("uQ0"), grid.q0x * dpr, grid.q0y * dpr);
      gl.uniform2f(U("uCell"), cw * dpr, ch * dpr);
      gl.uniform2f(U("uGrid"), grid.cols, grid.rows);
      gl.uniform1f(U("uAw"), A * ex * dpr);
      gl.uniform3f(U("uW"), D0, D1, RK);
    }

    // ---- gaze / blink state (slow and lazy on purpose)
    const st: St = { t: 0, op: 1, iu: 0, iv: 0, sx: 1, sy: 1, dil: 0.4 };
    let tu = 0,
      tv = 0,
      mx = 0,
      my = 0,
      lastMove = -1e9,
      nextWander = 0,
      bs0 = -1e9,
      nextBlink = 2200,
      last = 0,
      pulse = 0;
    const smooth = (x: number) => x * x * (3 - 2 * x);

    function frame(now: number) {
      raf = requestAnimationFrame(frame);
      if (!grid || now - last < 33) return; // ~30 fps keeps the CPU work light
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      if (now > nextBlink) {
        bs0 = now;
        nextBlink =
          now + (Math.random() < 0.18 ? 1300 : 3500 + Math.random() * 4500);
        pulse = 1;
      }
      const k = now - bs0; // slow blink: 300ms close, 70ms shut, 620ms open
      let op = 1;
      if (k >= 0 && k < 990)
        op =
          k < 300 ? 1 - smooth(k / 300) : k < 370 ? 0 : smooth((k - 370) / 620);
      if (now - lastMove > 3500) {
        if (now > nextWander) {
          tu = (Math.random() - 0.5) * 1.3;
          tv = dim((Math.random() - 0.6) * 0.9, -0.5, 0.2);
          nextWander = now + 1800 + Math.random() * 2600;
        }
      }
      const f = 1 - Math.exp(-dt * 1.7); // slow easing toward the target
      st.iu += (tu - st.iu) * f;
      st.iv += (tv - st.iv) * f;
      pulse = Math.max(0, pulse - dt * 0.7);
      st.sx = 1 - 0.25 * (st.iu / 0.75) ** 2;
      st.sy = 1 - 0.1 * (st.iv / 0.5) ** 2;
      const far = Math.min(1, Math.hypot(mx - cx, my - cy) / (A * 2));
      st.dil = dim(
        0.35 + 0.3 * far + 0.25 * Math.sin(now / 2300) + 0.3 * pulse,
        0,
        1,
      );
      st.op = op;
      st.t = now / 1000;

      prepare(st);
      const o = grid.out,
        vg = grid.VIG;
      for (let i = 0; i < grid.n; i++) {
        shade(grid, i, st);
        const v = vg[i],
          j = i * 4;
        o[j] = c8(CR * v);
        o[j + 1] = c8(CG * v);
        o[j + 2] = c8(CB * v);
        o[j + 3] = CI;
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, cellTex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        grid.cols,
        grid.rows,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        o,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      mx = e.clientX - r.left;
      my = e.clientY - r.top;
      tu = dim(((mx - cx) / A) * 0.45, -0.75, 0.75);
      const dy = (my - cy) / A;
      tv = dy < 0 ? dim(dy * 0.5, -0.5, 0) : dim(dy * 0.3, 0, 0.2); // looks up further than down
      lastMove = performance.now();
    };
    const onDown = () => {
      bs0 = performance.now();
    };
    const ro = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(size, 150);
    });
    const onLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(raf);
    };

    size();
    ro.observe(cv);
    window.addEventListener("pointermove", onMove);
    cv.addEventListener("pointerdown", onDown);
    cv.addEventListener("webglcontextlost", onLost);
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(resizeTimer);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      cv.removeEventListener("pointerdown", onDown);
      cv.removeEventListener("webglcontextlost", onLost);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      className={className}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        background: "#04050a",
        ...style,
      }}
      aria-label="A giant eye made of ASCII characters"
    />
  );
}
