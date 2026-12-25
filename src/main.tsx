import React from "react"; import ReactDOM from "react-dom/client"; import App from "./App"; import "./styles.css";
import { UiPrefsProvider } from "./lib/uiPrefs";
ReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><UiPrefsProvider><App/></UiPrefsProvider></React.StrictMode>);