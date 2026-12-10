"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import TextEye from "./TextEye";
import Galaxy from "./Galaxy";

export default function EyeGalaxyTransition() {
  const [state, setState] = useState<"idle" | "zooming" | "galaxy">("idle");
  const [zoomLevel, setZoomLevel] = useState(1);
  const [opacity, setOpacity] = useState(1);
  const [isOverPupil, setIsOverPupil] = useState(false);
  const [showGalaxy, setShowGalaxy] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const animationRef = useRef<number | null>(null);
  const startTimeRef = useRef<number | null>(null);

  // TextEye internal constants (from TextEye.tsx)
  // A = Math.min(W * 0.3, H * 0.5) - eye "radius" in normalized units
  // ex = Math.min(1.5, (W * 0.47) / A) - horizontal stretch factor
  // cx = W / 2, cy = H * 0.6 - eye center
  // Pupil radius in normalized coords: rp = 0.34 + 0.1 * dil (where dil ~ 0.35-1)
  // So pupil radius ~ 0.37-0.44 of normalized eye radius

  const getPupilGeometry = useCallback(() => {
    const container = containerRef.current;
    if (!container) return null;

    const rect = container.getBoundingClientRect();
    const W = rect.width;
    const H = rect.height;

    // TextEye's eye parameters
    const A = Math.min(W * 0.3, H * 0.5);
    const ex = Math.min(1.5, (W * 0.47) / A);
    const cx = W / 2;
    const cy = H * 0.6;

    // Eye radius in screen pixels
    const eyeRadius = A * ex;

    // Pupil radius - smaller hitbox, only the dark center (normalized ~0.35)
    const pupilRadiusNormalized = 0.35;
    const pupilRadius = eyeRadius * pupilRadiusNormalized;

    // Pupil center (at gaze position, which starts at center 0,0)
    const pupilCenterX = cx;
    const pupilCenterY = cy;

    return {
      pupilCenterX,
      pupilCenterY,
      pupilRadius,
      eyeRadius,
      cx,
      cy,
      W,
      H,
    };
  }, []);

  const checkPupilHit = useCallback(
    (clientX: number, clientY: number): boolean => {
      const geo = getPupilGeometry();
      if (!geo) return false;

      const container = containerRef.current;
      if (!container) return false;
      const rect = container.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;

      const dx = localX - geo.pupilCenterX;
      const dy = localY - geo.pupilCenterY;
      const distance = Math.sqrt(dx * dx + dy * dy);

      // Strict hitbox - only the dark pupil center (no tolerance multiplier)
      return distance <= geo.pupilRadius;
    },
    [getPupilGeometry],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (state !== "idle") return;
      const hit = checkPupilHit(e.clientX, e.clientY);
      setIsOverPupil(hit);
    },
    [state, checkPupilHit],
  );

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (state !== "idle") return;
      if (checkPupilHit(e.clientX, e.clientY)) {
        startZoomAnimation();
      }
    },
    [state, checkPupilHit],
  );

  const startZoomAnimation = () => {
    setState("zooming");
    startTimeRef.current = performance.now();

    const animate = (currentTime: number) => {
      const elapsed = currentTime - (startTimeRef.current || currentTime);
      const duration = 2500; // 2.5 seconds for the zoom

      if (elapsed < duration) {
        const progress = elapsed / duration;
        // Use ease-in-out cubic for smooth acceleration/deceleration
        const easedProgress =
          progress < 0.5
            ? 4 * progress * progress * progress
            : 1 - Math.pow(-2 * progress + 2, 3) / 2;

        // Zoom from 1 to 80 (deeper zoom into the iris)
        const currentZoom = 1 + easedProgress * 79;
        // Fade out the eye as we zoom in
        const currentOpacity = 1 - easedProgress * 0.95;

        setZoomLevel(currentZoom);
        setOpacity(currentOpacity);

        animationRef.current = requestAnimationFrame(animate);
      } else {
        // Animation complete - NOW show the galaxy
        setZoomLevel(80);
        setOpacity(0);
        setState("galaxy");
        // Trigger galaxy to start loading/rendering
        setShowGalaxy(true);
      }
    };

    animationRef.current = requestAnimationFrame(animate);
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-screen overflow-hidden"
      style={{ background: "#04050a" }}
      onClick={handleClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setIsOverPupil(false)}
    >
      {/* TextEye with zoom transform - zoom origin at pupil center (50%, 60%) */}
      <div
        className="absolute inset-0"
        style={{
          transform: `scale(${zoomLevel})`,
          transformOrigin: "50% 60%", // Pupil center: cx=50%, cy=60%
          opacity: opacity,
          transition: "none",
          willChange: "transform, opacity",
        }}
      >
        <TextEye className="w-full h-full" style={{ background: "#04050a" }} />
      </div>

      {/* Galaxy - only mounts/starts after zoom completes */}
      {showGalaxy && (
        <div
          className="absolute inset-0"
          style={{
            opacity: state === "galaxy" ? 1 : 0,
            transition: "opacity 1.5s ease-out 0.3s",
            pointerEvents: state === "galaxy" ? "auto" : "none",
          }}
        >
          <Galaxy className="absolute inset-0" />
        </div>
      )}

      {/* Pupil hover indicator - subtle glow ring at pupil position */}
      {state === "idle" && isOverPupil && (
        <div
          className="absolute pointer-events-none"
          style={{
            left: "50%",
            top: "60%",
            transform: "translate(-50%, -50%)",
            width: "30%",
            height: "30%",
            borderRadius: "50%",
            background:
              "radial-gradient(ellipse at center, transparent 30%, rgba(255,255,255,0.06) 50%, transparent 70%)",
            pointerEvents: "none",
          }}
        />
      )}

      {/* Click hint overlay */}
      {state === "idle" && (
        <div
          className="absolute bottom-8 left-1/2 -translate-x-1/2 text-white/30 text-sm font-mono pointer-events-none animate-pulse"
          style={{ userSelect: "none" }}
        >
          Click the center of the dark pupil to enter
        </div>
      )}
    </div>
  );
}
