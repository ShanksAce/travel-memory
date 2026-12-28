import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vinext from "vinext";
import { defineConfig, transformWithOxc, type Plugin } from "vite";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";

// nodejs_compat exposes process.versions.node in workerd, but exifr's dynamic
// require(name) cannot load fs/zlib there. Use its browser path for in-memory
// uploads only. Keep the full parser (including PNG eXIf) and other modules intact.
const workerExif: Plugin = {
  name: "exifr-worker",
  enforce: "pre",
  applyToEnvironment: (env) => env.name === "rsc" || env.name === "ssr",
  transform(code, id) {
    if (!/[\\/]exifr[\\/]dist[\\/]full\.esm\.m?js$/.test(id)) return;
    return transformWithOxc(code, id, { define: { "process.versions.node": "undefined" } });
  },
};

// MapLibre's published JS bundles the renderer and an inline worker. Use the
// modules in the pinned package for client builds, with the separate CSP worker.
const maplibreModules: Plugin = {
  name: "maplibre-browser-modules",
  apply: "build",
  enforce: "pre",
  applyToEnvironment: (env) => env.name === "client",
  resolveId(source) {
    if (source === "maplibre-gl") return fileURLToPath(import.meta.resolve("maplibre-gl/src/index.ts"));
  },
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "licenses/maplibre-gl.txt",
      source: readFileSync(new URL(import.meta.resolve("maplibre-gl/LICENSE.txt"))),
    });
  },
  transform(code, id) {
    if (!/[\\/]maplibre-gl[\\/]src[\\/].*\.ts$/.test(id)) return;
    // Generated StructArray fields are types only. Emitting empty class fields
    // would overwrite the typed arrays initialized by their base constructor.
    return transformWithOxc(code, id, {
      typescript: { removeClassFieldsWithoutInitializer: true },
      assumptions: { setPublicClassFields: true },
    });
  },
};

export default defineConfig(async () => {
  process.env.CLOUDFLARE_CF_FETCH_ENABLED ??= "false";
  process.env.WRANGLER_SEND_METRICS ??= "false";
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.WRANGLER_REGISTRY_PATH ??= ".wrangler/dev-registry";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    // Keep the next/link alias out of prebundling too, so Link and the RSC
    // client reference share Vinext's prefetch queue in development.
    // Discover Link's dynamic router import up front to avoid a first-visit reload.
    optimizeDeps: { exclude: ["next/link"], include: ["next/router"] },
    server: {
      ...(managedLinux ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] } : {}),
      ...(isCodexSeatbeltSandbox ? { watch: { useFsEvents: false, usePolling: true } } : {}),
    },
    environments: {
      // The Worker transform must see the original module in dev, too.
      rsc: { optimizeDeps: { exclude: ["exifr"] } },
      ssr: { optimizeDeps: { exclude: ["exifr"] } },
      client: {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [
                  // Link loads this namespace dynamically and calls its named exports.
                  { name: "vinext-navigation", test: /[\\/]vinext[\\/]dist[\\/]shims[\\/]navigation\.js$/ },
                  { name: "map-style", test: /[\\/]@maplibre[\\/]maplibre-gl-style-spec[\\/]/ },
                  { name: "map-tiles", test: /[\\/]maplibre-gl[\\/]src[\\/](data|tile|shaders)[\\/]/ },
                  { name: "map-render", test: /[\\/]maplibre-gl[\\/]src[\\/]render[\\/]/ },
                ],
              },
            },
          },
        },
      },
    },
    plugins: [
      workerExif,
      maplibreModules,
      vinext(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        ...(process.env.TRAVEL_TEST_STATE ? { persistState: { path: process.env.TRAVEL_TEST_STATE } } : {}),
      }),
    ],
  };
});
