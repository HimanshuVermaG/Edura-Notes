import crypto from 'crypto';

// Same crawler list as the client's vercel.json prerender rewrite.
export const CRAWLER_UA = /(facebookexternalhit|Facebot|Twitterbot|Slackbot|LinkedInBot|WhatsApp|TelegramBot|Discordbot|Googlebot|bingbot|DuckDuckBot|Baiduspider|YandexBot|Applebot|redditbot|Pinterest|SkypeUriPreview|vkShare|bot|crawler|spider)/i;

export const dayKey = (date = new Date()) => date.toISOString().slice(0, 10);

// Signed-in viewers count by account. Guests count by a hash of IP + browser that
// is salted with the day, so the same guest can't be linked across days.
export function viewerKey({ userId, ip, userAgent, day, secret }) {
  if (userId) return `u:${userId}`;
  const hash = crypto.createHash('sha256').update(`${secret}|${day}|${ip || ''}|${userAgent || ''}`).digest('hex');
  return `a:${hash.slice(0, 32)}`;
}

// rows: [{ day, views }] -> exactly n days ending today, oldest first, missing days as 0.
export function lastNDays(rows, n, today = new Date()) {
  const byDay = new Map(rows.map((row) => [row.day, row.views]));
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Array.from({ length: n }, (_, index) => {
    const day = dayKey(new Date(end - (n - 1 - index) * 86400000));
    return { day, views: byDay.get(day) || 0 };
  });
}
