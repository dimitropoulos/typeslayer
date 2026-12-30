import type { Role } from "../shared/api";

export const ROLE_TEXTS: Record<Role, { title: string; description: string }> =
  {
    viewer: { title: "Viewer", description: "can see everything." },
    owner: {
      title: "Owner",
      description: "can also add and remove people, and handle feedback.",
    },
  };
