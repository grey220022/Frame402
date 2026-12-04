import type { Listing } from "./market";

export type Generated = {
  modality: "image" | "video";
  provider: string;
  model: string;
  mock: true;
  prompt: string;
  frames: string[];
  durationMs: number;
};

function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}

function palette(seed: number): [string, string, string, string] {
  const hue = seed % 360;
  return [
    `hsl(${hue} 42% 14%)`,
    `hsl(${(hue + 28) % 360} 70% 62%)`,
    `hsl(${(hue + 180) % 360} 45% 78%)`,
    `hsl(${(hue + 200) % 360} 18% 96%)`,
  ];
}

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function frameSvg(prompt: string, frame: number, total: number, label: string): string {
  const seed = hash(`${prompt}:${frame}`);
  const [ink, accent, mist, paper] = palette(seed);
  const drift = 40 + ((seed >> 3) % 280);
  const bob = 30 + frame * 18;
  const caption = escapeXml(prompt.slice(0, 86) || "untitled");
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540">
  <rect width="960" height="540" fill="${ink}"/>
  <circle cx="${drift}" cy="${160 + bob}" r="${90 + (seed % 40)}" fill="${accent}" opacity="0.9"/>
  <circle cx="${700 - frame * 24}" cy="220" r="140" fill="${mist}" opacity="0.35"/>
  <rect x="72" y="360" width="816" height="110" rx="18" fill="${paper}"/>
  <text x="96" y="408" fill="${ink}" font-family="Georgia, serif" font-size="28">${caption}</text>
  <text x="96" y="444" fill="${ink}" font-family="ui-monospace, monospace" font-size="16" opacity="0.7">${escapeXml(label)} · frame ${frame + 1}/${total} · mock</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Mock Seedance 2.5. Returns a short storyboard instead of calling a model. */
export function mockSeedance(listing: Listing, prompt: string): Generated {
  const total = listing.id.endsWith("ultra") ? 6 : 4;
  return {
    modality: "video",
    provider: listing.name,
    model: "seedance-2.5",
    mock: true,
    prompt,
    durationMs: 900,
    frames: Array.from({ length: total }, (_, index) => frameSvg(prompt, index, total, listing.name)),
  };
}

export function mockStill(listing: Listing, prompt: string): Generated {
  return {
    modality: "image",
    provider: listing.name,
    model: listing.model,
    mock: true,
    prompt,
    durationMs: 0,
    frames: [frameSvg(prompt, 0, 1, listing.name)],
  };
}

export function renderListing(listing: Listing, prompt: string): Generated {
  return listing.generator === "seedance-2.5" ? mockSeedance(listing, prompt) : mockStill(listing, prompt);
}
