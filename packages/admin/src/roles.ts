import type { Role } from "../shared/api";

export const ROLE_TEXTS: Record<Role, { title: string; description: string }> =
  {
    viewer: { title: "viewer", description: "can see everything." },
    owner: {
      title: "owner",
      description: "can also add and remove people, and handle feedback.",
    },
  };
