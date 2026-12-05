import { readdirSync } from "node:fs";
import path from "node:path";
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

const MOCK_DIR = path.join(process.cwd(), "public", "mock");

function mockUrls(): string[] {
  try {
    return readdirSync(MOCK_DIR)
      .filter((name) => /\.(jpe?g|png|webp)$/i.test(name))
      .sort()
      .map((name) => `/mock/${name}`);
  } catch {
    return [];
  }
}

function pickFrame(_prompt: string, salt = 0): string {
  const files = mockUrls();
  if (files.length === 0) return "/mock/frame-1.jpg";
  const index = Math.floor(Math.random() * files.length + salt) % files.length;
  return files[index]!;
}

/** Still image: randomly pick one local mock photo. */
export function mockStill(listing: Listing, prompt: string): Generated {
  return {
    modality: "image",
    provider: listing.name,
    model: listing.model,
    mock: true,
    prompt,
    durationMs: 0,
    frames: [pickFrame(`${prompt}:${listing.id}:${Date.now()}`)],
  };
}

/** Video mock: a short slideshow of local mock photos. */
export function mockVideo(listing: Listing, prompt: string): Generated {
  const total = listing.id.endsWith("ultra") ? 6 : 4;
  const frames = Array.from({ length: total }, (_, index) => pickFrame(`${prompt}:${listing.id}:${Date.now()}`, index + 1));
  return {
    modality: "video",
    provider: listing.name,
    model: listing.model,
    mock: true,
    prompt,
    durationMs: 900,
    frames,
  };
}

export function renderListing(listing: Listing, prompt: string): Generated {
  return listing.generator === "video" ? mockVideo(listing, prompt) : mockStill(listing, prompt);
}
