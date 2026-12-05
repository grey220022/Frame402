export type Modality = "image" | "video";

export type Listing = {
  id: string;
  name: string;
  model: string;
  modality: Modality;
  priceTokens: number;
  /** ProductVault product id already listed on signet. */
  productId: number;
  /** Mock generator family. */
  generator: "still" | "video";
};

export const LISTINGS: readonly Listing[] = [
  {
    id: "ember-still",
    name: "Ember Still",
    model: "ember-still",
    modality: "image",
    priceTokens: 1_500,
    productId: 1,
    generator: "still",
  },
  {
    id: "lumen-still",
    name: "Lumen Still",
    model: "lumen-still",
    modality: "image",
    priceTokens: 2_000,
    productId: 2,
    generator: "still",
  },
  {
    id: "atelier-print",
    name: "Atelier Print",
    model: "atelier-print",
    modality: "image",
    priceTokens: 3_500,
    productId: 3,
    generator: "still",
  },
  {
    id: "papergrain",
    name: "Papergrain",
    model: "papergrain",
    modality: "image",
    priceTokens: 5_000,
    productId: 4,
    generator: "still",
  },
  {
    id: "inkfield",
    name: "Inkfield",
    model: "inkfield",
    modality: "image",
    priceTokens: 7_000,
    productId: 5,
    generator: "still",
  },
  {
    id: "platinum-still",
    name: "Platinum Still",
    model: "platinum-still",
    modality: "image",
    priceTokens: 40_000,
    productId: 6,
    generator: "still",
  },
  {
    id: "clipforge",
    name: "Clipforge",
    model: "clipforge",
    modality: "video",
    priceTokens: 6_500,
    productId: 7,
    generator: "video",
  },
  {
    id: "seedance-2.5",
    name: "Seedance 2.5",
    model: "seedance-2.5",
    modality: "video",
    priceTokens: 8_000,
    productId: 8,
    generator: "video",
  },
  {
    id: "framecut",
    name: "Framecut",
    model: "framecut",
    modality: "video",
    priceTokens: 12_000,
    productId: 9,
    generator: "video",
  },
  {
    id: "seedance-2.5-ultra",
    name: "Seedance 2.5 Ultra",
    model: "seedance-2.5-ultra",
    modality: "video",
    priceTokens: 50_000,
    productId: 10,
    generator: "video",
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
