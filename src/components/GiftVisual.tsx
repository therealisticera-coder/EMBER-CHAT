import { useEffect, useState } from 'react';
import { safeUrl } from '../utils/format';
import { GIFT_IMAGE_URLS } from '../utils/giftCatalog';

interface GiftVisualProps {
  imageKey: string;
  imageUrl?: string;
  name: string;
  className?: string;
}

function SvgCollectible({ imageKey }: { imageKey: string }) {
  switch (imageKey) {
    case 'gift_box':
      return (
        <svg viewBox="0 0 120 120" className="w-full h-full p-4" fill="none">
          <defs>
            <linearGradient id="gbBody" x1="20" y1="45" x2="100" y2="105" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#262626" />
              <stop offset="100%" stopColor="#0b1229" />
            </linearGradient>
            <linearGradient id="gbRib" x1="0" y1="0" x2="120" y2="120" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFA940" />
              <stop offset="50%" stopColor="#8B5CF6" />
              <stop offset="100%" stopColor="#FF3030" />
            </linearGradient>
          </defs>
          <ellipse cx="60" cy="100" rx="34" ry="7" fill="rgba(139, 92, 246,0.2)" />
          <rect x="24" y="48" width="72" height="50" rx="7" fill="url(#gbBody)" stroke="rgba(255,255,255,0.12)" />
          <rect x="19" y="34" width="82" height="18" rx="5" fill="#1d1d1d" stroke="rgba(255,255,255,0.15)" />
          <rect x="53" y="34" width="14" height="64" fill="url(#gbRib)" />
          <rect x="24" y="64" width="72" height="11" fill="url(#gbRib)" fillOpacity="0.9" />
          <path d="M60 34C50 18 32 18 36 30C38 35 50 35 60 34Z" fill="url(#gbRib)" />
          <path d="M60 34C70 18 88 18 84 30C82 35 70 35 60 34Z" fill="url(#gbRib)" />
        </svg>
      );
    case 'red_rose':
      return (
        <svg viewBox="0 0 120 120" className="w-full h-full p-4" fill="none">
          <defs>
            <radialGradient id="roseGrad" cx="50%" cy="38%" r="55%">
              <stop offset="0%" stopColor="#FF5252" />
              <stop offset="55%" stopColor="#D61F2C" />
              <stop offset="100%" stopColor="#5C0B13" />
            </radialGradient>
          </defs>
          <path d="M60 56V102" stroke="#2f5d3a" strokeWidth="5" strokeLinecap="round" />
          <path d="M60 76C48 70 40 72 38 82C48 84 55 82 60 76Z" fill="#2d6a4f" />
          <path d="M60 82C72 76 80 78 82 88C72 90 65 88 60 82Z" fill="#40916c" />
          <circle cx="60" cy="40" r="22" fill="url(#roseGrad)" />
          <path d="M48 38C50 26 70 26 72 38C74 49 62 56 54 50C47 46 46 40 48 38Z" fill="#FF3030" fillOpacity="0.8" />
          <path d="M55 37C57 31 65 32 65 38C65 43 58 45 55 41" stroke="#FFB3B3" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'birthday_cake':
      return (
        <svg viewBox="0 0 120 120" className="w-full h-full p-4" fill="none">
          <defs>
            <linearGradient id="cakeTier" x1="20" y1="50" x2="100" y2="100" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#32221c" />
              <stop offset="100%" stopColor="#140d0a" />
            </linearGradient>
            <linearGradient id="flameG" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFF0B3" />
              <stop offset="100%" stopColor="#8B5CF6" />
            </linearGradient>
          </defs>
          <ellipse cx="60" cy="99" rx="40" ry="7" fill="rgba(139, 92, 246,0.22)" />
          <rect x="24" y="72" width="72" height="26" rx="6" fill="url(#cakeTier)" stroke="rgba(139, 92, 246,0.4)" />
          <rect x="34" y="50" width="52" height="24" rx="5" fill="#281c18" stroke="rgba(255,255,255,0.12)" />
          <path d="M34 55C40 62 46 52 52 58C58 64 64 52 70 58C76 64 82 54 86 56V50H34V55Z" fill="#8B5CF6" />
          <rect x="46" y="34" width="5" height="16" rx="2" fill="#f5f5f5" />
          <rect x="57.5" y="30" width="5" height="20" rx="2" fill="#f5f5f5" />
          <rect x="69" y="34" width="5" height="16" rx="2" fill="#f5f5f5" />
          <ellipse cx="48.5" cy="29" rx="3" ry="5" fill="url(#flameG)" />
          <ellipse cx="60" cy="25" rx="3.5" ry="5.5" fill="url(#flameG)" />
          <ellipse cx="71.5" cy="29" rx="3" ry="5" fill="url(#flameG)" />
        </svg>
      );
    case 'flower_bouquet':
      return (
        <svg viewBox="0 0 120 120" className="w-full h-full p-4" fill="none">
          <path d="M40 54L60 104L80 54H40Z" fill="#1e1e1e" stroke="rgba(139, 92, 246,0.4)" strokeWidth="1.5" />
          <path d="M51 74H69" stroke="#8B5CF6" strokeWidth="4" strokeLinecap="round" />
          <circle cx="44" cy="44" r="13" fill="#E11D48" />
          <circle cx="76" cy="44" r="13" fill="#8B5CF6" />
          <circle cx="60" cy="34" r="15" fill="#FF3030" />
          <circle cx="60" cy="49" r="11" fill="#FB923C" />
          <circle cx="60" cy="34" r="5" fill="#FFE4B5" />
          <circle cx="44" cy="44" r="4" fill="#FECDD3" />
          <circle cx="76" cy="44" r="4" fill="#FED7AA" />
        </svg>
      );
    case 'blue_diamond':
      return (
        <svg viewBox="0 0 120 120" className="w-full h-full p-4" fill="none">
          <defs>
            <linearGradient id="bdMain" x1="25" y1="22" x2="95" y2="100" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#93E5FF" />
              <stop offset="45%" stopColor="#3B9EFF" />
              <stop offset="100%" stopColor="#0C4A9E" />
            </linearGradient>
          </defs>
          <polygon points="36,26 84,26 102,48 60,100 18,48" fill="url(#bdMain)" stroke="#BAE6FD" strokeWidth="1.2" />
          <polygon points="36,26 60,48 18,48" fill="#E0F2FE" fillOpacity="0.4" />
          <polygon points="84,26 102,48 60,48" fill="#1D4ED8" fillOpacity="0.35" />
          <polygon points="44,48 76,48 60,100" fill="#7DD3FC" fillOpacity="0.35" />
          <line x1="18" y1="48" x2="102" y2="48" stroke="#E0F2FE" strokeOpacity="0.6" />
        </svg>
      );
    case 'celebration_bottle':
      return (
        <svg viewBox="0 0 120 120" className="w-full h-full p-4" fill="none">
          <defs>
            <linearGradient id="btBody" x1="35" y1="40" x2="85" y2="102" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#3a2614" />
              <stop offset="100%" stopColor="#140d07" />
            </linearGradient>
            <linearGradient id="btFoil" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFD27D" />
              <stop offset="100%" stopColor="#8B5CF6" />
            </linearGradient>
          </defs>
          <rect x="52" y="18" width="16" height="24" rx="3" fill="url(#btFoil)" />
          <path d="M52 42L38 60V96C38 100 41 103 45 103H75C79 103 82 100 82 96V60L68 42H52Z" fill="url(#btBody)" stroke="rgba(255,169,64,0.45)" strokeWidth="1.5" />
          <rect x="44" y="68" width="32" height="20" rx="3" fill="url(#btFoil)" />
          <circle cx="60" cy="78" r="5" fill="#140d07" />
        </svg>
      );
    default:
      // chill_flame_crown
      return (
        <svg viewBox="0 0 120 120" className="w-full h-full p-4" fill="none">
          <defs>
            <linearGradient id="crGrad" x1="20" y1="90" x2="100" y2="20" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FF3030" />
              <stop offset="50%" stopColor="#8B5CF6" />
              <stop offset="100%" stopColor="#FFD166" />
            </linearGradient>
          </defs>
          <path d="M22 86L16 42L42 58L60 22L78 58L104 42L98 86H22Z" fill="url(#crGrad)" stroke="#FFE5B4" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="22" y="86" width="76" height="12" rx="4" fill="#1b1411" stroke="rgba(255,169,64,0.55)" />
          <circle cx="60" cy="68" r="6" fill="#FFF3E0" />
          <circle cx="40" cy="72" r="4" fill="#FFDFB0" />
          <circle cx="80" cy="72" r="4" fill="#FFDFB0" />
        </svg>
      );
  }
}

export function GiftVisual({ imageKey, imageUrl, name, className = '' }: GiftVisualProps) {
  const [failed, setFailed] = useState(false);
  const url = safeUrl(imageUrl) || GIFT_IMAGE_URLS[imageKey];

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (url && !failed) {
    return (
      <div className={`relative overflow-hidden bg-[#0b1128] ${className}`}>
        <img
          src={url}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-gradient-to-b from-[#171210] to-[#0b1128] flex items-center justify-center ${className}`}>
      <SvgCollectible imageKey={imageKey} />
    </div>
  );
}
