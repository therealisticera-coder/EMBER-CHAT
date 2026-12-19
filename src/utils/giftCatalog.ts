import type { GiftCategory, GiftRarity } from '../types';

export interface DefaultGiftDefinition {
  id: string;
  name: string;
  category: GiftCategory;
  description: string;
  price: number;
  imageKey: string;
  rarity: GiftRarity;
  isPremiumOnly: boolean;
}

export const HERO_BANNER_URL = '/src/assets/images/ember_hero_banner_1797675769068.jpg';

export const GIFT_IMAGE_URLS: Record<string, string> = {
  heart_ribbon: '/src/assets/images/gift_heart_ribbon_1797675769503.jpg',
  rocket: '/src/assets/images/gift_rocket_1797675769982.jpg',
  diamond_ring: '/src/assets/images/gift_diamond_ring_1797675769826.jpg',
  trophy: '/src/assets/images/gift_trophy_1797675770698.jpg',
  teddy_bear: '/src/assets/images/gift_teddy_bear_1797675771376.jpg',
};

export const DEFAULT_GIFT_CATALOG: DefaultGiftDefinition[] = [
  {
    id: 'heart_ribbon',
    name: 'Heart with Ribbon',
    category: 'classic',
    description: 'Faceted ruby crystal heart tied in a glowing ember silk ribbon.',
    price: 50,
    imageKey: 'heart_ribbon',
    rarity: 'common',
    isPremiumOnly: false,
  },
  {
    id: 'teddy_bear',
    name: 'Teddy Bear',
    category: 'classic',
    description: 'Caramel velvet collectible bear holding a radiant star crystal.',
    price: 75,
    imageKey: 'teddy_bear',
    rarity: 'common',
    isPremiumOnly: false,
  },
  {
    id: 'gift_box',
    name: 'Gift Box',
    category: 'classic',
    description: 'Matte obsidian keepsake box sealed with fiery orange satin.',
    price: 25,
    imageKey: 'gift_box',
    rarity: 'common',
    isPremiumOnly: false,
  },
  {
    id: 'red_rose',
    name: 'Red Rose',
    category: 'classic',
    description: 'Crimson velvet rose touched with warm molten edge light.',
    price: 40,
    imageKey: 'red_rose',
    rarity: 'common',
    isPremiumOnly: false,
  },
  {
    id: 'birthday_cake',
    name: 'Birthday Cake',
    category: 'classic',
    description: 'Three-tier dark cacao celebration cake with lit amber candles.',
    price: 100,
    imageKey: 'birthday_cake',
    rarity: 'rare',
    isPremiumOnly: false,
  },
  {
    id: 'flower_bouquet',
    name: 'Flower Bouquet',
    category: 'classic',
    description: 'Hand-tied crimson blooms wrapped in sleek obsidian paper.',
    price: 120,
    imageKey: 'flower_bouquet',
    rarity: 'rare',
    isPremiumOnly: false,
  },
  {
    id: 'rocket',
    name: 'Rocket',
    category: 'luxury',
    description: 'Brushed gunmetal miniature rocket powered by crystal ember thrust.',
    price: 250,
    imageKey: 'rocket',
    rarity: 'epic',
    isPremiumOnly: false,
  },
  {
    id: 'trophy',
    name: 'Trophy',
    category: 'luxury',
    description: 'Bronze and gold champion cup bearing the illuminated flame crest.',
    price: 400,
    imageKey: 'trophy',
    rarity: 'epic',
    isPremiumOnly: false,
  },
  {
    id: 'diamond_ring',
    name: 'Diamond Ring',
    category: 'luxury',
    description: 'Platinum solitaire ring with crisp ice-white brilliance.',
    price: 750,
    imageKey: 'diamond_ring',
    rarity: 'legendary',
    isPremiumOnly: false,
  },
  {
    id: 'blue_diamond',
    name: 'Blue Diamond',
    category: 'exclusive',
    description: 'Rare glacial sapphire cut crafted for distinguished profiles.',
    price: 900,
    imageKey: 'blue_diamond',
    rarity: 'legendary',
    isPremiumOnly: true,
  },
  {
    id: 'celebration_bottle',
    name: 'Celebration Bottle',
    category: 'chill_flames',
    description: 'Limited reserve amber bottle crowned with golden foil.',
    price: 300,
    imageKey: 'celebration_bottle',
    rarity: 'epic',
    isPremiumOnly: false,
  },
  {
    id: 'chill_flame_crown',
    name: 'Chill Flame Crown',
    category: 'chill_flames',
    description: 'Signature TEAM EMBER collectible sculpted from smoked glass and fire.',
    price: 1200,
    imageKey: 'chill_flame_crown',
    rarity: 'legendary',
    isPremiumOnly: true,
  },
];

export const CATEGORY_LABELS: Record<'all' | GiftCategory, string> = {
  all: 'All Gifts',
  classic: 'Classic',
  luxury: 'Luxury',
  chill_flames: 'Chill Flames',
  exclusive: 'Exclusive',
};
