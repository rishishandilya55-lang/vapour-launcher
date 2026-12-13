# vapour-launcher

Custom Minecraft Fabric **1.21.4** launcher for **Vapour Client**, featuring Cloudflare R2 client JAR sync (`ETag` / `Content-Length` / `Last-Modified`), automatic Modrinth dependency resolution (`fabric-api` and `owo-lib`), and a custom obsidian frosted-glass interface.

> **Official Downloads vs. GitHub Test Builds**
>
> GitHub Releases in this repository are published automatically as **test builds** from CI.
> **If you want our official Vapour Client launcher, download it from [https://vapourclient.bond](https://vapourclient.bond).**

## Features
- **Vapour Client 1.21.4 (Fabric):** Syncs `vapour-1.21.4.jar` from `https://cdn.vapourclient.bond/vapour-1.21.4.jar` cleanly into `<instance>/mods/` when headers update.
- **Modrinth Dependency Resolver:** Automatically fetches and verifies Minecraft `1.21.4` Fabric releases of `fabric-api` (`P7dR8mSH`) and `owo-lib` (`ccKDOlHs`).
- **Vapour UI:** Deep obsidian backdrop (`#0B0D12`), frosted glass surfaces, cyan-to-violet accents (`#38BDF8` / `#818CF8`), compact left icon rail, live R2 CDN status badge, and quick-access cards for RAM allocation, account switching, and mods/settings.

## Compile It Yourself

### Prerequisites
- **Node.js** (v20.19+ or v22+)
- **Rust** (latest stable toolchain)
- **Yarn** (`npm install -g yarn`)

### Build Steps
1. Install frontend dependencies:
   ```bash
   yarn install
   ```
2. Run in development mode:
   ```bash
   yarn tauri dev
   ```
3. Build release installers:
   ```bash
   yarn tauri build
   ```

## License & Upstream Attribution
Licensed under the [GNU General Public License v3.0](LICENSE).

Originally forked from [noriskclient-launcher](https://github.com/NoRiskClient/noriskclient-launcher), which incorporates code from [LiquidLauncher](https://github.com/CCBlueX/LiquidLauncher). All modifications remain under GPL-3.0.
