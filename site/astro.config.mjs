import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://doorline.abdullahrather.com",
  trailingSlash: "always",
  integrations: [
    starlight({
      title: "Doorline Docs",
      logo: { light: "../brand/logo.svg", dark: "../brand/logo-on-dark.svg" },
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/abdullahrather/doorline" }],
      customCss: ["@fontsource-variable/inter", "@fontsource-variable/space-grotesk", "./src/styles/theme.css"],
      components: { Hero: "./src/components/Hero.astro" },
      credits: false,
      head: [
        { tag: "meta", attrs: { property: "og:image", content: "https://doorline.abdullahrather.com/preview.png" } },
        { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" } },
      ],
      sidebar: [
        { label: "Start", items: ["features", "run-locally"] },
        { label: "Running it", items: ["operations", "ai"] },
        { label: "Behind it", items: ["load-testing", "development"] },
      ],
    }),
  ],
});
