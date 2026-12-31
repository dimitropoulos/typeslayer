import { Box, Stack } from "@mui/material";
import { Outlet } from "@tanstack/react-router";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";
import { Header } from "./components/header";
import { StatusBar } from "./components/status-bar";
import { TypeSearchProvider } from "./contexts/type-search-context";

export function App() {
  // F11 is fullscreen for the whole app
  useEffect(() => {
    const onKeyDown = async (event: KeyboardEvent) => {
      if (event.key === "F11") {
        event.preventDefault();
        const window = getCurrentWindow();
        await window.setFullscreen(!(await window.isFullscreen()));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <TypeSearchProvider>
      <Stack sx={{ height: "100vh" }}>
        <Header />
        <Box
          component="main"
          sx={{
            position: "relative",
            flexGrow: 1,
            minHeight: 0,
            overflow: "hidden",
          }}
        >
          <Outlet />
        </Box>
        <StatusBar />
      </Stack>
    </TypeSearchProvider>
  );
}
