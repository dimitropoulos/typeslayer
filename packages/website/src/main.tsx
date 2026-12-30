import "@fontsource/roboto/400.css";
import "@fontsource/roboto/700.css";
import "./site.css";
import { createRoot, hydrateRoot } from "react-dom/client";
import { pageAt } from "./pages";
import { Site } from "./site";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element not found");
}

const page = pageAt(window.location.pathname);
const site = <Site page={page} />;

if (root.firstElementChild) {
  hydrateRoot(root, site);
} else {
  // in development nothing is prerendered
  document.title = page.title;
  createRoot(root).render(site);
}
