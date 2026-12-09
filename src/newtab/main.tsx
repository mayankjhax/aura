import React from "react";
import ReactDOM from "react-dom/client";
import { NewTabApp } from "./NewTabApp";
import "../styles/main.css";

const rootElement = document.getElementById("root");
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <NewTabApp />
    </React.StrictMode>
  );
}
