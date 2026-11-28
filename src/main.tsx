import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { captureFriendInvite } from "./friendInvite";
import "./styles.css";

// Opened from a friend QR / link (?friend=CODE): remember it until the person is signed in.
captureFriendInvite();

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
