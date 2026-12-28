import { Button, Link as MuiLink, ListItemButton } from "@mui/material";
import { createLink } from "@tanstack/react-router";

export const TextLink = createLink(MuiLink);
export const ButtonLink = createLink(Button);
export const ListItemLink = createLink(ListItemButton);
