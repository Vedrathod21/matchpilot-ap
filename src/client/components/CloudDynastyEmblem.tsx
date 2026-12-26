interface CloudDynastyEmblemProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

/**
 * Original Cloud Dynasty sovereign emblem:
 * an eternal horizon ring, tilted celestial orbit, and four-point Dynasty star.
 */
export default function CloudDynastyEmblem({
  size = 28,
  animated = false,
  className = "",
}: CloudDynastyEmblemProps) {
  const gradId = animated ? "cd-emblem-gold-anim" : "cd-emblem-gold";
  const silverId = animated ? "cd-emblem-silver-anim" : "cd-emblem-silver";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={gradId} x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F4F3EF" />
          <stop offset="48%" stopColor="#C8A96B" />
          <stop offset="100%" stopColor="#315D91" />
        </linearGradient>
        <linearGradient id={silverId} x1="4" y1="24" x2="44" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#AAB7C8" stopOpacity="0.2" />
          <stop offset="50%" stopColor="#D9E0E8" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#6550A0" stopOpacity="0.35" />
        </linearGradient>
      </defs>

      {/* Outer sovereign frame ring */}
      <circle cx="24" cy="24" r="20" stroke={`url(#${gradId})`} strokeWidth="1.25" strokeOpacity="0.85" />

      {/* Subtle celestial orbital ellipse */}
      <g className={animated ? "cd-orbit-ring" : undefined}>
        <ellipse
          cx="24"
          cy="24"
          rx="18.5"
          ry="7.5"
          transform="rotate(-24 24 24)"
          stroke={`url(#${silverId})`}
          strokeWidth="1"
        />
        <circle cx="40.5" cy="17.2" r="1.4" fill="#C8A96B" />
      </g>

      {/* Inner infinity sovereign diamond */}
      <path
        d="M24 11L27.1 20.9L37 24L27.1 27.1L24 37L20.9 27.1L11 24L20.9 20.9L24 11Z"
        stroke="#F4F3EF"
        strokeWidth="1.15"
        strokeLinejoin="round"
        fill="rgba(200, 169, 107, 0.14)"
      />
      <circle cx="24" cy="24" r="2.1" fill="#C8A96B" />
    </svg>
  );
}
