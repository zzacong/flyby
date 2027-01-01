import type { SVGProps } from "react";

export function FlybyMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      aria-hidden="true"
      {...props}
    >
      <path
        d="M32 8 A25 25 0 1 0 44.5 54.7"
        fill="none"
        stroke="#F59E0B"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path d="M59 6 L5 24 L27 35 Z" fill="#2563EB" />
      <path d="M59 6 L27 35 L33 57 Z" fill="#60A5FA" />
      <path
        d="M59 6 L27 35"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface FlybyLogoProps {
  className?: string;
  markClassName?: string;
}

export function FlybyLogo({ className, markClassName }: FlybyLogoProps) {
  return (
    <span
      aria-label="Flyby"
      role="img"
      className={`inline-flex items-center gap-2 select-none ${className ?? ""}`}
    >
      <FlybyMark className={`size-8 shrink-0 ${markClassName ?? ""}`} />
      <span className="text-[21px] leading-none font-extrabold tracking-[-0.048em] whitespace-nowrap text-ink">
        Flyby<span className="text-[#F59E0B]">.</span>
      </span>
    </span>
  );
}
