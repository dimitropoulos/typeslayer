import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { muiTheme } from "@typeslayer/common";
import { RunProvider } from "./contexts/run-context";
import { ToastProvider } from "./contexts/toast-context";
import { AppRouterProvider } from "./routes";

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // Don't refetch on window focus in desktop app
        refetchOnWindowFocus: false,
        // we're not over the internet so no reason to retry
        retry: 0,
        // Cache data for 5 minutes
        staleTime: 1000 * 60 * 5,
        // Keep data in cache for 10 minutes
        gcTime: 1000 * 60 * 10,
      },
      mutations: {
        // we're not over the internet so no reason to retry
        retry: 0,
      },
    },
  });

/** All of the app, with everything around its pages */
export const AppRoot = ({ queryClient }: { queryClient: QueryClient }) => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider theme={muiTheme}>
      <ToastProvider>
        <CssBaseline />
        <RunProvider>
          <AppRouterProvider />
        </RunProvider>
      </ToastProvider>
    </ThemeProvider>
  </QueryClientProvider>
);
