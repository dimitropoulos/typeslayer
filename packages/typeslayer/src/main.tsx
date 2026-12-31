import "@typeslayer/common/fonts.css";
import ReactDOM from "react-dom/client";
import { AppRoot, createQueryClient } from "./app-root";

const root = document.getElementById("root");
if (!root) {
  throw new Error("Root element not found");
}

ReactDOM.createRoot(root).render(<AppRoot queryClient={createQueryClient()} />);
