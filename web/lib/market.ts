export type Modality = "image" | "video";

export type Listing = {
  id: string;
  name: string;
  model: string;
  modality: Modality;
  priceSats: number;
  /** Mock generator. Seedance 2.5 is the video model used in this demo. */
  generator: "lumen" | "seedance-2.5";
};

export const LISTINGS: readonly Listing[] = [
  {
    id: "lumen-still",
    name: "Lumen Still",
    model: "lumen-still",
    modality: "image",
    priceSats: 2_000,
    generator: "lumen",
  },
  {
    id: "atelier-print",
    name: "Atelier Print",
    model: "atelier-print",
    modality: "image",
    priceSats: 7_000,
    generator: "lumen",
  },
  {
    id: "platinum-still",
    name: "Platinum Still",
    model: "platinum-still",
    modality: "image",
    priceSats: 40_000,
    generator: "lumen",
  },
  {
    id: "seedance-2.5",
    name: "Seedance 2.5",
    model: "seedance-2.5",
    modality: "video",
    priceSats: 8_000,
    generator: "seedance-2.5",
  },
  {
    id: "seedance-2.5-ultra",
    name: "Seedance 2.5 Ultra",
    model: "seedance-2.5-ultra",
    modality: "video",
    priceSats: 50_000,
    generator: "seedance-2.5",
  },
];

export function listingsFor(modality: Modality): Listing[] {
  return LISTINGS.filter((listing) => listing.modality === modality).sort((a, b) => a.priceSats - b.priceSats);
}

/** Cheapest quote for the modality, unless the caller pins a listing. */
export function chooseListing(modality: Modality, listingId?: string): Listing {
  const offers = listingsFor(modality);
  if (listingId) {
    const pinned = offers.find((listing) => listing.id === listingId);
    if (!pinned) {
      throw new Error(`No ${modality} listing "${listingId}"`);
    }
    return pinned;
  }
  const cheapest = offers[0];
  if (!cheapest) throw new Error(`No ${modality} listings`);
  return cheapest;
}
