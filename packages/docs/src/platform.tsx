import { Link } from "@mui/material";
import { createContext, type ReactNode, useContext } from "react";

/** What works differently in the app and on the website */
export interface Platform {
  /** For what a link to another website needs in addition to its address */
  externalLinkProps: (url: string) => Record<string, unknown>;
  /** The address of what the app has at this path */
  appHref: (path: string) => string;
  /** The app has it behind "send feedback", so only the website has it here */
  feedbackForm?: ReactNode;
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
}) => (
  // the first one is what `/docs` shows
  <Link href={id === "start" ? "/docs" : `/docs/${id}`}>{children}</Link>
);

/** Only where that page is, so in the app */
export const OpenPage = ({ to }: { to: string }) => {
  const { appHref } = useContext(PlatformContext);
  return appHref(to) === to ? <Link href={to}>open it</Link> : null;
};

export const useFeedbackForm = () => useContext(PlatformContext).feedbackForm;
