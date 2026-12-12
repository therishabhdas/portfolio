"use client";

import React, { useEffect, useRef, useState } from "react";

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

// HUD Constants
const HUD_GREEN = "#00ff88";
const HUD_GREEN_DIM = "#00cc6a";
const HUD_GREEN_GLOW = "rgba(0, 255, 136, 0.4)";
const HUD_GREEN_GLOW_STRONG = "rgba(0, 255, 136, 0.8)";
const BRACKET_SIZE = 14;
const BRACKET_THICKNESS = 1.5;
const PARTICLE_HOVER_RADIUS = 22;
const LABEL_OFFSET = 38;
const HUD_FADE_SPEED = 0.08;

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

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(x: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, x));
}

interface Particle {
  x: number;
  y: number;
  size: number;
  color: string;
  rotating: boolean;
}

interface SpecialParticle extends Particle {
  id: string;
  label: string;
  targetId: string;
  baseSize: number;
  pulsePhase: number;
  pulseSpeed: number;
  // Runtime computed
  screenX?: number;
  screenY?: number;
  screenZ?: number;
  distanceFromCenter?: number;
}

interface HoverState {
  particle: SpecialParticle | null;
  intensity: number; // 0 to 1
  labelOpacity: number;
  hudOpacity: number;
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
  // Use refs for hover state - updated synchronously in draw loop
  const hoverStateRef = useRef<HoverState>({
    particle: null,
    intensity: 0,
    labelOpacity: 0,
    hudOpacity: 0,
  });
  const mouseRef = useRef({ x: 0, y: 0 });
  const specialsRef = useRef<SpecialParticle[]>([]);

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

    // Special particles - 5 navigation targets
    const specialParticles: SpecialParticle[] = [
      {
        id: "projects",
        label: "PROJECTS",
        targetId: "TARGET_01",
        x: 180 * scale * Math.cos(0.8),
        y: 180 * scale * Math.sin(0.8),
        size: 6 * scale,
        baseSize: 6 * scale,
        color: colorful ? glow(0.15, 0.9) : shade(color, 0.9),
        rotating: true,
        pulsePhase: 0,
        pulseSpeed: 0.0015,
      },
      {
        id: "about",
        label: "ABOUT",
        targetId: "TARGET_02",
        x: -220 * scale * Math.cos(1.2),
        y: 220 * scale * Math.sin(1.2),
        size: 5.5 * scale,
        baseSize: 5.5 * scale,
        color: colorful ? glow(0.55, 0.85) : shade(color, 0.85),
        rotating: true,
        pulsePhase: Math.PI * 0.5,
        pulseSpeed: 0.0012,
      },
      {
        id: "skills",
        label: "SKILLS",
        targetId: "TARGET_03",
        x: 150 * scale * Math.cos(-0.5),
        y: 150 * scale * Math.sin(-0.5),
        size: 5.8 * scale,
        baseSize: 5.8 * scale,
        color: colorful ? glow(0.35, 0.88) : shade(color, 0.88),
        rotating: true,
        pulsePhase: Math.PI,
        pulseSpeed: 0.0018,
      },
      {
        id: "experience",
        label: "EXPERIENCE",
        targetId: "TARGET_04",
        x: -120 * scale * Math.cos(2.1),
        y: -120 * scale * Math.sin(2.1),
        size: 5.2 * scale,
        baseSize: 5.2 * scale,
        color: colorful ? glow(0.75, 0.82) : shade(color, 0.82),
        rotating: true,
        pulsePhase: Math.PI * 1.5,
        pulseSpeed: 0.001,
      },
      {
        id: "contact",
        label: "CONTACT",
        targetId: "TARGET_05",
        x: 250 * scale * Math.cos(-1.8),
        y: 250 * scale * Math.sin(-1.8),
        size: 6.2 * scale,
        baseSize: 6.2 * scale,
        color: colorful ? glow(0.95, 0.9) : shade(color, 0.9),
        rotating: true,
        pulsePhase: Math.PI * 0.25,
        pulseSpeed: 0.002,
      },
    ];

    // Add special particles to the main particles array so they rotate with the galaxy
    for (const sp of specialParticles) {
      particles.push(sp);
    }

    let index = 0;
    let angle = 0;
    let frame = 0;
    let rafId: number;
    let lastTime = performance.now();

    function handleResize() {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width;
      canvas.height = height;
      CX = width / 2;
      CY = height / 2;
      initStars();
    }

    function handleMouseMove(e: MouseEvent) {
      const rect = canvas.getBoundingClientRect();
      mouseRef.current.x = e.clientX - rect.left;
      mouseRef.current.y = e.clientY - rect.top;
    }

    function handleMouseLeave() {
      mouseRef.current.x = -9999;
      mouseRef.current.y = -9999;
    }

    function handleClick(e: MouseEvent) {
      const rect = canvas.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;

      // Check if clicking on a special particle
      for (const sp of specialsRef.current) {
        if (sp.screenX !== undefined && sp.screenY !== undefined) {
          const dx = clickX - sp.screenX;
          const dy = clickY - sp.screenY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const hitRadius = PARTICLE_HOVER_RADIUS + (sp.baseSize || 4);
          if (dist <= hitRadius) {
            // Navigate to the target page
            const routes: Record<string, string> = {
              projects: "/projects",
              about: "/about",
              skills: "/skills",
              experience: "/experience",
              contact: "/contact",
            };
            const route = routes[sp.id];
            if (route) {
              window.location.href = route;
            }
            break;
          }
        }
      }
    }

    canvas.addEventListener("mousemove", handleMouseMove);
    canvas.addEventListener("mouseleave", handleMouseLeave);
    canvas.addEventListener("click", handleClick);

    // Project 3D galaxy coordinates to 2D screen coordinates
    function projectParticle(p: SpecialParticle, ca: number, sa: number): { x: number; y: number; z: number } {
      let rx = p.x;
      let ry = p.y;

      if (p.rotating) {
        rx = p.x * ca - p.y * sa;
        ry = p.x * sa + p.y * ca;
      }

      const iy = ry * FLATTENING;
      const px = rx * C - iy * S;
      const py = rx * S + iy * C;

      const screenX = CX + px + DRIFT_AMOUNT * Math.sin(frame * 0.004);
      const screenY = CY - py + DRIFT_AMOUNT * 0.65 * Math.sin(frame * 0.003);
      // Z depth based on original 3D position (before tilt)
      const screenZ = Math.sqrt(rx * rx + ry * ry);

      return { x: screenX, y: screenY, z: screenZ };
    }

    // Draw corner brackets (two diagonally opposite corners)
    function drawBrackets(c: CanvasRenderingContext2D, x: number, y: number, size: number, alpha: number, isHovered: boolean) {
      const bracketLen = size;
      const thickness = BRACKET_THICKNESS;
      const glowColor = isHovered ? HUD_GREEN_GLOW_STRONG : HUD_GREEN_GLOW;
      const strokeColor = isHovered ? HUD_GREEN : HUD_GREEN_DIM;

      c.save();
      c.globalAlpha = alpha;
      c.lineWidth = thickness;
      c.strokeStyle = strokeColor;
      c.shadowColor = glowColor;
      c.shadowBlur = isHovered ? 8 : 4;
      c.lineCap = "round";
      c.lineJoin = "round";

      // Top-left corner (┌)
      c.beginPath();
      c.moveTo(x - size, y - size);
      c.lineTo(x - size + bracketLen, y - size);
      c.moveTo(x - size, y - size);
      c.lineTo(x - size, y - size + bracketLen);
      c.stroke();

      // Bottom-right corner (┘)
      c.beginPath();
      c.moveTo(x + size, y + size);
      c.lineTo(x + size - bracketLen, y + size);
      c.moveTo(x + size, y + size);
      c.lineTo(x + size, y + size - bracketLen);
      c.stroke();

      c.restore();
    }

    // Draw connecting line from particle to label
    function drawConnector(c: CanvasRenderingContext2D, px: number, py: number, lx: number, ly: number, alpha: number) {
      c.save();
      c.globalAlpha = alpha * 0.6;
      c.strokeStyle = HUD_GREEN;
      c.lineWidth = 1;
      c.setLineDash([4, 4]);
      c.shadowColor = HUD_GREEN_GLOW;
      c.shadowBlur = 3;

      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(lx, ly);
      c.stroke();

      // Small perpendicular tick at label end
      const angle = Math.atan2(ly - py, lx - px);
      const tickLen = 6;
      c.beginPath();
      c.moveTo(lx, ly);
      c.lineTo(lx + Math.cos(angle + Math.PI / 2) * tickLen, ly + Math.sin(angle + Math.PI / 2) * tickLen);
      c.moveTo(lx, ly);
      c.lineTo(lx + Math.cos(angle - Math.PI / 2) * tickLen, ly + Math.sin(angle - Math.PI / 2) * tickLen);
      c.stroke();

      c.restore();
    }

    // Draw destination label
    function drawLabel(c: CanvasRenderingContext2D, x: number, y: number, text: string, alpha: number, isHovered: boolean) {
      c.save();
      c.globalAlpha = alpha;
      c.font = `500 11px 'Space Mono', 'DejaVu Sans Mono', Menlo, Consolas, monospace`;
      c.fillStyle = isHovered ? HUD_GREEN : HUD_GREEN_DIM;
      c.shadowColor = isHovered ? HUD_GREEN_GLOW_STRONG : HUD_GREEN_GLOW;
      c.shadowBlur = isHovered ? 6 : 3;
      c.textAlign = "left";
      c.textBaseline = "middle";

      const paddingX = 8;
      const paddingY = 4;
      const metrics = c.measureText(text);
      const w = metrics.width + paddingX * 2;
      const h = 16 + paddingY * 2;

      // Background panel
      c.fillStyle = `rgba(3, 3, 11, ${alpha * 0.85})`;
      c.fillRect(x - paddingX, y - h / 2, w, h);

      // Thin border
      c.strokeStyle = isHovered ? HUD_GREEN : HUD_GREEN_DIM;
      c.lineWidth = 1;
      c.globalAlpha = alpha * 0.5;
      c.strokeRect(x - paddingX + 0.5, y - h / 2 + 0.5, w - 1, h - 1);

      // Text
      c.globalAlpha = alpha;
      c.fillText(text, x, y);

      c.restore();
    }

    // Draw coordinate HUD in top-right
    function drawCoordinateHUD(c: CanvasRenderingContext2D, particle: SpecialParticle, alpha: number) {
      if (alpha <= 0) return;

      const hudX = width - 20;
      const hudY = 20;
      const lineHeight = 18;
      const fontSize = 11;

      c.save();
      c.globalAlpha = alpha;
      c.font = `${fontSize}px 'Space Mono', 'DejaVu Sans Mono', Menlo, Consolas, monospace`;
      c.fillStyle = HUD_GREEN;
      c.shadowColor = HUD_GREEN_GLOW_STRONG;
      c.shadowBlur = 4;
      c.textAlign = "right";
      c.textBaseline = "top";

      const lines = [
        `SECTOR: ${particle.targetId}`,
        `TARGET: ${particle.label}`,
        `X: ${particle.screenX?.toFixed(1) ?? "0.0"}`,
        `Y: ${particle.screenY?.toFixed(1) ?? "0.0"}`,
        `Z: ${particle.screenZ?.toFixed(1) ?? "0.0"}`,
        `DIST: ${particle.distanceFromCenter?.toFixed(1) ?? "0.0"}`,
      ];

      // Panel background
      const maxWidth = Math.max(...lines.map(l => c.measureText(l).width)) + 24;
      const panelHeight = lines.length * lineHeight + 16;
      const panelX = hudX - maxWidth;
      const panelY = hudY;

      c.fillStyle = `rgba(3, 3, 11, ${alpha * 0.9})`;
      c.fillRect(panelX, panelY, maxWidth, panelHeight);

      // Corner brackets on panel
      c.strokeStyle = HUD_GREEN;
      c.lineWidth = 1;
      c.globalAlpha = alpha * 0.5;
      const cb = 12;
      // Top-left
      c.beginPath();
      c.moveTo(panelX, panelY + cb);
      c.lineTo(panelX, panelY);
      c.lineTo(panelX + cb, panelY);
      c.stroke();
      // Top-right
      c.beginPath();
      c.moveTo(panelX + maxWidth - cb, panelY);
      c.lineTo(panelX + maxWidth, panelY);
      c.lineTo(panelX + maxWidth, panelY + cb);
      c.stroke();
      // Bottom-left
      c.beginPath();
      c.moveTo(panelX, panelY + panelHeight - cb);
      c.lineTo(panelX, panelY + panelHeight);
      c.lineTo(panelX + cb, panelY + panelHeight);
      c.stroke();
      // Bottom-right
      c.beginPath();
      c.moveTo(panelX + maxWidth - cb, panelY + panelHeight);
      c.lineTo(panelX + maxWidth, panelY + panelHeight);
      c.lineTo(panelX + maxWidth, panelY + panelHeight - cb);
      c.stroke();

      // Text lines
      c.globalAlpha = alpha;
      lines.forEach((line, i) => {
        c.fillText(line, hudX - 12, hudY + 8 + i * lineHeight);
      });

      c.restore();
    }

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
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      angle += ROTATION_SPEED * dt;

      const ca = Math.cos(angle);
      const sa = Math.sin(angle);

      const driftX = DRIFT_AMOUNT * Math.sin(frame * 0.004);
      const driftY = DRIFT_AMOUNT * 0.65 * Math.sin(frame * 0.003);

      const end = Math.min(index + PARTICLES_PER_FRAME, particles.length);
      index = end;

      // First pass: compute screen positions for all special particles
      const specialsWithScreenPos: SpecialParticle[] = [];
      for (const sp of specialParticles) {
        const proj = projectParticle(sp, ca, sa);
        sp.screenX = proj.x;
        sp.screenY = proj.y;
        sp.screenZ = proj.z;
        sp.distanceFromCenter = Math.sqrt(
          Math.pow(proj.x - CX, 2) + Math.pow(proj.y - CY, 2)
        );
        specialsWithScreenPos.push(sp);
      }

      // Update ref for click handler
      specialsRef.current = specialsWithScreenPos;

      // Check hover
      let hoveredThisFrame: SpecialParticle | null = null;
      for (const sp of specialsWithScreenPos) {
        if (sp.screenX !== undefined && sp.screenY !== undefined) {
          const dx = mouseRef.current.x - sp.screenX;
          const dy = mouseRef.current.y - sp.screenY;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const hitRadius = PARTICLE_HOVER_RADIUS + (sp.baseSize || 4);
          if (dist <= hitRadius) {
            hoveredThisFrame = sp;
            break;
          }
        }
      }

      // Smooth hover state transitions - update ref directly
      const targetParticle = hoveredThisFrame;
      const targetIntensity = targetParticle ? 1 : 0;
      const targetLabelOpacity = targetParticle ? 1 : 0;
      const targetHudOpacity = targetParticle ? 1 : 0;

      hoverStateRef.current = {
        particle: targetParticle,
        intensity: lerp(hoverStateRef.current.intensity, targetIntensity, HUD_FADE_SPEED * 60 * dt),
        labelOpacity: lerp(hoverStateRef.current.labelOpacity, targetLabelOpacity, HUD_FADE_SPEED * 60 * dt),
        hudOpacity: lerp(hoverStateRef.current.hudOpacity, targetHudOpacity, HUD_FADE_SPEED * 60 * dt),
      };

      // Draw galaxy particles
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

        const sp = p as SpecialParticle;
        let currentSize = p.size;
        let isSpecial = false;
        let isHovered = false;

        if (sp.baseSize !== undefined && sp.pulseSpeed !== undefined) {
          isSpecial = true;
          const pulse = Math.sin(frame * sp.pulseSpeed + sp.pulsePhase) * 0.15;
          currentSize = sp.baseSize * (1 + pulse);

          // Check if this is the hovered particle
          if (hoverStateRef.current.particle && sp.id === hoverStateRef.current.particle.id) {
            isHovered = true;
            currentSize *= 1 + hoverStateRef.current.intensity * 0.3; // Enlarge on hover
          }
        }

        // Draw particle
        let particleAlpha = opacity;
        let particleColor = p.color;

        if (isSpecial && isHovered) {
          particleAlpha = opacity * (1 + hoverStateRef.current.intensity * 0.5);
          // Brighten color on hover
          particleColor = HUD_GREEN;
        }

        c.fillStyle = applyOpacity(particleColor, particleAlpha);
        c.beginPath();
        c.arc(cx, cy, currentSize / 2, 0, Math.PI * 2);
        c.fill();

        // Draw subtle glow for special particles
        if (isSpecial) {
          const glowAlpha = (isHovered ? 0.3 : 0.15) * (1 + hoverStateRef.current.intensity * 0.5);
          const glowRadius = currentSize * (isHovered ? 3 : 2);
          const gradient = c.createRadialGradient(cx, cy, 0, cx, cy, glowRadius);
          gradient.addColorStop(0, `rgba(0, 255, 136, ${glowAlpha})`);
          gradient.addColorStop(1, "rgba(0, 255, 136, 0)");
          c.fillStyle = gradient;
          c.beginPath();
          c.arc(cx, cy, glowRadius, 0, Math.PI * 2);
          c.fill();
        }
      }

      // Draw HUD elements for hovered particle (after all particles for proper layering)
      if (hoverStateRef.current.particle && hoverStateRef.current.intensity > 0.01) {
        const sp = hoverStateRef.current.particle;
        if (sp.screenX !== undefined && sp.screenY !== undefined) {
          const px = sp.screenX;
          const py = sp.screenY;

          // Determine label position (avoid edges)
          let labelX = px + LABEL_OFFSET;
          let labelY = py;
          const labelWidth = c.measureText(sp.label).width + 20;

          // Flip to left if too close to right edge
          if (labelX + labelWidth > width - 20) {
            labelX = px - LABEL_OFFSET - labelWidth;
          }
          // Clamp vertically
          labelY = clamp(labelY, 40, height - 40);

          // Draw brackets around particle
          const bracketAlpha = hoverStateRef.current.intensity * hoverStateRef.current.labelOpacity;
          drawBrackets(c, px, py, BRACKET_SIZE + hoverStateRef.current.intensity * 4, bracketAlpha, true);

          // Draw connector line
          drawConnector(c, px, py, labelX + (labelX > px ? 0 : labelWidth), labelY, hoverStateRef.current.intensity * hoverStateRef.current.labelOpacity);

          // Draw label
          drawLabel(c, labelX + (labelX > px ? 0 : labelWidth), labelY, sp.label, hoverStateRef.current.labelOpacity, true);

          // Draw coordinate HUD
          drawCoordinateHUD(c, sp, hoverStateRef.current.hudOpacity);
        }
      }

      // Draw passive brackets for all special particles (very subtle, only when galaxy formed)
      if (index >= particles.length) {
        for (const sp of specialsWithScreenPos) {
          if (sp.screenX !== undefined && sp.screenY !== undefined) {
            const isHovered = hoverStateRef.current.particle && sp.id === hoverStateRef.current.particle.id;
            if (!isHovered) {
              drawBrackets(c, sp.screenX, sp.screenY, BRACKET_SIZE, 0.15, false);
            }
          }
        }
      }

      rafId = requestAnimationFrame(draw);
    }

    draw();

    return () => {
      window.removeEventListener("resize", handleResize);
      canvas.removeEventListener("mousemove", handleMouseMove);
      canvas.removeEventListener("mouseleave", handleMouseLeave);
      canvas.removeEventListener("click", handleClick);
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
