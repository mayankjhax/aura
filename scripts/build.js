import { build as viteBuild } from "vite";
import esbuild from "esbuild";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.resolve(rootDir, "dist");

async function buildAll() {
  console.log("⚡ Building Aura Extension...");

  if (!fs.existsSync(distDir)) {
    fs.mkdirSync(distDir, { recursive: true });
  }

  // 1. Build React Options, Blocked, and New Tab pages with Vite
  console.log("📦 Bundling React Options, Blocked, and New Tab pages with Vite...");
  await viteBuild({
    configFile: path.resolve(rootDir, "vite.config.ts"),
    root: rootDir
  });

  // 2. Build lightweight background service worker with esbuild (zero React overhead)
  console.log("⚙️  Bundling lightweight Background script with esbuild...");
  await esbuild.build({
    entryPoints: [path.resolve(rootDir, "src/background/index.ts")],
    outfile: path.resolve(distDir, "background.js"),
    bundle: true,
    format: "iife",
    target: "chrome100",
    minify: true,
    sourcemap: false
  });

  // 3. Build lightweight in-page content script with esbuild (zero React overhead)
  console.log("🛡️  Bundling lightweight Content script with esbuild...");
  await esbuild.build({
    entryPoints: [path.resolve(rootDir, "src/content/timer-content.ts")],
    outfile: path.resolve(distDir, "timer-content.js"),
    bundle: true,
    format: "iife",
    target: "chrome100",
    minify: true,
    sourcemap: false
  });

  // 4. Copy icons and Material Symbols font to dist
  const srcIcons = path.resolve(rootDir, "icons");
  const destIcons = path.resolve(distDir, "icons");
  if (fs.existsSync(srcIcons)) {
    fs.cpSync(srcIcons, destIcons, { recursive: true });
  }

  const srcMaterialSymbolsFont = path.resolve(
    rootDir,
    "node_modules/material-symbols/material-symbols-outlined.woff2"
  );
  const destAssetsDir = path.resolve(distDir, "assets");
  if (fs.existsSync(srcMaterialSymbolsFont)) {
    fs.mkdirSync(destAssetsDir, { recursive: true });
    fs.copyFileSync(
      srcMaterialSymbolsFont,
      path.resolve(destAssetsDir, "material-symbols-outlined.woff2")
    );
  }

  // 5. Generate dist/manifest.json
  const manifest = {
    manifest_version: 3,
    name: "Aura",
    version: "0.1.0",
    description: "Reduce stimulation. Increase focus.",
    icons: {
      "16": "icons/16.png",
      "32": "icons/32.png",
      "48": "icons/48.png",
      "128": "icons/128.png"
    },
    action: {
      default_icon: {
        "16": "icons/16.png",
        "32": "icons/32.png",
        "48": "icons/48.png",
        "128": "icons/128.png"
      },
      default_title: "Aura"
    },
    background: {
      service_worker: "background.js"
    },
    content_scripts: [
      {
        matches: ["<all_urls>"],
        js: ["timer-content.js"],
        run_at: "document_idle"
      }
    ],
    options_page: "options.html",
    chrome_url_overrides: {
      newtab: "newtab.html"
    },
    side_panel: {
      default_path: "options.html"
    },
    web_accessible_resources: [
      {
        resources: ["blocked.html", "assets/material-symbols-outlined.woff2"],
        matches: ["<all_urls>"]
      }
    ],
    permissions: [
      "alarms",
      "idle",
      "storage",
      "tabs",
      "sidePanel",
      "contextMenus"
    ],
    host_permissions: ["<all_urls>"],
    incognito: "split"
  };

  fs.writeFileSync(
    path.resolve(distDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf-8"
  );

  // 6. Also update root manifest.json pointing to dist outputs
  const rootManifest = {
    ...manifest,
    background: {
      service_worker: "dist/background.js"
    },
    content_scripts: [
      {
        matches: ["<all_urls>"],
        js: ["dist/timer-content.js"],
        run_at: "document_idle"
      }
    ],
    options_page: "dist/options.html",
    chrome_url_overrides: {
      newtab: "dist/newtab.html"
    },
    side_panel: {
      default_path: "dist/options.html"
    },
    web_accessible_resources: [
      {
        resources: ["dist/blocked.html", "dist/assets/material-symbols-outlined.woff2"],
        matches: ["<all_urls>"]
      }
    ]
  };

  fs.writeFileSync(
    path.resolve(rootDir, "manifest.json"),
    JSON.stringify(rootManifest, null, 2),
    "utf-8"
  );

  console.log("✅ Build complete! Dist folder ready at:", distDir);
}

const isWatch = process.argv.includes("--watch");

if (isWatch) {
  let isBuilding = false;
  let rebuildTimeout = null;

  const triggerRebuild = () => {
    if (rebuildTimeout) clearTimeout(rebuildTimeout);
    rebuildTimeout = setTimeout(async () => {
      if (isBuilding) return;
      isBuilding = true;
      try {
        await buildAll();
      } catch (err) {
        console.error("❌ Rebuild error:", err);
      } finally {
        isBuilding = false;
      }
    }, 120);
  };

  buildAll().then(() => {
    console.log("👀 Watching for file changes in src/...");
    fs.watch(path.resolve(rootDir, "src"), { recursive: true }, (event, filename) => {
      if (filename) {
        console.log(`📝 File changed (${filename}), rebuilding...`);
        triggerRebuild();
      }
    });
  }).catch((err) => {
    console.error("❌ Build failed:", err);
    process.exit(1);
  });
} else {
  buildAll().catch((err) => {
    console.error("❌ Build failed:", err);
    process.exit(1);
  });
}
