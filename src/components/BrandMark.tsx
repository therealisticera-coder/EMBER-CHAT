interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
}

export function BrandMark({ size = 'md', showText = true }: BrandMarkProps) {
  const iconDim = size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-11 h-11' : 'w-8 h-8';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        viewBox="0 0 40 40"
        className={`${iconDim} shrink-0 drop-shadow-[0_0_12px_rgba(139, 92, 246,0.45)]`}
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="emberBrandGrad" x1="6" y1="36" x2="34" y2="4" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FF3030" />
            <stop offset="55%" stopColor="#8B5CF6" />
            <stop offset="100%" stopColor="#FFA940" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="11" fill="#111938" stroke="rgba(139, 92, 246,0.35)" strokeWidth="1.25" />
        <path
          d="M21.8 7.5C21.8 7.5 29.2 14.3 29.2 21.6C29.2 27.6 25.1 32 20 32C14.9 32 10.8 27.6 10.8 21.9C10.8 18.6 12.4 15.8 14.2 13.8C14.1 16 15 17.5 16.4 18.2C15.9 14.1 18.1 10.2 21.8 7.5Z"
          fill="url(#emberBrandGrad)"
        />
        <path
          d="M20.4 18.2C20.4 18.2 24 21.4 24 24.7C24 27.4 22.2 29.3 20 29.3C17.8 29.3 16 27.4 16 24.9C16 22.9 17.6 20.6 20.4 18.2Z"
          fill="#FFF3E0"
          fillOpacity="0.92"
        />
      </svg>
      {showText && (
        <span className={`${textSize} font-bold tracking-tight text-white font-display`}>
          EMBER <span className="text-[#8B5CF6]">CHAT</span>
        </span>
      )}
    </span>
  );
}
