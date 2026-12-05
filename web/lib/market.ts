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
    id: "provider1",
    name: "provider1",
    model: "provider1",
    modality: "image",
    priceTokens: 1_500,
    productId: 1,
    generator: "still",
  },
  {
    id: "provider2",
    name: "provider2",
    model: "provider2",
    modality: "image",
    priceTokens: 2_000,
    productId: 2,
    generator: "still",
  },
  {
    id: "provider3",
    name: "provider3",
    model: "provider3",
    modality: "image",
    priceTokens: 3_500,
    productId: 3,
    generator: "still",
  },
  {
    id: "provider4",
    name: "provider4",
    model: "provider4",
    modality: "image",
    priceTokens: 5_000,
    productId: 4,
    generator: "still",
  },
  {
    id: "provider5",
    name: "provider5",
    model: "provider5",
    modality: "image",
    priceTokens: 7_000,
    productId: 5,
    generator: "still",
  },
  {
    id: "provider6",
    name: "provider6",
    model: "provider6",
    modality: "image",
    priceTokens: 40_000,
    productId: 6,
    generator: "still",
  },
  {
    id: "provider7",
    name: "provider7",
    model: "provider7",
    modality: "video",
    priceTokens: 6_500,
    productId: 7,
    generator: "video",
  },
  {
    id: "provider8",
    name: "provider8",
    model: "provider8",
    modality: "video",
    priceTokens: 8_000,
    productId: 8,
    generator: "video",
  },
  {
    id: "provider9",
    name: "provider9",
    model: "provider9",
    modality: "video",
    priceTokens: 12_000,
    productId: 9,
    generator: "video",
  },
  {
    id: "provider10",
    name: "provider10",
    model: "provider10",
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
