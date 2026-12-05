import { useId } from "react";

export interface BrandMarkProps {
  /** Rendered width and height in px. */
  size?: number;
  className?: string;
  /** Accessible name. Omit when the mark sits next to the wordmark. */
  title?: string;
}

/** The AnOnL pyramid: an AOL-style triangle with a chat tail, Solana gradient and a chat spark. Mirrors `src/app/icon.svg`. */
export function BrandMark({ size = 24, className, title }: BrandMarkProps) {
  const id = useId();
  const bg = `${id}-bg`;
  const sol = `${id}-sol`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f52e6" />
          <stop offset="1" stopColor="#050f3d" />
        </linearGradient>
        <linearGradient id={sol} x1="5" y1="26" x2="27" y2="6" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#9945ff" />
          <stop offset="0.5" stopColor="#5a8bf0" />
          <stop offset="1" stopColor="#14f195" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="7" fill={`url(#${bg})`} />
      <rect x="0.5" y="0.5" width="31" height="31" rx="6.5" fill="none" stroke="#ffb81c" strokeOpacity="0.9" />
      <path
        d="M16 4.6 28 24.6H13.4L7.2 29.2 8.6 24.6H4Z"
        fill={`url(#${sol})`}
        stroke="#ffffff"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path d="M16 12.6Q16 18.4 21.4 18.4 16 18.4 16 23.6 16 18.4 10.6 18.4 16 18.4 16 12.6Z" fill="#ffffff" />
    </svg>
  );
}
