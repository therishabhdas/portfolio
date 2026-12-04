"use client";

import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";

/**
 * A giant eye made entirely of text.
 * All text is drawn once into offscreen layers (build); each frame only composites
 * those layers, so it stays smooth. Fills its parent: give the parent a size, e.g.
 *   <div style={{ position: 'fixed', inset: 0 }}><TextEye /></div>
 */

type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];
type SzFn = (t: number, k: number, x: number, y: number) => number;
type ColFn = (t: number, k: number, x: number, y: number) => string;
type Layer = {
  c: HTMLCanvasElement;
  x: Ctx;
  w: number;
  h: number;
  ox: number;
  oy: number;
  ok?: boolean;
};
type Built = {
  bg: Layer;
  scl: Layer;
  upT: Layer;
  loT: Layer;
  rimU: Layer;
  rimL: Layer;
  lashO: Layer;
  lashC: Layer;
  bands: Layer[];
  limb: Layer;
  glow: Layer;
  pup: Layer;
  vig: CanvasGradient;
  IS: number;
  PS: number;
  R: number;
};

const FAM = "ui-monospace,Menlo,Consolas,monospace";
const BG = "#04050a";
const TAU = Math.PI * 2;
const M = 24;
const TXT =
  "everything is language the darkness carries meaning we become what we believe wonder is a form of intelligence every ending begins somewhere the observer and the observed are one silence dreams every thought leaves a trace in the light shadows only prove the presence of light the hidden becomes clear beneath every surface lies another sky ";
const IW = [
  "darkness carries meaning ",
  "wonder is a form of ",
  "we become what we believe ",
  "every ending begins somewhere ",
  "observer and observed are one ",
];

const H1 = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const rot = (i: number) => TXT.slice((i * 37) % TXT.length) + TXT;

// ---------- eye geometry (units of A, v is down) ----------
const S_ = (u: number) => Math.max(0, 1 - u * u);
const oU = (u: number) => -0.5 * Math.pow(S_(u), 0.75); // open upper lid
const oL = (u: number) => 0.36 * Math.pow(S_(u), 0.85); // open lower lid
const cL = (u: number) => 0.2 * Math.pow(S_(u), 0.85); // closed lid line
const browY = (u: number) => -0.74 - 0.15 * (1 - u * u) + 0.06 * u;

export default function TextEye({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    let W = 0,
      H = 0,
      dpr = 1,
      A = 1,
      cx = 0,
      cy = 0,
      K = 1,
      R = 1;
    let OX = 0,
      OY = 0;
    let S: Built | null = null;
    let raf = 0;
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;

    const fc: Record<number, string> = {};
    const fnt = (s: number) => fc[s] || (fc[s] = s + "px " + FAM);
    const P = (u: number, v: number): Pt => [cx + u * A - OX, cy + v * A - OY];
    const inOpen = (x: number, y: number, m: number) => {
      const u = (x - cx) / A,
        v = (y - cy) / A;
      return Math.abs(u) < 1.03 + m && v > oU(u) - m && v < oL(u) + m;
    };
    const blocked = (x: number, y: number) => {
      const u = (x - cx) / A,
        v = (y - cy) / A,
        au = Math.abs(u);
      if (inOpen(x, y, 0.05)) return true;
      if (
        au < 1.12 &&
        Math.abs(v - browY(u)) < 0.1 * (1 - 0.45 * Math.min(1, au)) + 0.012
      )
        return true;
      return au < 1.0 && v < oU(u) + 0.03 && v > oU(u) - 0.22;
    };
    const metric = (x: number, y: number) =>
      Math.hypot((x - cx) / A, (y - cy) / A / 0.56);

    // ---------- layers ----------
    function lay(w: number, h: number, ox: number, oy: number): Layer {
      OX = ox;
      OY = oy;
      const c = document.createElement("canvas");
      c.width = Math.ceil(w * dpr);
      c.height = Math.ceil(h * dpr);
      const x = c.getContext("2d") as Ctx;
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.textAlign = "center";
      x.textBaseline = "middle";
      return { c, x, w, h, ox, oy };
    }
    // text along a polyline, every character rotated to the path
    function pathText(
      c: Ctx,
      pts: Pt[],
      str: string,
      sz: SzFn | number,
      col: ColFn,
      off = 0,
      skip?: (x: number, y: number) => boolean,
    ) {
      const n = pts.length;
      if (n < 2) return;
      const cw = c.canvas.width / dpr,
        ch = c.canvas.height / dpr;
      const L = new Float32Array(n - 1);
      let tot = 0;
      for (let i = 0; i < n - 1; i++) {
        L[i] = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
        tot += L[i];
      }
      let d = off,
        si = 0,
        acc = 0,
        k = 0;
      while (d < tot) {
        while (si < n - 2 && acc + L[si] < d) {
          acc += L[si];
          si++;
        }
        const a = pts[si],
          b = pts[si + 1],
          f = L[si] ? (d - acc) / L[si] : 0;
        const x = a[0] + (b[0] - a[0]) * f,
          y = a[1] + (b[1] - a[1]) * f,
          t = d / tot;
        const s = Math.max(
          4,
          (typeof sz === "number" ? sz : sz(t, k, x, y)) * K,
        );
        if (
          x > -20 &&
          x < cw + 20 &&
          y > -20 &&
          y < ch + 20 &&
          !(skip && skip(x, y))
        ) {
          const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
          const co = Math.cos(ang) * dpr,
            sn = Math.sin(ang) * dpr;
          c.setTransform(co, sn, -sn, co, x * dpr, y * dpr);
          c.font = fnt(Math.round(s));
          c.fillStyle = col(t, k, x, y);
          c.fillText(str[k % str.length], 0, 0);
        }
        d += s * 0.6;
        k++;
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function ringFlat(
      c: Ctx,
      x0: number,
      y0: number,
      r: number,
      str: string,
      sz: number,
      col: (k: number) => string,
      ph: number,
    ) {
      const N = Math.max(6, Math.floor((TAU * r) / (sz * K * 0.6)));
      for (let k = 0; k < N; k++) {
        const a = ph + (k * TAU) / N,
          tg = a + Math.PI / 2;
        const co = Math.cos(tg) * dpr,
          sn = Math.sin(tg) * dpr;
        c.setTransform(
          co,
          sn,
          -sn,
          co,
          (x0 + r * Math.cos(a)) * dpr,
          (y0 + r * Math.sin(a)) * dpr,
        );
        c.font = fnt(Math.round(sz * K));
        c.fillStyle = col(k);
        c.fillText(str[k % str.length], 0, 0);
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function outline(m: number, ph: number): Pt {
      const c = Math.cos(ph),
        sn = Math.sin(ph),
        s = S_(c);
      const ay = sn < 0 ? -0.5 * Math.pow(s, 0.75) : 0.36 * Math.pow(s, 0.85);
      let w = Math.min(1, (m - 1) / 1.4);
      w = w * w * (3 - 2 * w);
      return P(m * c, m * (ay * (1 - w) + sn * 0.56 * w));
    }

    function build(): Built {
      K = Math.max(0.45, Math.min(1.4, A / 400));
      R = 1.35 * A;

      // 1) background: text contours hugging the eye, sentence rows beyond, eyebrow
      const bg = lay(W + 2 * M, H + 2 * M, -M, -M);
      let ri = 0;
      for (let m = 1.07; m < 2.1; m += (10 * K) / (0.5 * A), ri++) {
        const N = 200 + Math.ceil(m * 120),
          pts: Pt[] = [],
          fade = Math.min(1, (m - 1) / 1.1),
          r = ri;
        for (let j = 0; j <= N; j++) pts.push(outline(m, (j / N) * TAU));
        pathText(
          bg.x,
          pts,
          rot(r),
          (_t, _k, x) => 5.5 + 6 * Math.min(1, Math.abs(x + OX - cx) / A / 1.5),
          (_t, k) => `hsl(214,32%,${34 - 14 * fade + H1(k + r * 9) * 14}%)`,
          H1(r) * 20,
          (x, y) => blocked(x + OX, y + OY),
        );
      }
      for (
        let y0 = -M, r = 0;
        y0 < H + M;
        y0 += 10 * K * (0.9 + H1(r) * 0.25), r++
      ) {
        const base = 6 + H1(r + 1) * 3,
          pts: Pt[] = [],
          dy = y0 - cy,
          rr = r;
        for (let x = -M; x <= W + M; x += 10) {
          const u = (x - cx) / A;
          pts.push([
            x - OX,
            y0 -
              OY +
              Math.sign(dy) *
                26 *
                K *
                Math.exp(-u * u * 0.35) *
                Math.exp(-Math.abs(dy) / (0.7 * A)),
          ]);
        }
        pathText(
          bg.x,
          pts,
          rot(rr + 3),
          (_t, _k, x) =>
            base + 3.5 * Math.min(1, Math.abs(x + OX - cx) / (W / 2)),
          (_t, k, x, y) => {
            if (H1(k * 3 + rr) > 0.94) return "hsl(205,50%,78%)";
            const d2 = ((x + OX - cx) / A) ** 2 + ((y + OY - cy) / A) ** 2;
            return `hsl(214,35%,${14 + 24 * Math.exp(-d2) + H1(k + rr * 9) * 12}%)`;
          },
          H1(rr) * 30,
          (x, y) => blocked(x + OX, y + OY) || metric(x + OX, y + OY) < 2.0,
        );
      }
      for (let q = -2; q <= 2; q++) {
        const pts: Pt[] = [];
        for (let u = -1.1; u <= 1.1001; u += 0.03)
          pts.push(P(u, browY(u) + q * 0.032 * (1 - 0.4 * Math.abs(u))));
        pathText(
          bg.x,
          pts,
          rot(q + 9),
          (t) => 10 + 5 * (1 - Math.abs(2 * t - 1)),
          (_t, k) => `hsl(214,25%,${44 + H1(k + q * 31) * 28}%)`,
          q * 4,
        );
      }

      // 2) sclera: a big sphere of dense horizontal text lines, gently bowed by 3D
      const scl = lay(2 * R, 2 * R, cx - R, cy - R);
      const cr = Math.cos(0.07),
        sr = Math.sin(0.07);
      for (let i = 0, lat = -0.7; lat < 0.7; lat += (8.5 * K) / R, i++) {
        const pts: Pt[] = [];
        for (let j = 0; j <= 100; j++) {
          const lon = -1.45 + (j * 2.9) / 100,
            x = Math.cos(lat) * Math.sin(lon),
            y = Math.sin(lat);
          pts.push([R + R * (x * cr - y * sr), R + R * (x * sr + y * cr)]);
        }
        const bs = 7 + H1(i + 3) * 3.5;
        const zf = (x: number, y: number) =>
          Math.sqrt(Math.max(0, 1 - ((x - R) / R) ** 2 - ((y - R) / R) ** 2));
        pathText(
          scl.x,
          pts,
          rot(i + 40),
          (_t, _k, x, y) => bs * (0.5 + 0.5 * Math.sqrt(zf(x, y))),
          (_t, k, x, y) => {
            const u = (x - R) / A,
              v = (y - R) / A,
              z = zf(x, y);
            const f = Math.min(1, Math.min(v - oU(u), oL(u) - v) / 0.12);
            const l = Math.min(
              97,
              (46 + 48 * Math.pow(z, 0.8) + H1(k + i * 13) * 10) *
                (0.55 + 0.45 * f),
            );
            if (Math.abs(u) > 0.45 && H1(((k / 7) | 0) * 3 + i * 11) > 0.93)
              return "hsl(2,65%,52%)"; // veins
            return u < -0.82
              ? `hsl(350,40%,${l * 0.8}%)`
              : `hsl(212,14%,${l}%)`;
          },
          H1(i) * 25,
        );
      }

      // 3) iris: 5 bands x 2 concentric word rings, dark limbal ring, glow, pupil
      const IS = 1.04 * A,
        rp = 0.19 * A,
        r0 = rp + 0.02 * A,
        r1 = 0.44 * A;
      const bands: Layer[] = [];
      for (let b = 0; b < 5; b++) {
        const l = lay(IS, IS, 0, 0);
        for (let q = 0; q < 2; q++) {
          const rad = r0 + ((r1 - r0) * (b * 2 + q + 0.5)) / 10;
          ringFlat(
            l.x,
            IS / 2,
            IS / 2,
            rad,
            IW[b],
            8 + b * 0.8,
            (k) =>
              H1(k + b * 50) > 0.92
                ? "hsl(180,90%,86%)"
                : `hsl(${175 + (50 * b) / 4 + (k % 7) * 3},82%,${(68 - 11 * b) * (0.7 + 0.3 * Math.sin(k * 0.4 + b))}%)`,
            q * 1.7 + b,
          );
        }
        bands.push(l);
      }
      const limb = lay(IS, IS, 0, 0);
      [0.455, 0.47, 0.485].forEach((rr, i) =>
        ringFlat(
          limb.x,
          IS / 2,
          IS / 2,
          rr * A,
          "# ",
          9,
          () => `hsl(${222 + i * 2},55%,${22 - i * 3}%)`,
          0,
        ),
      );
      const glow = lay(IS, IS, 0, 0);
      glow.ok = "filter" in glow.x; // canvas blur is missing in some browsers (Safari)
      if (glow.ok) {
        const gx = glow.x as Ctx & { filter: string };
        gx.filter = "blur(7px)";
        bands.forEach((b) => gx.drawImage(b.c, 0, 0, IS, IS));
        gx.filter = "none";
      }
      const PS = 0.44 * A,
        pup = lay(PS, PS, 0, 0);
      for (let rr = 0.012 * A; rr < rp; rr += 7 * K)
        ringFlat(
          pup.x,
          PS / 2,
          PS / 2,
          rr,
          "0@O",
          6,
          (k) => `hsl(235,35%,${7 + H1(k) * 9}%)`,
          rr,
        );

      // 4) eyelid skin (upper slides down on blink), lower lid skin
      const upT = lay(2.2 * A, 1.7 * A, cx - 1.1 * A, cy - 0.8 * A);
      const n1 = Math.ceil((0.95 * A) / (8.5 * K));
      for (let j = 0; j <= n1; j++) {
        const f = (1.6 * j) / n1,
          pts: Pt[] = [];
        for (let u = -0.96; u <= 0.9601; u += 0.03)
          pts.push(P(u, oU(u) + (cL(u) - oU(u)) * f));
        pathText(
          upT.x,
          pts,
          rot(j + 5),
          (_t, _k, x) => 9 + 2 * (1 - Math.abs((x + OX - cx) / A)),
          (_t, k, x) =>
            `hsl(214,30%,${(26 + 14 * (j % 3) + H1(k + j * 7) * 12) * (0.5 + 0.5 * Math.sqrt(S_((x + OX - cx) / A)))}%)`,
          j * 3,
        );
      }
      const loT = lay(2.2 * A, 0.7 * A, cx - 1.1 * A, cy - 0.1 * A);
      const n2 = Math.ceil((0.5 * A) / (8.5 * K));
      for (let j = 0; j <= n2; j++) {
        const f = (2.2 * j) / n2,
          pts: Pt[] = [];
        for (let u = -0.96; u <= 0.9601; u += 0.03)
          pts.push(P(u, oL(u) + (cL(u) - oL(u)) * f));
        pathText(
          loT.x,
          pts,
          rot(j + 11),
          9,
          (_t, k, x) =>
            `hsl(214,30%,${(28 + 12 * (j % 3) + H1(k + j * 5) * 12) * (0.5 + 0.5 * Math.sqrt(S_((x + OX - cx) / A)))}%)`,
          j * 2,
        );
      }

      // 5) rims (bright text outlines of the lids) and lashes (protruding text)
      const rim = (
        l: Layer,
        fn: (u: number) => number,
        offs: number[],
        lum: number,
      ) =>
        offs.forEach((o, q) => {
          const pts: Pt[] = [];
          for (let u = -1; u <= 1.0001; u += 0.025) pts.push(P(u, fn(u) + o));
          pathText(
            l.x,
            pts,
            rot(77 + q),
            (t) => 9 + 2 * (1 - Math.abs(2 * t - 1)),
            (_t, k) => `hsl(208,22%,${lum - q * 12 + H1(k + q) * 14}%)`,
            q * 3,
          );
        });
      const rimU = lay(2.3 * A, 0.85 * A, cx - 1.15 * A, cy - 0.6 * A);
      rim(rimU, oU, [0, -0.014], 66);
      const rimL = lay(2.3 * A, 0.3 * A, cx - 1.15 * A, cy + 0.2 * A);
      rim(rimL, oL, [0], 56);
      const lashes = (l: Layer, ref: (u: number) => number, down: number) => {
        for (let i = 0; i < 56; i++) {
          const u = -0.88 + i * 0.034 + (H1(i + 5) - 0.5) * 0.02,
            a = H1(i),
            b = H1(i + 99);
          const sg = u < 0 ? -1 : 1,
            base = P(u, ref(u));
          const ang = -Math.PI / 2 + u * 0.8 + down * 1.7 * sg;
          const Ln = A * (0.1 + 0.09 * a) * (0.55 + 0.45 * Math.sqrt(S_(u))),
            curl = (0.3 + b * 0.5) * sg;
          const c1: Pt = [
            base[0] + Ln * 0.5 * Math.cos(ang),
            base[1] + Ln * 0.5 * Math.sin(ang),
          ];
          const en: Pt = [
            base[0] + Ln * Math.cos(ang + curl),
            base[1] + Ln * Math.sin(ang + curl),
          ];
          const pts: Pt[] = [];
          for (let t = 0; t <= 1.001; t += 0.125) {
            const w = 1 - t;
            pts.push([
              w * w * base[0] + 2 * w * t * c1[0] + t * t * en[0],
              w * w * base[1] + 2 * w * t * c1[1] + t * t * en[1],
            ]);
          }
          pathText(
            l.x,
            pts,
            "lash lash lash ",
            (t) => 14 - 8 * t,
            (t) => `hsl(208,25%,${74 - t * 30}%)`,
            0,
          );
        }
      };
      const lashO = lay(2.3 * A, 1.0 * A, cx - 1.15 * A, cy - 0.9 * A);
      lashes(lashO, oU, 0);
      const lashC = lay(2.3 * A, 0.7 * A, cx - 1.15 * A, cy);
      lashes(lashC, cL, 1);
      OX = OY = 0;

      const vig = ctx!.createRadialGradient(
        cx,
        cy,
        A * 0.9,
        cx,
        cy,
        Math.hypot(W, H) * 0.6,
      );
      vig.addColorStop(0, "rgba(0,0,8,0)");
      vig.addColorStop(1, "rgba(0,0,8,0.8)");
      return {
        bg,
        scl,
        upT,
        loT,
        rimU,
        rimL,
        lashO,
        lashC,
        bands,
        limb,
        glow,
        pup,
        vig,
        IS,
        PS,
        R,
      };
    }

    // ---------- per-frame compositing ----------
    function regionPath(fa: (u: number) => number, fb: (u: number) => number) {
      ctx!.beginPath();
      for (let u = -1; u <= 1.0001; u += 0.025) {
        if (u < -0.99) ctx!.moveTo(cx + u * A, cy + fa(u) * A);
        else ctx!.lineTo(cx + u * A, cy + fa(u) * A);
      }
      for (let u = 1; u >= -1.0001; u -= 0.025)
        ctx!.lineTo(cx + u * A, cy + fb(u) * A);
      ctx!.closePath();
    }
    // draw a layer in thin vertical strips so it follows the moving lid
    function slices(l: Layer, dyFn: (u: number) => number, alpha: number) {
      if (alpha < 0.02) return;
      ctx!.globalAlpha = alpha;
      for (let x = 0; x < l.w; x += 12) {
        const w = Math.min(12, l.w - x),
          u = (l.ox + x + w / 2 - cx) / A;
        ctx!.drawImage(
          l.c,
          x * dpr,
          0,
          w * dpr,
          l.h * dpr,
          l.ox + x,
          l.oy + (Math.abs(u) < 1 ? dyFn(u) * A : 0),
          w,
          l.h,
        );
      }
      ctx!.globalAlpha = 1;
    }

    let px = 0,
      py = 0,
      tx = 0,
      ty = 0,
      mx = 0,
      my = 0,
      ps = 1;
    let lastMove = -1e9,
      nextWander = 0,
      bs0 = -1e9,
      nextBlink = 1500;

    function frame(t: number) {
      raf = requestAnimationFrame(frame);
      if (!S) return;
      const {
        bg,
        scl,
        upT,
        loT,
        rimU,
        rimL,
        lashO,
        lashC,
        bands,
        limb,
        glow,
        pup,
        vig,
        IS,
        PS,
        R,
      } = S;
      if (t > nextBlink) {
        bs0 = t;
        nextBlink =
          t + (Math.random() < 0.2 ? 450 : 2500 + Math.random() * 4500);
      }
      const kk = (t - bs0) / 300;
      let op = 1;
      if (kk >= 0 && kk < 1)
        op = kk < 0.35 ? 1 - kk / 0.35 : (kk - 0.35) / 0.65;
      op = op * op * (3 - 2 * op);
      if (t - lastMove > 3000) {
        if (t > nextWander) {
          tx = (Math.random() - 0.5) * 0.7;
          ty = (Math.random() - 0.5) * 0.24;
          nextWander = t + 1200 + Math.random() * 2000;
        }
        mx = cx + tx * A * 2;
        my = cy;
      }
      px += (tx - px) * 0.15;
      py += (ty - py) * 0.15;
      ps +=
        (0.82 +
          0.3 * Math.min(1, Math.hypot(mx - cx, my - cy) / (1.6 * A)) -
          ps) *
        0.08; // pupil dilates with distance

      const yaw = px * 1.35,
        pit = py * 2.1;
      const pcx = cx + A * Math.sin(yaw) * Math.cos(pit),
        pcy = cy + A * Math.sin(pit);
      const sx = Math.max(0.8, Math.cos(yaw)),
        sy = Math.max(0.85, Math.cos(pit));
      const up = (u: number) => cL(u) + (oU(u) - cL(u)) * op;
      const lo = (u: number) => cL(u) + (oL(u) - cL(u)) * op;

      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx!.fillStyle = BG;
      ctx!.fillRect(0, 0, W, H);
      ctx!.drawImage(bg.c, -M - px * 22, -M - py * 22, bg.w, bg.h); // parallax background

      if (op > 0.03) {
        ctx!.save();
        regionPath(up, lo);
        ctx!.clip();
        ctx!.drawImage(
          scl.c,
          cx - R + A * Math.sin(yaw) * 0.55,
          cy - R + A * Math.sin(pit) * 0.55,
          2 * R,
          2 * R,
        );
        ctx!.fillStyle = "#02030a";
        ctx!.beginPath();
        ctx!.ellipse(pcx, pcy, 0.5 * A * sx, 0.5 * A * sy, 0, 0, TAU);
        ctx!.fill();
        for (let b = 0; b < 5; b++) {
          // iris bands swirl in alternating directions
          ctx!.save();
          ctx!.translate(pcx, pcy);
          ctx!.scale(sx, sy);
          ctx!.rotate(t * 0.00025 * (b % 2 ? -1 : 1) * (1 + 0.2 * b));
          ctx!.drawImage(bands[b].c, -IS / 2, -IS / 2, IS, IS);
          ctx!.restore();
        }
        ctx!.save();
        ctx!.translate(pcx, pcy);
        ctx!.scale(sx, sy);
        ctx!.drawImage(limb.c, -IS / 2, -IS / 2, IS, IS);
        if (glow.ok) {
          ctx!.globalCompositeOperation = "lighter";
          ctx!.globalAlpha = 0.55;
          ctx!.drawImage(glow.c, -IS / 2, -IS / 2, IS, IS);
          ctx!.globalAlpha = 1;
          ctx!.globalCompositeOperation = "source-over";
        }
        ctx!.scale(ps, ps);
        ctx!.rotate(-t * 0.0002);
        ctx!.drawImage(pup.c, -PS / 2, -PS / 2, PS, PS);
        ctx!.restore();
        const gx = pcx - 0.1 * A,
          gy = pcy - 0.12 * A; // glint, also text
        ctx!.textAlign = "center";
        ctx!.textBaseline = "middle";
        ctx!.font = fnt(Math.round(15 * K));
        ctx!.fillStyle = "#fff";
        ctx!.fillText("*", gx, gy);
        ctx!.font = fnt(Math.round(9 * K));
        ctx!.fillStyle = "#cfe";
        ctx!.fillText("o", gx + 9 * K, gy + 5 * K);
        ctx!.font = fnt(Math.round(12 * K));
        ctx!.fillStyle = "#9ab";
        ctx!.fillText(".", gx + 0.19 * A, gy + 0.17 * A);
        ctx!.restore();
      }
      if (op < 0.985) {
        // eyelid skin text slides over the eye
        ctx!.save();
        regionPath(oU, up);
        ctx!.clip();
        ctx!.drawImage(
          upT.c,
          upT.ox,
          upT.oy + (up(0) - cL(0)) * A,
          upT.w,
          upT.h,
        );
        ctx!.restore();
        ctx!.save();
        regionPath(lo, oL);
        ctx!.clip();
        ctx!.drawImage(loT.c, loT.ox, loT.oy, loT.w, loT.h);
        ctx!.restore();
      }
      slices(rimU, (u) => up(u) - oU(u), 1);
      slices(rimL, (u) => lo(u) - oL(u), 1);
      slices(lashO, (u) => up(u) - oU(u), op);
      slices(lashC, (u) => up(u) - cL(u), 1 - op);
      ctx!.fillStyle = vig;
      ctx!.fillRect(0, 0, W, H);
    }

    function size() {
      const w = cv!.clientWidth,
        h = cv!.clientHeight;
      if (!w || !h) return;
      dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      W = w;
      H = h;
      cv!.width = Math.round(W * dpr);
      cv!.height = Math.round(H * dpr);
      A = Math.min(W * 0.42, H * 0.5);
      cx = W / 2;
      cy = H * 0.56;
      mx = cx;
      my = cy;
      S = build();
    }

    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      mx = e.clientX - r.left;
      my = e.clientY - r.top;
      tx = Math.max(-0.36, Math.min(0.36, ((mx - cx) / A) * 0.5));
      ty = Math.max(-0.14, Math.min(0.14, ((my - cy) / A) * 0.35));
      lastMove = performance.now();
    };
    const onDown = () => {
      bs0 = performance.now();
    };
    const ro = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(size, 200);
    });

    size();
    ro.observe(cv);
    window.addEventListener("pointermove", onMove);
    cv.addEventListener("pointerdown", onDown);
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(resizeTimer);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      cv.removeEventListener("pointerdown", onDown);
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
        background: BG,
        ...style,
      }}
      aria-label="A giant eye made entirely of text"
    />
  );
}
