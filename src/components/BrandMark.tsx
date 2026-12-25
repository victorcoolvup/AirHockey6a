"use client";

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="2"
        y="6"
        width="32"
        height="24"
        rx="8"
        fill="#0F172A"
        stroke="url(#glacierRim)"
        strokeWidth="2.4"
      />
      <line
        x1="18"
        y1="8"
        x2="18"
        y2="28"
        stroke="rgba(226,232,240,0.28)"
        strokeWidth="1.4"
        strokeDasharray="2.5 2.5"
      />
      <circle cx="10.5" cy="18" r="3.8" fill="#0088FF" />
      <circle cx="25.5" cy="18" r="3.8" fill="#FF453A" />
      <circle
        cx="18"
        cy="18"
        r="3.2"
        fill="#0F172A"
        stroke="#FBBF24"
        strokeWidth="2"
      />
      <defs>
        <linearGradient id="glacierRim" x1="2" y1="18" x2="34" y2="18" gradientUnits="userSpaceOnUse">
          <stop stopColor="#00B8FF" />
          <stop offset="0.5" stopColor="#94A3B8" />
          <stop offset="1" stopColor="#FF6B4A" />
        </linearGradient>
      </defs>
    </svg>
  );
}
