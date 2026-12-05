"use client";

import React, { useEffect, useRef } from "react";

interface GalaxyProps {
  className?: string;
  color?: string;
  armsAngle?: number;
  radius?: number;
  density?: number;
  opacity?: number;
  width?: number;
  height?: number;
}

const TILT = 0.45;
const ROTATION_SPEED = 0.045;
const DRIFT_AMOUNT = 5;
const PARTICLES_PER_FRAME = 8;
const FLATTENING = 0.55;

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  h = h % 1;
  if (h < 0) h += 1;
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  let r = 0,
    g = 0,
    b = 0;
  switch (i % 6) {
    case 0:
      r = v;
      g = t;
      b = p;
      break;
    case 1:
      r = q;
      g = v;
      b = p;
      break;
    case 2:
      r = p;
      g = v;
      b = t;
      break;
    case 3:
      r = p;
      g = q;
      b = v;
      break;
    case 4:
      r = t;
      g = p;
      b = v;
      break;
    case 5:
      r = v;
      g = p;
      b = t;
      break;
  }
  return [r, g, b];
}

function glow(h: number, v = 1.0): string {
  const [r, g, b] = hsvToRgb(h, 0.7, v);
  return `#${Math.round(r * 255)
    .toString(16)
    .padStart(2, "0")}${Math.round(g * 255)
    .toString(16)
    .padStart(2, "0")}${Math.round(b * 255)
    .toString(16)
    .padStart(2, "0")}`;
}

function shade(hexColor: string, brightness: number): string {
  hexColor = hexColor.replace(/^#/, "");
  const r = Math.max(
    0,
    Math.min(255, Math.round(parseInt(hexColor.slice(0, 2), 16) * brightness)),
  );
  const g = Math.max(
    0,
    Math.min(255, Math.round(parseInt(hexColor.slice(2, 4), 16) * brightness)),
  );
  const b = Math.max(
    0,
    Math.min(255, Math.round(parseInt(hexColor.slice(4, 6), 16) * brightness)),
  );
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function applyOpacity(hexColor: string, opacity: number): string {
  hexColor = hexColor.trim().toLowerCase();
  if (hexColor.length === 4 && hexColor.startsWith("#")) {
    hexColor =
      "#" +
      hexColor
        .slice(1)
        .split("")
        .map((c) => c + c)
        .join("");
  }
  opacity = Math.max(0, Math.min(1, opacity));
  const r = parseInt(hexColor.slice(1, 3), 16);
  const g = parseInt(hexColor.slice(3, 5), 16);
  const b = parseInt(hexColor.slice(5, 7), 16);
  const bgR = 3,
    bgG = 3,
    bgB = 11;
  const nr = Math.round(bgR + (r - bgR) * opacity);
  const ng = Math.round(bgG + (g - bgG) * opacity);
  const nb = Math.round(bgB + (b - bgB) * opacity);
  return `#${nr.toString(16).padStart(2, "0")}${ng.toString(16).padStart(2, "0")}${nb.toString(16).padStart(2, "0")}`;
}

function gaussianRandom(mean = 0, stdev = 1): number {
  let u = 0,
    v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  return z * stdev + mean;
}

function uniform(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

interface Particle {
  x: number;
  y: number;
  size: number;
  color: string;
  rotating: boolean;
}

export default function Galaxy({
  className = "",
  color = "colorful",
  armsAngle = 0,
  radius = 290,
  density = 1.0,
  opacity = 1.0,
}: GalaxyProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    if (!canvas) return;

    const ctx = canvas.getContext("2d")!;
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    canvas.width = width;
    canvas.height = height;

    let CX = width / 2;
    let CY = height / 2;
    const C = Math.cos(TILT);
    const S = Math.sin(TILT);

    const colorful =
      typeof color === "string" && color.toLowerCase() === "colorful";

    // Background stars
    const starCount = 750;
    const stars: Array<{
      x: number;
      y: number;
      size: number;
      phase: number;
      speed: number;
      driftX: number;
      driftY: number;
      minimum: number;
      flash: number;
      flashChance: number;
    }> = [];

    function initStars() {
      stars.length = 0;
      for (let i = 0; i < starCount; i++) {
        stars.push({
          x: uniform(-width / 2, width / 2),
          y: uniform(-height / 2, height / 2),
          size: [1, 2, 3][Math.floor(Math.random() * 3)],
          phase: uniform(0, Math.PI * 2),
          speed: uniform(0.035, 0.09),
          driftX: uniform(-0.12, 0.12),
          driftY: uniform(-0.12, 0.12),
          minimum: uniform(0.12, 0.4),
          flash: 0,
          flashChance: uniform(0.0005, 0.003),
        });
      }
    }

    initStars();

    // Galaxy particles
    const particles: Particle[] = [];
    const offset = (armsAngle * Math.PI) / 180;
    const scale = radius / 290;

    function addParticle(
      x: number,
      y: number,
      size: number,
      particleColor: string,
      rotating = true,
    ) {
      particles.push({ x, y, size, color: particleColor, rotating });
    }

    // Galactic dust
    const dustCount = Math.round(700 * density);
    for (let i = 0; i < dustCount; i++) {
      const r = gaussianRandom(0, 120 * scale);
      const a = uniform(0, Math.PI * 2);
      const x = r * Math.cos(a);
      const y = r * Math.sin(a);
      addParticle(
        x,
        y,
        Math.floor(uniform(2, 5)),
        colorful ? glow(0.7, 0.3) : shade(color, 0.35),
      );
    }

    // Spiral arms
    const armSteps = Math.max(1, Math.round(900 * density));
    for (let i = 0; i < armSteps; i++) {
      for (let k = 0; k < 4; k++) {
        const d = i / armSteps;
        const a = (k * Math.PI) / 2 + offset + d * 5.5;
        const r = 10 * scale + d * radius;
        const spread = (4 + d * 26) * scale;
        const x = r * Math.cos(a) + gaussianRandom(0, spread);
        const y = r * Math.sin(a) + gaussianRandom(0, spread);
        addParticle(
          x,
          y,
          Math.floor(uniform(2, 5)),
          colorful
            ? glow(0.13 - d * 0.55, uniform(0.6, 1))
            : shade(color, uniform(0.65, 1.0)),
        );
      }
    }

    // Core
    const coreCount = Math.round(200 * density);
    for (let i = 0; i < coreCount; i++) {
      const r = gaussianRandom(0, 26 * scale);
      const a = uniform(0, Math.PI * 2);
      const x = r * Math.cos(a);
      const y = r * Math.sin(a);
      addParticle(
        x,
        y,
        Math.floor(uniform(2, 6)),
        colorful ? glow(0.12) : color,
      );
    }

    // Sparkles
    const sparkleCount = Math.round(100 * density);
    for (let i = 0; i < sparkleCount; i++) {
      const r = gaussianRandom(0, 150 * scale);
      const a = uniform(0, Math.PI * 2);
      const x = r * Math.cos(a);
      const y = r * Math.sin(a);
      addParticle(
        x,
        y,
        Math.floor(uniform(3, 7)),
        colorful ? "#ffffff" : color,
      );
    }

    // Central glow
    addParticle(0, 0, 15 * scale, colorful ? "#fffcee" : color, false);

    let index = 0;
    let angle = 0;
    let frame = 0;
    let rafId: number;

    function handleResize() {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
      CX = width / 2;
      CY = height / 2;
      initStars();
    }

    window.addEventListener("resize", handleResize);

    function draw() {
      const c = ctx!;
      c.clearRect(0, 0, width, height);

      // Draw background stars
      frame++;
      const halfW = width / 2;
      const halfH = height / 2;
      for (const star of stars) {
        star.x += star.driftX;
        star.y += star.driftY;

        if (star.x < -halfW) star.x = halfW;
        else if (star.x > halfW) star.x = -halfW;

        if (star.y < -halfH) star.y = halfH;
        else if (star.y > halfH) star.y = -halfH;

        const wave = (Math.sin(frame * star.speed + star.phase) + 1) / 2;
        let brightness = star.minimum + wave * (1 - star.minimum);

        if (star.flash > 0) {
          brightness = Math.min(1.0, brightness + star.flash);
          star.flash *= 0.88;
        } else if (Math.random() < star.flashChance) {
          star.flash = uniform(0.5, 0.9);
        }

        const value = Math.round(255 * brightness);
        const starColor = `#${value.toString(16).padStart(2, "0")}${value.toString(16).padStart(2, "0")}${value.toString(16).padStart(2, "0")}`;
        const size = star.size * (0.75 + brightness * 0.4);

        c.fillStyle = starColor;
        c.beginPath();
        c.arc(CX + star.x, CY - star.y, size / 2, 0, Math.PI * 2);
        c.fill();
      }

      // Galaxy animation
      const dt = 30 / 1000;
      angle += ROTATION_SPEED * dt;

      const ca = Math.cos(angle);
      const sa = Math.sin(angle);

      const driftX = DRIFT_AMOUNT * Math.sin(frame * 0.004);
      const driftY = DRIFT_AMOUNT * 0.65 * Math.sin(frame * 0.003);

      const end = Math.min(index + PARTICLES_PER_FRAME, particles.length);
      index = end;

      for (let i = 0; i < index; i++) {
        const p = particles[i];
        let rx = p.x;
        let ry = p.y;

        if (p.rotating) {
          rx = p.x * ca - p.y * sa;
          ry = p.x * sa + p.y * ca;
        } else {
          rx = 0;
          ry = 0;
        }

        const iy = ry * FLATTENING;
        const px = rx * C - iy * S;
        const py = rx * S + iy * C;

        const cx = CX + px + driftX;
        const cy = CY - py + driftY;

        c.fillStyle = applyOpacity(p.color, opacity);
        c.beginPath();
        c.arc(cx, cy, p.size / 2, 0, Math.PI * 2);
        c.fill();
      }

      rafId = requestAnimationFrame(draw);
    }

    draw();

    return () => {
      window.removeEventListener("resize", handleResize);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [color, armsAngle, radius, density, opacity]);

  return (
    <canvas
      className={className}
      ref={canvasRef}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
      }}
    />
  );
}
