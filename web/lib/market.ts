export type Modality = "image" | "video";

export type Listing = {
  id: string;
  name: string;
  model: string;
  modality: Modality;
  priceTokens: number;
  /** ProductVault product id already listed on signet. */
  productId: number;
  /** Mock generator. Seedance 2.5 is the video model used in this demo. */
  generator: "lumen" | "seedance-2.5";
};

export const LISTINGS: readonly Listing[] = [
  {
    id: "lumen-still",
    name: "Lumen Still",
    model: "lumen-still",
    modality: "image",
    priceTokens: 2_000,
    productId: 1,
    generator: "lumen",
  },
  {
    id: "seedance-2.5",
    name: "Seedance 2.5",
    model: "seedance-2.5",
    modality: "video",
    priceTokens: 8_000,
    productId: 2,
    generator: "seedance-2.5",
  },
  {
    id: "seedance-2.5-ultra",
    name: "Seedance 2.5 Ultra",
    model: "seedance-2.5-ultra",
    modality: "video",
    priceTokens: 50_000,
    productId: 3,
    generator: "seedance-2.5",
  },
];

export function listingsFor(modality: Modality): Listing[] {
  return LISTINGS.filter((listing) => listing.modality === modality).sort((a, b) => a.priceTokens - b.priceTokens);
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
