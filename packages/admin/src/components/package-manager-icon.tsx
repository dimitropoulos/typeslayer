import { Bun, NPM, PNPM, Yarn } from "../assets/icons";

export const PackageManagerIcon = ({
  packageManager,
}: {
  packageManager: string | null;
}) => {
  switch (packageManager) {
    case "npm":
      return <NPM />;
    case "yarn":
      return <Yarn />;
    case "pnpm":
      return <PNPM />;
    case "bun":
      return <Bun />;
    default:
      return null;
  }
};
