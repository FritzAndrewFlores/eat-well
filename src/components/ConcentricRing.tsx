"use client";

import { memo, useId } from "react";

interface ConcentricRingProps {
  size?: number;
  progress: number; // 0 to 1
  accentColor?: string;
  secondaryProgress?: number;
  secondaryColor?: string;
  isOver?: boolean;
  children?: React.ReactNode;
}

export const ConcentricRing = memo(function ConcentricRing({
  size = 256,
  progress,
  accentColor = "#22C58B",
  secondaryProgress,
  secondaryColor = "#9EA856",
  isOver = false,
  children,
}: ConcentricRingProps) {
  const uid = useId().replace(/:/g, "");
  const isHero = size > 180;
  const clamped = Math.max(0, Math.min(1, progress));
  const clampedSec = Math.max(
    0,
    Math.min(1, secondaryProgress ?? clamped * 0.85)
  );

  const outerStroke = isHero ? 12 : 6;
  const innerStroke = isHero ? 4 : 2.5;
  const center = size / 2;
  const outerR = center - outerStroke - 8;
  const innerR = outerR - (isHero ? 17 : 10);
  const faceR = innerR - (isHero ? 8 : 5);

  const outerCirc = 2 * Math.PI * outerR;
  const innerCirc = 2 * Math.PI * innerR;
  const outerOffset = outerCirc * (1 - clamped);
  const innerOffset = innerCirc * (1 - clampedSec);

  // Tip dot coordinates for hero ring
  const angleRad = (clamped * 360 - 90) * (Math.PI / 180);
  const tipX = center + outerR * Math.cos(angleRad);
  const tipY = center + outerR * Math.sin(angleRad);

  const gradStart = isOver ? "#F59E0B" : accentColor;
  const gradEnd = isOver ? "#EF4444" : accentColor === "#22C58B" ? "#84CC16" : accentColor;

  // Precision watch-dial ticks for hero ring
  const ticks = isHero ? Array.from({ length: 48 }, (_, i) => i) : [];

  return (
    <div
      className="relative flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      {/* Subtle ambient glow behind hero dial */}
      {isHero && clamped > 0.02 && (
        <div
          className="pointer-events-none absolute inset-6 rounded-full blur-2xl opacity-20 transition-colors duration-700"
          style={{
            background: isOver
              ? "radial-gradient(circle, #EF4444 0%, transparent 70%)"
              : "radial-gradient(circle, #22C58B 0%, transparent 70%)",
          }}
        />
      )}

      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id={`outer-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={gradStart} />
            <stop offset="100%" stopColor={gradEnd} />
          </linearGradient>
          <radialGradient id={`face-${uid}`} cx="50%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#1A1F1C" />
            <stop offset="100%" stopColor="#0C0F0D" />
          </radialGradient>
          <filter id={`glow-${uid}`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Recessed Obsidian Dial Face */}
        <circle
          cx={center}
          cy={center}
          r={faceR}
          fill={`url(#face-${uid})`}
          stroke="rgba(255,255,255,0.06)"
          strokeWidth="1"
        />

        {/* Subtle Precision Tick Marks */}
        {ticks.map((i) => {
          const deg = (i / ticks.length) * 360 - 90;
          const rad = (deg * Math.PI) / 180;
          const isMajor = i % 12 === 0;
          const r1 = faceR - 2;
          const r2 = faceR - (isMajor ? 8 : 4.5);
          return (
            <line
              key={i}
              x1={center + r1 * Math.cos(rad)}
              y1={center + r1 * Math.sin(rad)}
              x2={center + r2 * Math.cos(rad)}
              y2={center + r2 * Math.sin(rad)}
              stroke={
                isMajor ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.07)"
              }
              strokeWidth={isMajor ? 1.5 : 1}
              strokeLinecap="round"
            />
          );
        })}

        {/* Outer Recessed Track */}
        <circle
          cx={center}
          cy={center}
          r={outerR}
          fill="none"
          stroke="rgba(255,255,255,0.07)"
          strokeWidth={outerStroke}
        />

        {/* Outer Gradient Progress Arc */}
        {clamped > 0 && (
          <circle
            cx={center}
            cy={center}
            r={outerR}
            fill="none"
            stroke={`url(#outer-${uid})`}
            strokeWidth={outerStroke}
            strokeLinecap="round"
            strokeDasharray={outerCirc}
            strokeDashoffset={outerOffset}
            transform={`rotate(-90 ${center} ${center})`}
            filter={isHero ? `url(#glow-${uid})` : undefined}
            className="transition-all duration-700 ease-out"
          />
        )}

        {/* Glowing Tip Marker on Hero Ring */}
        {isHero && clamped > 0.03 && clamped < 0.99 && (
          <circle
            cx={tipX}
            cy={tipY}
            r={outerStroke * 0.36}
            fill="#FFFFFF"
            className="transition-all duration-700 ease-out"
          />
        )}

        {/* Inner Track */}
        <circle
          cx={center}
          cy={center}
          r={innerR}
          fill="none"
          stroke="rgba(255,255,255,0.05)"
          strokeWidth={innerStroke}
        />

        {/* Inner Secondary Progress (Protein) */}
        {secondaryProgress !== undefined && clampedSec > 0 && (
          <circle
            cx={center}
            cy={center}
            r={innerR}
            fill="none"
            stroke={secondaryColor}
            strokeWidth={innerStroke}
            strokeLinecap="round"
            strokeDasharray={innerCirc}
            strokeDashoffset={innerOffset}
            transform={`rotate(-90 ${center} ${center})`}
            opacity={0.75}
            className="transition-all duration-700 ease-out"
          />
        )}
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
        {children}
      </div>
    </div>
  );
});
