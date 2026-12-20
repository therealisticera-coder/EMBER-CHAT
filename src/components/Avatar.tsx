import { useEffect, useState } from 'react';
import { BadgeCheck, Flame } from 'lucide-react';
import { safeUrl } from '../utils/format';

interface AvatarProps {
  src?: string;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  showOnline?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-lg',
  xl: 'w-24 h-24 text-2xl',
};

const DOT_MAP = {
  xs: 'w-2 h-2',
  sm: 'w-2.5 h-2.5',
  md: 'w-3 h-3',
  lg: 'w-3.5 h-3.5',
  xl: 'w-4 h-4',
};

export function Avatar({ src, name = 'User', size = 'md', online = false, showOnline = false, className = '' }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const validSrc = safeUrl(src);

  useEffect(() => {
    setFailed(false);
  }, [validSrc]);
  const initials = name
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || 'U';

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {validSrc && !failed ? (
        <img
          src={validSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`${SIZE_MAP[size]} rounded-full object-cover bg-[#181818] border border-white/10`}
        />
      ) : (
        <div
          className={`${SIZE_MAP[size]} rounded-full bg-gradient-to-br from-[#FF6A00]/25 via-[#1f1612] to-[#FF3030]/20 border border-white/10 flex items-center justify-center font-semibold text-white select-none`}
          aria-label={name}
        >
          {initials}
        </div>
      )}
      {showOnline && online && (
        <span
          title="Online"
          className={`${DOT_MAP[size]} absolute bottom-0 right-0 rounded-full bg-emerald-500 border-2 border-[#080808]`}
        />
      )}
    </div>
  );
}

interface UserBadgesProps {
  isVerified?: boolean;
  isPremium?: boolean;
  size?: 'sm' | 'md';
}

export function UserBadges({ isVerified, isPremium, size = 'sm' }: UserBadgesProps) {
  if (!isVerified && !isPremium) return null;
  const dim = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      {isVerified && (
        <span title="TEAM EMBER Verified (Independent)">
          <BadgeCheck className={`${dim} text-[#3B9EFF]`} />
        </span>
      )}
      {isPremium && (
        <span title="EMBER PREMIUM">
          <Flame className={`${dim} text-[#FF6A00] fill-[#FF6A00]/25`} />
        </span>
      )}
    </span>
  );
}
