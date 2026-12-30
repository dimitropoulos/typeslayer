import { Link } from "@mui/material";
import { createContext, type ReactNode, useContext } from "react";

/** What works differently in the app and on the website */
export interface Platform {
  /** For what a link to another website needs in addition to its address */
  externalLinkProps: (url: string) => Record<string, unknown>;
  /** The address of what the app has at this path */
  appHref: (path: string) => string;
}

const PlatformContext = createContext<Platform>({
  externalLinkProps: () => ({}),
  appHref: path => path,
});

export const PlatformProvider = PlatformContext.Provider;

export const ExternalLink = ({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) => {
  const { externalLinkProps } = useContext(PlatformContext);
  return (
    <Link href={href} {...externalLinkProps(href)}>
      {children}
    </Link>
  );
};

/** To one of the app's pages, for example `/treemap` */
export const AppLink = ({
  to,
  children,
}: {
  to: string;
  children: ReactNode;
}) => {
  const { appHref } = useContext(PlatformContext);
  return <Link href={appHref(to)}>{children}</Link>;
};

export const DocLink = ({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) => <Link href={`/docs/${id}`}>{children}</Link>;
