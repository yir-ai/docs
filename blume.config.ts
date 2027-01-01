import { defineConfig } from "blume";
import { script } from "blume/analytics";
import { openapi } from "blume/reference";
import { filesystem } from "blume/sources";

// Pages moved in the 2026-10 navigation restructure. Old URLs stay reachable
// for inbound links from yir.ai pages and search engines.
const movedPages: Record<string, string> = {
  "guides/clients": "integrations/sdk",
  "guides/vercel-ai-sdk": "integrations/vercel-ai-sdk",
  "guides/openai-compatibility": "integrations/openai-compatibility",
  "guides/models": "models",
  "guides/music-generation": "guides/audio-generation",
  "guides/official-api-differences": "models/official-api-differences",
  "guides/webhooks": "production/webhooks",
  "guides/production-integration": "production/checklist",
  "support/error-codes": "production/error-codes",
  "support/troubleshooting": "production/troubleshooting",
  "console/api-keys": "console#api-keys",
  "console/routing": "console#routing-profiles",
  "console/playground": "console#playground",
  "console/logs": "console#logs",
  "console/alerts": "console#alerts",
  "console/webhooks": "production/webhooks#endpoints-and-delivery-history",
  "models/gpt-image-2": "models/openai/gpt-image-2",
  "models/gpt-image-2-5": "models/openai/gpt-image-2-5-flare",
  "models/nanoapi/genjutsu-1-0": "models/higgsfield/genjutsu/motion-transfer",
  "models/higgsfield/genjutsu-1-0-object-swap": "models/higgsfield/genjutsu/object-swap",
  "models/higgsfield/genjutsu-lite-1-0": "models/higgsfield/genjutsu-light/object-swap",
  "models/higgsfield/genjutsu-1-0-motion-transfer": "models/higgsfield/genjutsu/motion-transfer",
  "models/higgsfield/genjutsu-light-1-0-object-swap": "models/higgsfield/genjutsu-light/object-swap",
  "reference/music/submit-music-generation": "reference/audio/submit-music-generation",
  // Retired models send readers to their successors.
};

// Crisp chat bubble on every docs page, tagged so support can tell docs
// questions apart. The client router swaps <body> on navigation, so the
// widget is carried into the incoming document to stay visible.
// First-touch attribution and Rybbit pageviews, mirroring yir-web/lib/signup-source.ts
// and yir-web/lib/rybbit.ts: production host only, writes the yir_src cookie once on the
// first docs landing (browsers ignore script overwrites of an existing HttpOnly yir_src
// set by the main site), forwards only utm_* query params, keeps origin-only referrer on
// the first view, and normalizes non-slug paths (such as 404s with pasted tokens) to
// /:other. Prefers the same-origin /x-e/track relay and falls back to events.sungerine.com
// so deploys stay lossless before Nginx CSP rolls out.
const rybbitPageviews = `if (!window.__yirDocsPageviews) {
  window.__yirDocsPageviews = true;
  const clean = (value, limit) => (value || "").replace(/[\\u0000-\\u001f\\u007f]/g, "").trim().slice(0, limit).trim();
  const safeDocsPath = () => {
    const path = location.pathname.replace(/\\/+$/, "");
    return /^(\\/zh)?\\/docs(\\/[a-z0-9-]{1,64})*$/.test(path) ? path : "/:other";
  };
  const utmQuery = () => {
    const out = new URLSearchParams();
    for (const [key, value] of new URLSearchParams(location.search)) {
      if (/^utm_(?:source|medium|campaign|term|content)$/.test(key) && !out.has(key)) {
        const text = clean(value, 100);
        if (text) out.set(key, text);
      }
    }
    const query = out.toString();
    return query ? "?" + query : "";
  };
  try {
    if (location.hostname === "yir.ai" && !document.cookie.split("; ").some((part) => part.startsWith("yir_src="))) {
      const search = new URLSearchParams(location.search);
      const source = new URLSearchParams();
      for (const key of ["utm_source", "utm_medium", "utm_campaign"]) {
        const value = clean(search.get(key), 100);
        if (value) source.set(key, value);
      }
      try {
        if (document.referrer) {
          const parsed = new URL(document.referrer);
          if ((parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.host !== location.host && parsed.hostname !== "yir.ai" && !parsed.hostname.endsWith(".yir.ai")) {
            const origin = clean(parsed.origin, 255);
            if (origin) source.set("referrer_origin", origin);
          }
        }
      } catch {}
      source.set("landing_path", clean(safeDocsPath(), 255));
      source.set("first_seen_at", String(Math.floor(Date.now() / 1000)));
      const secure = location.protocol === "https:" ? "; Secure" : "";
      document.cookie = "yir_src=" + encodeURIComponent(source.toString()) + "; Path=/; Max-Age=5184000; SameSite=Lax" + secure;
    }
  } catch {}
  let first = true;
  const send = () => {
    try {
      if (location.hostname !== "yir.ai" || window.__RYBBIT_OPTOUT__) return;
      if (navigator.doNotTrack === "1" || localStorage.getItem("disable-rybbit") !== null) return;
      const pathname = safeDocsPath();
      const querystring = utmQuery();
      let referrer = "";
      if (first) { try { referrer = document.referrer ? new URL(document.referrer).origin : ""; } catch {} }
      first = false;
      const body = JSON.stringify({ site_id: "640b101100ba", hostname: "yir.ai", pathname, querystring, type: "pageview", referrer,
        screenWidth: screen.width, screenHeight: screen.height, language: navigator.language });
      const opts = { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", referrerPolicy: "no-referrer", keepalive: true, body };
      fetch("/x-e/track", { ...opts, mode: "same-origin" }).catch(() => {
        fetch("https://events.sungerine.com/api/track", { ...opts, mode: "cors" }).catch(() => {});
      });
    } catch {}
  };
  send();
  document.addEventListener("astro:after-swap", send);
}`;

const crispChat = `if (!window.$crisp) {
  window.$crisp = [];
  window.CRISP_WEBSITE_ID = "85410c3f-bc07-428b-99d1-d5bfe5062bd9";
  window.CRISP_RUNTIME_CONFIG = { locale: location.pathname.startsWith("/zh/") ? "zh" : "en" };
  $crisp.push(["set", "session:segments", [["yir", "docs"]]]);
  $crisp.push(["set", "session:data", [[["product", "yir"], ["intent", "support"], ["entry_point", "docs"]]]]);
  document.addEventListener("astro:before-swap", (event) => {
    const widget = document.querySelector(".crisp-client");
    if (widget) event.newDocument.body.appendChild(widget);
  });
  const loader = document.createElement("script");
  loader.src = "https://client.crisp.chat/l.js";
  loader.async = true;
  document.head.appendChild(loader);
}`;

// On yir.ai the docs share an origin with the site, so every "home" link
// (header tab, logo, 404 page) points at "/" or "/zh". Locally the docs run
// alone on :40084; send those paths to the web dev server on :38084, mirroring
// how yir-web redirects /docs to this port. Dev server only.
const devSiteHome = {
  name: "yir-dev-site-home",
  hooks: {
    "astro:server:setup": ({ server }) => {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split(/[?#]/u)[0].replace(/\/$/u, "") ?? "";
        if (path !== "" && path !== "/zh") return next();
        res.statusCode = 302;
        res.setHeader("Location", `http://localhost:38084${path || "/"}`);
        res.end();
      });
    },
  },
} satisfies NonNullable<Parameters<typeof defineConfig>[0]["integrations"]>[number];

export default defineConfig({
  integrations: [devSiteHome],
  title: "Yir Docs",
  description:
    "Build reliable asynchronous image, video, audio, and 3D generation workflows with Yir.",
  logo: { image: "/logo.svg", text: "", href: "/" },
  content: {
    sources: [filesystem({ root: "docs", prefix: "docs" })],
  },
  redirects: Object.entries(movedPages).flatMap(([from, to]) =>
    ["/docs", "/zh/docs"].map((prefix) => ({
      from: `${prefix}/${from}`,
      to: `${prefix}/${to}`,
      status: 301 as const,
    })),
  ),
  deployment: {
    site: "https://yir.ai",
  },
  theme: {
    // Yir ink (DESIGN.md rate-card-ink); card icons and hover borders use it.
    accent: { light: "#171614", dark: "#f6f3ec" },
    action: "#2f6f43",
    // Follow the OS preference by default like yir.ai and the Console; once toggled,
    // persist the manual choice and sync through the shared yir-theme cookie.
    mode: "system",
    toggle: true,
    radius: "lg",
    fonts: {
      body: "inter",
      display: "inter",
      mono: "jetbrains-mono",
    },
  },
  navigation: {
    repo: true,
    sidebar: { display: "flat" },
    // Docs ship under yir.ai/docs; the logo leads to the yir.ai home (localized to /zh).
    tabs: [
      { label: { en: "Docs", zh: "文档" }, path: "/docs" },
      { label: { en: "API Reference", zh: "API 参考" }, path: "/docs/reference" },
      { label: { en: "Console", zh: "控制台" }, path: "/console", href: "/console" },
    ],
  },
  github: { owner: "yir-ai", repo: "docs", branch: "main" },
  analytics: [script({ content: crispChat }), script({ content: rybbitPageviews })],
  feedback: false,
  export: false,
  search: {
    indexing: {
      includeCodeBlocks: true,
      includeHiddenPages: true,
    },
  },
  ai: {
    assistant: { enabled: false },
    openInChat: false,
  },
  agents: {
    api: false,
    catalog: false,
    llmsTxt: true,
    mcp: { enabled: false },
    skillMd: false,
    webmcp: false,
  },
  i18n: {
    defaultLocale: "en",
    fallbackLocale: "en",
    hideDefaultLocalePrefix: true,
    parser: "dir",
    locales: [
      { code: "en", label: "English" },
      {
        code: "zh",
        label: "简体中文",
        style:
          "Simplified Chinese for software developers; concise and precise.",
      },
    ],
  },
  // Chinese reference first: generated from the English spec by
  // scripts/localize-openapi.mjs and openapi/i18n/zh.json.
  reference: [openapi({
    spec: "openapi/gateway-openapi.reference.zh.json",
    route: "/zh/docs/reference",
    codeSamples: ["curl", "js", "python"],
    playground: false,
  }), openapi({
    spec: "openapi/gateway-openapi.reference.json",
    route: "/docs/reference",
    codeSamples: ["curl", "js", "python"],
    playground: false,
  })],
});
