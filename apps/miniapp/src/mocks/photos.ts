/**
 * Offline placeholder "photos" for mocks: small SVG data URIs with a car
 * silhouette, so dev and tests never hit the network.
 */
export function carPhoto(hue: number, angle: 'side' | 'front' | 'interior' = 'side'): string {
  const bg = `hsl(${hue} 35% 78%)`;
  const body = `hsl(${hue} 55% 38%)`;
  const shapes =
    angle === 'interior'
      ? `<rect x="40" y="70" width="240" height="90" rx="14" fill="${body}" opacity=".8"/>
         <circle cx="110" cy="110" r="32" fill="none" stroke="#222" stroke-width="10"/>
         <rect x="190" y="90" width="60" height="40" rx="6" fill="#333"/>`
      : angle === 'front'
        ? `<rect x="70" y="80" width="180" height="70" rx="18" fill="${body}"/>
           <rect x="95" y="55" width="130" height="40" rx="12" fill="${body}"/>
           <rect x="105" y="62" width="110" height="26" rx="6" fill="#cfe3f0"/>
           <circle cx="95" cy="115" r="12" fill="#ffe9a8"/><circle cx="225" cy="115" r="12" fill="#ffe9a8"/>
           <rect x="75" y="150" width="30" height="22" rx="4" fill="#222"/><rect x="215" y="150" width="30" height="22" rx="4" fill="#222"/>`
        : `<path d="M40 130 L60 95 Q70 80 95 78 L200 78 Q220 78 235 95 L265 115 Q285 118 285 135 L285 150 L40 150 Z" fill="${body}"/>
           <path d="M80 95 L98 84 L150 84 L150 105 L75 105 Z" fill="#cfe3f0"/>
           <path d="M160 84 L205 84 L228 105 L160 105 Z" fill="#cfe3f0"/>
           <circle cx="95" cy="150" r="22" fill="#222"/><circle cx="95" cy="150" r="9" fill="#999"/>
           <circle cx="235" cy="150" r="22" fill="#222"/><circle cx="235" cy="150" r="9" fill="#999"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" fill="${bg}"/>${shapes}<rect y="172" width="320" height="28" fill="hsl(${hue} 15% 55%)"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function carGallery(hue: number): string[] {
  return [carPhoto(hue, 'side'), carPhoto(hue, 'front'), carPhoto(hue, 'interior')];
}
