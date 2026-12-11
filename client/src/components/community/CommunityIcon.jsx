import { Hash, Code, Palette, BookOpen, Gamepad2, Heart, Sparkles, Compass, Briefcase, Music, Tv, Camera, Coffee, Globe, Flame } from 'lucide-react';

// The icons an admin can pick for a space (the admin picker lists these keys).
// Named imports keep the rest of the icon library out of the main script.
export const COMMUNITY_ICONS = { Hash, Code, Palette, BookOpen, Gamepad2, Heart, Sparkles, Compass, Briefcase, Music, Tv, Camera, Coffee, Globe, Flame };

export default function CommunityIcon({ name, size = 24, className = "" }) {
  // Unknown names fall back to Hash
  const IconComponent = COMMUNITY_ICONS[name] || Hash;
  return <IconComponent size={size} className={className} />;
}
