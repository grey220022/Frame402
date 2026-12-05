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
    slug: "agent1",
    name: "agent1",
    blurb: "Tight ceilings. Good for cheap stills.",
  },
  {
    id: 2,
    slug: "agent2",
    name: "agent2",
    blurb: "The demo workhorse. Room for video buys.",
  },
  {
    id: 3,
    slug: "agent3",
    name: "agent3",
    blurb: "Smaller purse. Refuses most premium quotes.",
  },
];

export function agentById(id: number): AgentProfile | undefined {
  return AGENTS.find((agent) => agent.id === id);
}

export function agentBySlug(slug: string): AgentProfile | undefined {
  return AGENTS.find((agent) => agent.slug === slug);
}
