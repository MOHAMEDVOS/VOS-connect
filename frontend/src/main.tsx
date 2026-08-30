import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { syncThemeOnBoot } from "./store/ui";
import "./index.css";

// The pre-paint script in index.html already stamped [data-theme]; this just
// reconciles the in-memory store with what is actually on <html>.
syncThemeOnBoot();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
