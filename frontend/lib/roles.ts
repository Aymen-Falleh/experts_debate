export const MODERATOR = "moderator";

/** The cast: how each expert is named, what they look for, and their icon (24x24 stroke paths). */
export const ROLES: Record<string, { label: string; name: string; trait: string; accent: string; looksFor: string; icon: string[] }> = {
  marketing: {
    label: "Marketing", name: "Maya", trait: "Sells the dream", accent: "#ff8f7a",
    looksFor: "Who wants this, and how will they hear about it?",
    icon: ["M4 10v4l11 5V5L4 10Z", "M4 14l2 6h3l-1.5-4.5", "M18.5 9.5a4 4 0 0 1 0 5"],
  },
  sales: {
    label: "Sales", name: "Marcus", trait: "Follows the money", accent: "#ffc565",
    looksFor: "Will anyone pay, how much, and how soon?",
    icon: ["M12 3h8v8l-9 9-8-8 9-9Z", "M16 8h.01"],
  },
  product: {
    label: "Product", name: "Daniel", trait: "Asks who it is for", accent: "#8fc7ff",
    looksFor: "What is the smallest version worth building?",
    icon: ["M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3Z", "M4 7.5l8 4.5 8-4.5", "M12 12v9"],
  },
  teamlead: {
    label: "Team Lead", name: "Claire", trait: "Counts weeks and people", accent: "#7fe0bb",
    looksFor: "Can a real team deliver this?",
    icon: ["M6 21V4", "M6 4h12l-3 4 3 4H6"],
  },
  engineer: {
    label: "Engineer", name: "Leo", trait: "Worries about what breaks", accent: "#c9a6ff",
    looksFor: "What is the hardest thing to build?",
    icon: ["M8 7l-5 5 5 5", "M16 7l5 5-5 5", "M14 4l-4 16"],
  },
};

export const roleLabel = (agent: string) => (agent === MODERATOR ? "Moderator" : ROLES[agent]?.label ?? agent);

/** First name of the character who plays this role. */
export const castName = (agent: string) => (agent === MODERATOR ? "Vera" : ROLES[agent]?.name ?? agent);
