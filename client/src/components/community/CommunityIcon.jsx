import { Hash, Code, Palette, BookOpen, Gamepad2, Heart, Sparkles, Compass, Briefcase, Music, Tv, Camera, Coffee, Globe, Flame } from 'lucide-react';

// The icons an admin can pick for a space (the admin picker lists these keys).
// Named imports keep the rest of the icon library out of the main script.
export const COMMUNITY_ICONS = { Hash, Code, Palette, BookOpen, Gamepad2, Heart, Sparkles, Compass, Briefcase, Music, Tv, Camera, Coffee, Globe, Flame };

// A space's stored color (an old gradient name) as the solid fill of its icon tile.
const SPACE_COLORS = {
  'from-indigo-600 to-purple-600': '#1e40af',
  'from-amber-500 to-orange-600': '#b45309',
  'from-violet-500 to-indigo-600': '#4338ca',
  'from-emerald-500 to-teal-600': '#0f766e',
  'from-slate-700 to-slate-900': '#334155',
};
export const spaceColor = (color) => SPACE_COLORS[color] || '#1e40af';

export default function CommunityIcon({ name, size = 24, className = "" }) {
  // Unknown names fall back to Hash
  const IconComponent = COMMUNITY_ICONS[name] || Hash;
  return <IconComponent size={size} className={className} />;
}
