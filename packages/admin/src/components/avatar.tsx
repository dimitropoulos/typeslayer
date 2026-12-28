import { Avatar } from "@mui/material";
import type { Me } from "../../shared/api";

const BACKGROUNDS = ["#9F1E1E", "#8a5a00", "#5b4fc0", "#2c7a41", "#22668f"];

const backgroundOf = (email: string) => {
  const sum = [...email].reduce((total, c) => total + c.charCodeAt(0), 0);
  return BACKGROUNDS[sum % BACKGROUNDS.length];
};

const initialsOf = ({ name, email }: Pick<Me, "name" | "email">) => {
  const words = name.split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1 ? [words[0], words[words.length - 1]] : [name || email];
  return letters.map(word => [...word][0]?.toUpperCase()).join("");
};

export const PersonAvatar = ({
  person,
  size = 36,
}: {
  person: Pick<Me, "name" | "email" | "picture">;
  size?: number;
}) => (
  <Avatar
    src={person.picture || undefined}
    alt=""
    sx={{
      width: size,
      height: size,
      fontSize: size * 0.42,
      fontWeight: 600,
      color: "common.white",
      backgroundColor: backgroundOf(person.email),
    }}
  >
    {initialsOf(person)}
  </Avatar>
);
