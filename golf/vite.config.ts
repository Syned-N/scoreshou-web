import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const staging = loadEnv(mode, process.cwd(), "VITE_").VITE_STAGE === "staging";
  return {
    plugins: [
      react(),
      // Staging builds: tab title says so, and search engines are told not to index it.
      staging && {
        name: "golfshou-staging-html",
        transformIndexHtml: (html: string) =>
          html
            .replace("<title>GolfShou</title>", "<title>GolfShou (staging)</title>")
            .replace("</head>", '    <meta name="robots" content="noindex, nofollow" />\n  </head>'),
      },
    ],
    test: { environment: "node" },
  } as any;
});
