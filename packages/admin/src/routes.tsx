import {
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  retainSearchParams,
  RouterProvider,
} from "@tanstack/react-router";
import {
  type Audience,
  isAudience,
  isRange,
  isSource,
  isTool,
  type Range,
  readFilters,
  type Source,
  type Tool,
  type VisitFilters,
} from "../shared/api";
import { App } from "./App";
import { EventDetailPage } from "./pages/event-detail";
import { EventsPage, NoEventSelected } from "./pages/events";
import { ExploreAnalyzeTracePage } from "./pages/explore-analyze-trace";
import { ExploreCiPage } from "./pages/explore-ci";
import { ExploreCliPage } from "./pages/explore-cli";
import { ExploreAppStartedPage } from "./pages/explore-app-started";
import { ExploreEcosystemPage } from "./pages/explore-ecosystem";
import { ExploreReleasesPage } from "./pages/explore-releases";
import { ExploreGenerateTracePage } from "./pages/explore-generate-trace";
import { ExploreMcpPage } from "./pages/explore-mcp";
import { ExploreTypeGraphPage } from "./pages/explore-type-graph";
import { FeedbackPage } from "./pages/feedback";
import { NotFoundPage } from "./pages/not-found";
import { OverviewPage } from "./pages/overview";
import { PeoplePage } from "./pages/people";
import { UserPage } from "./pages/user";
import { WebsiteBotsPage } from "./pages/website-bots";
import { WebsiteOverviewPage } from "./pages/website-overview";
import { WebsitePagesPage } from "./pages/website-pages";
import { WebsiteSourcesPage } from "./pages/website-sources";
import { WebsiteViewsPage } from "./pages/website-views";
import { WebsiteVisitorsPage } from "./pages/website-visitors";

const rootRoute = createRootRoute({
  component: App,
  notFoundComponent: NotFoundPage,
  validateSearch: (
    search,
  ): {
    range?: Range;
    source?: Source;
    tool?: Tool;
    audience?: Audience;
  } & VisitFilters => ({
    ...(isRange(search.range) && { range: search.range }),
    ...(isSource(search.source) && { source: search.source }),
    ...(isTool(search.tool) && { tool: search.tool }),
    ...(isAudience(search.audience) && { audience: search.audience }),
    ...readFilters(search),
  }),
  // the range stays the same from page to page
  search: { middlewares: [retainSearchParams<{ range?: Range }>(["range"])] },
});

const getParentRoute = () => rootRoute;

const eventsRoute = createRoute({
  getParentRoute,
  path: "/events/$name",
  component: EventsPage,
});

const routeTree = rootRoute.addChildren([
  createRoute({ getParentRoute, path: "/", component: OverviewPage }),
  createRoute({
    getParentRoute,
    path: "/explore/releases",
    component: ExploreReleasesPage,
  }),
  createRoute({
    getParentRoute,
    path: "/explore/ecosystem",
    component: ExploreEcosystemPage,
  }),
  createRoute({
    getParentRoute,
    path: "/explore/app-started",
    component: ExploreAppStartedPage,
  }),
  createRoute({
    getParentRoute,
    path: "/explore/generate-trace",
    component: ExploreGenerateTracePage,
  }),
  createRoute({
    getParentRoute,
    path: "/explore/analyze-trace",
    component: ExploreAnalyzeTracePage,
  }),
  createRoute({
    getParentRoute,
    path: "/explore/type-graph",
    component: ExploreTypeGraphPage,
  }),
  createRoute({
    getParentRoute,
    path: "/explore/mcp",
    component: ExploreMcpPage,
  }),
  createRoute({
    getParentRoute,
    path: "/explore/cli",
    component: ExploreCliPage,
  }),
  createRoute({
    getParentRoute,
    path: "/explore/ci",
    component: ExploreCiPage,
  }),
  createRoute({
    getParentRoute,
    path: "/website",
    component: WebsiteOverviewPage,
  }),
  createRoute({
    getParentRoute,
    path: "/website/pages",
    component: WebsitePagesPage,
  }),
  createRoute({
    getParentRoute,
    path: "/website/sources",
    component: WebsiteSourcesPage,
  }),
  createRoute({
    getParentRoute,
    path: "/website/visitors",
    component: WebsiteVisitorsPage,
  }),
  createRoute({
    getParentRoute,
    path: "/website/bots",
    component: WebsiteBotsPage,
  }),
  createRoute({
    getParentRoute,
    path: "/website/views",
    component: WebsiteViewsPage,
  }),
  createRoute({ getParentRoute, path: "/feedback", component: FeedbackPage }),
  createRoute({ getParentRoute, path: "/people", component: PeoplePage }),
  createRoute({ getParentRoute, path: "/user", component: UserPage }),
  eventsRoute.addChildren([
    createRoute({
      getParentRoute: () => eventsRoute,
      path: "/",
      component: NoEventSelected,
    }),
    createRoute({
      getParentRoute: () => eventsRoute,
      path: "$id",
      // the statistics used to be here
      beforeLoad: ({ params: { name, id } }) => {
        if (id === "metadata") {
          throw redirect({ to: "/events/$name", params: { name } });
        }
      },
      component: EventDetailPage,
    }),
  ]),
]);

const router = createRouter({ routeTree, scrollRestoration: true });

export const AppRouterProvider = () => <RouterProvider router={router} />;

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
