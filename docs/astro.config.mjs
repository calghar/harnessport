import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://calghar.github.io",
  base: "/harnessport",
  integrations: [
    starlight({
      title: "harnessport",
      logo: {
        light: "./src/assets/brand/logo.svg",
        dark: "./src/assets/brand/logo-dark.svg",
        replacesTitle: true,
      },
      favicon: "/favicon.svg",
      description:
        "Convert AI coding harness configurations between Claude Code, OpenCode, Cursor, Copilot, Codex CLI, Antigravity CLI and Devin CLI.",
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/calghar/harnessport",
        },
      ],
      customCss: ["./src/styles/brand.css"],
      components: { Footer: "./src/components/Footer.astro" },
      sidebar: [
        { label: "Overview", slug: "overview" },
        {
          label: "Getting started",
          items: [
            { slug: "getting-started/install" },
            { slug: "getting-started/first-conversion" },
            { slug: "getting-started/verify" },
            { slug: "getting-started/check" },
          ],
        },
        {
          label: "Concepts",
          items: [
            { slug: "concepts/canonical-model" },
            { slug: "concepts/fidelity" },
            { slug: "concepts/never-overwrite" },
            { slug: "concepts/permissions" },
            { slug: "concepts/file-scoped-rules" },
          ],
        },
        {
          label: "Guides",
          items: [
            { slug: "guides/claude-to-cursor" },
            { slug: "guides/multi-harness-ci" },
            { slug: "guides/round-trips" },
          ],
        },
        {
          label: "Reference",
          items: [
            { slug: "reference/cli" },
            { slug: "reference/exit-codes" },
            { slug: "reference/support-matrix" },
            { slug: "reference/file-locations" },
            { slug: "reference/hooks-cursor" },
            { slug: "reference/hooks-antigravity" },
            { slug: "reference/hooks-copilot-codex" },
            { slug: "reference/hooks-devin" },
            { slug: "reference/architecture" },
          ],
        },
        { label: "Troubleshooting", slug: "troubleshooting" },
        { label: "Contribution guide", slug: "contribution-guide" },
      ],
    }),
  ],
});
