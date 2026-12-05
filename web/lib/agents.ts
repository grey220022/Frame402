export type AgentProfile = {
  id: number;
  slug: string;
  name: string;
  blurb: string;
};

/** Fixed agent roster seeded by the signet deploy script. */
export const AGENTS: readonly AgentProfile[] = [
  {
    id: 1,
    slug: "scout",
    name: "Scout",
    blurb: "Tight ceilings. Good for cheap stills.",
  },
  {
    id: 2,
    slug: "courier",
    name: "Courier",
    blurb: "The demo workhorse. Room for video buys.",
  },
  {
    id: 3,
    slug: "steward",
    name: "Steward",
    blurb: "Smaller purse. Refuses most premium quotes.",
  },
];

export function agentById(id: number): AgentProfile | undefined {
  return AGENTS.find((agent) => agent.id === id);
}

export function agentBySlug(slug: string): AgentProfile | undefined {
  return AGENTS.find((agent) => agent.slug === slug);
}
