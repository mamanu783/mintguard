import "@rainbow-me/rainbowkit/styles.css";
import "@fontsource-variable/plus-jakarta-sans/wght.css";
import "@fontsource-variable/playfair-display/wght.css";
import "@fontsource-variable/playfair-display/wght-italic.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./ui/theme.css";

import { RainbowKitProvider, lightTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { createRoot } from "react-dom/client";
import { WagmiProvider } from "wagmi";

import { App } from "./app/App.js";
import { config } from "./wagmi.js";

const queryClient = new QueryClient();

/** The wallet button and modal in the app's own ink and type, so the third-party button isn't the loudest thing on the page. */
const walletTheme = lightTheme({ accentColor: "#1f1f1e", accentColorForeground: "#ffffff", borderRadius: "medium", fontStack: "system" });
walletTheme.fonts.body = '"Plus Jakarta Sans Variable", ui-sans-serif, system-ui, sans-serif';

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element #root not found");
}

createRoot(container).render(
  <React.StrictMode>
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider theme={walletTheme}>
          <App />
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </React.StrictMode>,
);
