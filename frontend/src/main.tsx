import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { syncThemeOnBoot } from "./store/ui";
import "./index.css";

// index.html's pre-paint script already set [data-theme]; sync the store to it.
syncThemeOnBoot();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
