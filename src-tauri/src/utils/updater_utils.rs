use crate::config::{HTTP_CLIENT, HTTP_CONNECT_TIMEOUT};
use crate::error::{AppError, Result as AppResult};
use log::{debug, error, info, trace, warn};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const UPDATE_CHECK_TIMEOUT: Duration = Duration::from_secs(20);
const UPDATE_CHECK_CACHE_TTL: Duration = Duration::from_secs(60);
pub const DEFAULT_CDN_MANIFEST_URL: &str =
    "https://cdn.vapourclient.bond/launcher-version.json";
const DEFAULT_CDN_BASE_URL: &str = "https://cdn.vapourclient.bond";
const DEFAULT_GITHUB_RELEASES_URL: &str =
    "https://api.github.com/repos/rishishandilya55-lang/vapour-launcher/releases?per_page=15";

static UPDATE_INSTALL_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct CachedUpdateCheck {
    checked_at: Instant,
    is_beta_channel: bool,
    result: Option<ResolvedGitHubUpdate>,
}

static LAST_UPDATE_CHECK: Mutex<Option<CachedUpdateCheck>> = Mutex::new(None);

#[derive(Clone, Debug, Deserialize)]
pub struct GitHubAsset {
    pub name: String,
    pub browser_download_url: String,
    #[serde(default)]
    pub size: u64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct GitHubRelease {
    pub tag_name: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub html_url: String,
    #[serde(default)]
    pub assets: Vec<GitHubAsset>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ResolvedGitHubUpdate {
    pub version: String,
    pub tag: String,
    pub date: Option<String>,
    pub body: Option<String>,
    pub asset_name: String,
    pub download_url: String,
    pub html_url: String,
    pub is_prerelease: bool,
}

impl ResolvedGitHubUpdate {
    pub fn to_update_info(&self) -> UpdateInfo {
        UpdateInfo {
            version: self.version.clone(),
            date: self.date.clone(),
            body: self.body.clone(),
            download_url: Some(self.download_url.clone()),
        }
    }
}

#[derive(Clone, Serialize)]
struct UpdaterStatusPayload {
    message: String,
    status: String,
    progress: Option<u64>,
    total: Option<u64>,
    chunk: Option<u64>,
}

#[derive(Clone, Debug, Serialize)]
pub struct UpdateInfo {
    pub version: String,
    pub date: Option<String>,
    pub body: Option<String>,
    pub download_url: Option<String>,
}

/// Parses a semantic version from a Git release tag or title (e.g. `v0.6.33`, `0.6.33-beta.1`).
pub fn parse_release_version(tag_or_title: &str) -> Option<semver::Version> {
    for token in tag_or_title.split(|c: char| c.is_whitespace() || c == '/') {
        let candidate = token
            .trim_matches(|c: char| matches!(c, '(' | ')' | '[' | ']' | ',' | ':'))
            .trim_start_matches('v')
            .trim_start_matches('V');
        if let Ok(parsed) = semver::Version::parse(candidate) {
            return Some(parsed);
        }
    }
    None
}

/// Selects the matching installer asset from a GitHub release for the given OS/architecture.
pub fn select_release_asset<'a>(
    assets: &'a [GitHubAsset],
    target_os: &str,
    target_arch: &str,
) -> Option<&'a GitHubAsset> {
    let valid_assets: Vec<&GitHubAsset> = assets
        .iter()
        .filter(|a| !a.name.ends_with(".sig") && !a.name.ends_with(".sha256"))
        .collect();

    match target_os {
        "windows" => valid_assets
            .iter()
            .copied()
            .find(|a| {
                let lower = a.name.to_ascii_lowercase();
                lower.ends_with(".exe") && (lower.contains("setup") || lower.contains("windows"))
            })
            .or_else(|| {
                valid_assets
                    .into_iter()
                    .find(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
            }),
        "linux" => valid_assets
            .iter()
            .copied()
            .find(|a| a.name.to_ascii_lowercase().ends_with(".appimage")),
        "macos" => {
            let prefer_arm = target_arch == "aarch64" || target_arch == "arm64";
            valid_assets
                .iter()
                .copied()
                .find(|a| {
                    let lower = a.name.to_ascii_lowercase();
                    if !lower.ends_with(".dmg") {
                        return false;
                    }
                    if prefer_arm {
                        lower.contains("arm64") || lower.contains("aarch64")
                    } else {
                        lower.contains("x86_64") || lower.contains("x64") || lower.contains("intel")
                    }
                })
                .or_else(|| {
                    valid_assets
                        .into_iter()
                        .find(|a| a.name.to_ascii_lowercase().ends_with(".dmg"))
                })
        }
        _ => None,
    }
}

/// Picks the highest compatible release strictly newer than `current_version`.
pub fn select_best_update(
    releases: &[GitHubRelease],
    current_version: &str,
    include_prerelease: bool,
    target_os: &str,
    target_arch: &str,
) -> Option<ResolvedGitHubUpdate> {
    let current = parse_release_version(current_version)?;

    let mut best: Option<(semver::Version, ResolvedGitHubUpdate)> = None;
    for release in releases {
        if release.draft || (!include_prerelease && release.prerelease) {
            continue;
        }
        let Some(version) = parse_release_version(&release.tag_name)
            .or_else(|| parse_release_version(&release.name))
        else {
            continue;
        };
        if version <= current {
            continue;
        }
        let Some(asset) = select_release_asset(&release.assets, target_os, target_arch) else {
            continue;
        };
        let resolved = ResolvedGitHubUpdate {
            version: version.to_string(),
            tag: release.tag_name.clone(),
            date: release.published_at.clone(),
            body: release.body.clone(),
            asset_name: asset.name.clone(),
            download_url: asset.browser_download_url.clone(),
            html_url: release.html_url.clone(),
            is_prerelease: release.prerelease,
        };
        if best
            .as_ref()
            .is_none_or(|(best_ver, _)| &version > best_ver)
        {
            best = Some((version, resolved));
        }
    }

    best.map(|(_, resolved)| resolved)
}

#[derive(Clone, Debug, Deserialize, Default)]
struct CdnPlatformEntry {
    url: String,
}

#[derive(Clone, Debug, Deserialize, Default)]
struct CdnBetaBlock {
    #[serde(default)]
    version: Option<String>,
    #[serde(default)]
    date: Option<String>,
    #[serde(default, alias = "notes")]
    body: Option<String>,
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    windows: Option<String>,
    #[serde(default)]
    linux: Option<String>,
    #[serde(default)]
    macos: Option<String>,
    #[serde(default)]
    macos_arm64: Option<String>,
    #[serde(default)]
    macos_x86_64: Option<String>,
    #[serde(default)]
    platforms: Option<std::collections::HashMap<String, CdnPlatformEntry>>,
}

#[derive(Clone, Debug, Deserialize, Default)]
struct CdnManifest {
    #[serde(default, alias = "latest_version", alias = "launcher_version")]
    version: Option<String>,
    #[serde(default, alias = "betaVersion")]
    beta_version: Option<String>,
    #[serde(default)]
    beta: Option<CdnBetaBlock>,
    #[serde(default, alias = "pub_date", alias = "published_at")]
    date: Option<String>,
    #[serde(default, alias = "notes", alias = "changelog")]
    body: Option<String>,
    #[serde(default)]
    url: Option<String>,
    #[serde(default, alias = "windows_x86_64")]
    windows: Option<String>,
    #[serde(default, alias = "linux_x86_64", alias = "appimage")]
    linux: Option<String>,
    #[serde(default, alias = "dmg")]
    macos: Option<String>,
    #[serde(default)]
    macos_arm64: Option<String>,
    #[serde(default)]
    macos_x86_64: Option<String>,
    #[serde(default)]
    platforms: Option<std::collections::HashMap<String, CdnPlatformEntry>>,
}

fn default_cdn_asset_for(target_os: &str, target_arch: &str) -> Option<&'static str> {
    match target_os {
        "windows" => Some("VapourLauncher-Windows-setup.exe"),
        "linux" => Some("VapourLauncher-Linux-Portable-x86_64.AppImage"),
        "macos" => {
            if target_arch == "aarch64" || target_arch == "arm64" {
                Some("VapourLauncher-MacOS-arm64.dmg")
            } else {
                Some("VapourLauncher-MacOS-x86_64.dmg")
            }
        }
        _ => None,
    }
}

fn resolve_cdn_url(candidate: &str, base_url: &str) -> String {
    if candidate.starts_with("http://") || candidate.starts_with("https://") {
        candidate.to_string()
    } else {
        format!(
            "{}/{}",
            base_url.trim_end_matches('/'),
            candidate.trim_start_matches('/')
        )
    }
}

fn pick_platform_map_url<'a>(
    platforms: Option<&'a std::collections::HashMap<String, CdnPlatformEntry>>,
    target_os: &str,
    target_arch: &str,
) -> Option<&'a str> {
    let map = platforms?;
    let keys: &[&str] = match target_os {
        "windows" => &["windows-x86_64", "windows", "win64"],
        "linux" => &["linux-x86_64", "linux", "appimage"],
        "macos" => {
            if target_arch == "aarch64" || target_arch == "arm64" {
                &["darwin-aarch64", "macos-arm64", "macos", "darwin"]
            } else {
                &["darwin-x86_64", "macos-x86_64", "macos", "darwin"]
            }
        }
        _ => return None,
    };
    for key in keys {
        if let Some(entry) = map.get(*key) {
            if !entry.url.trim().is_empty() {
                return Some(entry.url.trim());
            }
        }
    }
    None
}

/// Parses a CDN `launcher-version.json` manifest (or plain version string) and checks
/// whether a newer launcher build is available for `target_os`/`target_arch`.
/// Returns `Ok(None)` when the CDN says the launcher is already up to date,
/// or `Err` when the manifest cannot be parsed.
pub fn parse_cdn_manifest_update(
    raw: &str,
    current_version: &str,
    include_beta: bool,
    target_os: &str,
    target_arch: &str,
    cdn_base_url: &str,
) -> Result<Option<ResolvedGitHubUpdate>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Empty CDN manifest".to_string());
    }

    let current = parse_release_version(current_version)
        .ok_or_else(|| format!("Invalid current version '{}'", current_version))?;

    // Also allow plain-text version files like `0.6.33`
    if !trimmed.starts_with('{') {
        let ver = parse_release_version(trimmed)
            .ok_or_else(|| format!("Unrecognized CDN version payload '{}'", trimmed))?;
        if ver <= current || (!include_beta && !ver.pre.is_empty()) {
            return Ok(None);
        }
        let default_asset = default_cdn_asset_for(target_os, target_arch)
            .ok_or_else(|| format!("Unsupported OS '{}'", target_os))?;
        return Ok(Some(ResolvedGitHubUpdate {
            version: ver.to_string(),
            tag: format!("v{}", ver),
            date: None,
            body: None,
            asset_name: default_asset.to_string(),
            download_url: resolve_cdn_url(default_asset, cdn_base_url),
            html_url: cdn_base_url.to_string(),
            is_prerelease: !ver.pre.is_empty(),
        }));
    }

    let manifest: CdnManifest = serde_json::from_str(trimmed)
        .map_err(|e| format!("Invalid CDN launcher-version.json: {}", e))?;

    let mut candidates: Vec<(semver::Version, bool, Option<String>, Option<String>, String)> =
        Vec::new();

    if let Some(ref stable_raw) = manifest.version {
        if let Some(ver) = parse_release_version(stable_raw) {
            let is_pre = !ver.pre.is_empty();
            if include_beta || !is_pre {
                let raw_url = match target_os {
                    "windows" => manifest.windows.as_deref(),
                    "linux" => manifest.linux.as_deref(),
                    "macos" => {
                        if target_arch == "aarch64" || target_arch == "arm64" {
                            manifest.macos_arm64.as_deref().or(manifest.macos.as_deref())
                        } else {
                            manifest.macos_x86_64.as_deref().or(manifest.macos.as_deref())
                        }
                    }
                    _ => None,
                }
                .or_else(|| pick_platform_map_url(manifest.platforms.as_ref(), target_os, target_arch))
                .or(manifest.url.as_deref())
                .or_else(|| default_cdn_asset_for(target_os, target_arch));

                if let Some(url_str) = raw_url {
                    candidates.push((
                        ver,
                        is_pre,
                        manifest.date.clone(),
                        manifest.body.clone(),
                        resolve_cdn_url(url_str, cdn_base_url),
                    ));
                }
            }
        }
    }

    if include_beta {
        if let Some(ref beta_raw) = manifest.beta_version {
            if let Some(ver) = parse_release_version(beta_raw) {
                let raw_url = match target_os {
                    "windows" => manifest.windows.as_deref(),
                    "linux" => manifest.linux.as_deref(),
                    "macos" => {
                        if target_arch == "aarch64" || target_arch == "arm64" {
                            manifest.macos_arm64.as_deref().or(manifest.macos.as_deref())
                        } else {
                            manifest.macos_x86_64.as_deref().or(manifest.macos.as_deref())
                        }
                    }
                    _ => None,
                }
                .or_else(|| pick_platform_map_url(manifest.platforms.as_ref(), target_os, target_arch))
                .or(manifest.url.as_deref())
                .or_else(|| default_cdn_asset_for(target_os, target_arch));

                if let Some(url_str) = raw_url {
                    candidates.push((
                        ver,
                        true,
                        manifest.date.clone(),
                        manifest.body.clone(),
                        resolve_cdn_url(url_str, cdn_base_url),
                    ));
                }
            }
        }
        if let Some(ref beta) = manifest.beta {
            if let Some(ref beta_raw) = beta.version {
                if let Some(ver) = parse_release_version(beta_raw) {
                    let raw_url = match target_os {
                        "windows" => beta.windows.as_deref(),
                        "linux" => beta.linux.as_deref(),
                        "macos" => {
                            if target_arch == "aarch64" || target_arch == "arm64" {
                                beta.macos_arm64.as_deref().or(beta.macos.as_deref())
                            } else {
                                beta.macos_x86_64.as_deref().or(beta.macos.as_deref())
                            }
                        }
                        _ => None,
                    }
                    .or_else(|| pick_platform_map_url(beta.platforms.as_ref(), target_os, target_arch))
                    .or(beta.url.as_deref())
                    .or_else(|| default_cdn_asset_for(target_os, target_arch));

                    if let Some(url_str) = raw_url {
                        candidates.push((
                            ver,
                            true,
                            beta.date.clone().or_else(|| manifest.date.clone()),
                            beta.body.clone().or_else(|| manifest.body.clone()),
                            resolve_cdn_url(url_str, cdn_base_url),
                        ));
                    }
                }
            }
        }
    }

    if candidates.is_empty() {
        return Err("CDN manifest did not contain a valid version for this platform".to_string());
    }

    let best = candidates
        .into_iter()
        .filter(|(ver, _, _, _, _)| ver > &current)
        .max_by(|a, b| a.0.cmp(&b.0));

    Ok(best.map(|(ver, is_prerelease, date, body, download_url)| {
        let asset_name = download_url
            .rsplit('/')
            .next()
            .unwrap_or("VapourLauncher")
            .to_string();
        ResolvedGitHubUpdate {
            version: ver.to_string(),
            tag: format!("v{}", ver),
            date,
            body,
            asset_name,
            download_url,
            html_url: cdn_base_url.to_string(),
            is_prerelease,
        }
    }))
}

fn cached_update_check(is_beta_channel: bool) -> Option<Option<ResolvedGitHubUpdate>> {
    let guard = LAST_UPDATE_CHECK.lock().ok()?;
    let cached = guard.as_ref()?;
    if cached.is_beta_channel != is_beta_channel
        || cached.checked_at.elapsed() > UPDATE_CHECK_CACHE_TTL
    {
        return None;
    }
    Some(cached.result.clone())
}

fn remember_update_check(is_beta_channel: bool, result: Option<ResolvedGitHubUpdate>) {
    if let Ok(mut guard) = LAST_UPDATE_CHECK.lock() {
        *guard = Some(CachedUpdateCheck {
            checked_at: Instant::now(),
            is_beta_channel,
            result,
        });
    }
}

/// Checks if the application is running inside a Flatpak environment.
pub fn is_flatpak() -> bool {
    let is_flatpak = std::env::var("FLATPAK_ID").is_ok();
    if is_flatpak {
        info!("Flatpak environment detected (FLATPAK_ID environment variable is set).");
    } else {
        trace!("Not running in Flatpak environment (FLATPAK_ID environment variable not found).");
    }
    is_flatpak
}

async fn fetch_cdn_manifest_update(
    current_version: &str,
    is_beta_channel: bool,
) -> std::result::Result<Option<ResolvedGitHubUpdate>, String> {
    let manifest_url = std::env::var("VAPOUR_UPDATE_MANIFEST_URL")
        .unwrap_or_else(|_| DEFAULT_CDN_MANIFEST_URL.to_string());
    let base_url = std::env::var("VAPOUR_UPDATE_CDN_BASE_URL")
        .unwrap_or_else(|_| DEFAULT_CDN_BASE_URL.to_string());

    let response = HTTP_CLIENT
        .get(&manifest_url)
        .timeout(Duration::from_secs(10))
        .header(
            reqwest::header::USER_AGENT,
            format!("VapourLauncher/{}", current_version),
        )
        .header(reqwest::header::CACHE_CONTROL, "no-cache")
        .send()
        .await
        .map_err(|e| format!("CDN manifest fetch failed: {}", e))?;

    if !response.status().is_success() {
        return Err(format!(
            "CDN manifest returned HTTP {}",
            response.status()
        ));
    }

    let text = response
        .text()
        .await
        .map_err(|e| format!("CDN manifest read failed: {}", e))?;

    parse_cdn_manifest_update(
        &text,
        current_version,
        is_beta_channel,
        std::env::consts::OS,
        std::env::consts::ARCH,
        &base_url,
    )
}

pub async fn fetch_latest_github_update(
    app_handle: &AppHandle,
    is_beta_channel: bool,
    bypass_cache: bool,
) -> AppResult<Option<ResolvedGitHubUpdate>> {
    if !bypass_cache {
        if let Some(cached) = cached_update_check(is_beta_channel) {
            debug!("Update check: serving cached update result");
            return Ok(cached);
        }
    }

    let current_version = app_handle.package_info().version.to_string();
    let channel = if is_beta_channel { "Beta" } else { "Stable" };

    // 1. Primary source: Cloudflare R2 CDN (`https://cdn.vapourclient.bond/launcher-version.json`)
    match fetch_cdn_manifest_update(&current_version, is_beta_channel).await {
        Ok(cdn_update) => {
            if let Some(ref update) = cdn_update {
                info!(
                    "[Updater] CDN update {} available (current {}, channel {}, url {})",
                    update.version, current_version, channel, update.download_url
                );
            } else {
                info!(
                    "[Updater] Up to date with CDN (current {}, channel {})",
                    current_version, channel
                );
            }
            remember_update_check(is_beta_channel, cdn_update.clone());
            return Ok(cdn_update);
        }
        Err(cdn_err) => {
            debug!(
                "[Updater] CDN manifest unavailable ({}); falling back to GitHub Releases",
                cdn_err
            );
        }
    }

    // 2. Fallback source: GitHub Releases API
    let releases_url = std::env::var("VAPOUR_UPDATE_RELEASES_URL")
        .unwrap_or_else(|_| DEFAULT_GITHUB_RELEASES_URL.to_string());

    trace!(
        "[Updater] Checking GitHub releases for updates (current {}, channel {})",
        current_version,
        channel
    );

    let req = HTTP_CLIENT
        .get(&releases_url)
        .timeout(UPDATE_CHECK_TIMEOUT)
        .header(
            reqwest::header::USER_AGENT,
            format!("VapourLauncher/{}", current_version),
        )
        .header(reqwest::header::ACCEPT, "application/vnd.github+json");

    let response = req
        .send()
        .await
        .map_err(|e| AppError::Other(format!("Failed to check for updates: {}", e)))?;

    if !response.status().is_success() {
        return Err(AppError::Other(format!(
            "Update check returned HTTP {}",
            response.status()
        )));
    }

    let releases: Vec<GitHubRelease> = response
        .json()
        .await
        .map_err(|e| AppError::Other(format!("Invalid release feed JSON: {}", e)))?;

    let resolved = select_best_update(
        &releases,
        &current_version,
        is_beta_channel,
        std::env::consts::OS,
        std::env::consts::ARCH,
    );

    if let Some(ref update) = resolved {
        info!(
            "[Updater] Update {} available (current {}, channel {}, asset {})",
            update.version, current_version, channel, update.asset_name
        );
    } else {
        info!(
            "[Updater] Up to date (current {}, channel {})",
            current_version, channel
        );
    }

    remember_update_check(is_beta_channel, resolved.clone());
    Ok(resolved)
}

pub async fn check_update_available(
    app_handle: &AppHandle,
    is_beta_channel: bool,
) -> AppResult<Option<UpdateInfo>> {
    Ok(
        fetch_latest_github_update(app_handle, is_beta_channel, false)
            .await?
            .map(|u| u.to_update_info()),
    )
}

pub async fn check_update_available_fresh(
    app_handle: &AppHandle,
    is_beta_channel: bool,
) -> AppResult<Option<UpdateInfo>> {
    Ok(
        fetch_latest_github_update(app_handle, is_beta_channel, true)
            .await?
            .map(|u| u.to_update_info()),
    )
}

pub fn emit_status(
    app_handle: &AppHandle,
    status: &str,
    message: String,
    progress_info: Option<(u64, u64)>,
) {
    let payload = UpdaterStatusPayload {
        message,
        status: status.to_string(),
        progress: progress_info.map(|(chunk, total)| chunk.saturating_mul(100) / total.max(1)),
        total: progress_info.map(|(_, total)| total),
        chunk: progress_info.map(|(chunk, _)| chunk),
    };
    if let Err(e) = app_handle.emit("updater_status", payload) {
        error!("Failed to emit updater status event: {}", e);
    }
}

pub fn create_updater_window(app_handle: &AppHandle) -> tauri::Result<WebviewWindow> {
    trace!("Creating updater window...");
    let window = WebviewWindowBuilder::new(
        app_handle,
        "updater",
        WebviewUrl::App("updater.html".into()),
    )
    .title("Vapour Launcher Updater")
    .inner_size(325.0, 400.0)
    .resizable(false)
    .center()
    .decorations(false)
    .skip_taskbar(false)
    .always_on_top(false)
    .visible(false)
    .build()?;

    trace!("Updater window created successfully (label: 'updater').");
    Ok(window)
}

struct InstallInFlightGuard;
impl Drop for InstallInFlightGuard {
    fn drop(&mut self) {
        UPDATE_INSTALL_IN_FLIGHT.store(false, Ordering::SeqCst);
    }
}

pub async fn download_and_install_update(
    app_handle: &AppHandle,
    is_beta_channel: bool,
) -> AppResult<()> {
    if UPDATE_INSTALL_IN_FLIGHT.swap(true, Ordering::SeqCst) {
        return Err(AppError::Other(
            "An update download is already in progress.".to_string(),
        ));
    }
    let _guard = InstallInFlightGuard;

    if is_flatpak() {
        return Err(AppError::Other(
            "Automatic updates are managed by Flatpak.".to_string(),
        ));
    }

    emit_status(
        app_handle,
        "checking",
        "Checking for updates...".to_string(),
        None,
    );

    let Some(update) = fetch_latest_github_update(app_handle, is_beta_channel, true).await? else {
        emit_status(
            app_handle,
            "uptodate",
            "Vapour Launcher is up to date.".to_string(),
            None,
        );
        return Err(AppError::Other("No update available".to_string()));
    };

    emit_status(
        app_handle,
        "pending",
        format!("Preparing update v{}...", update.version),
        None,
    );

    let current_version = app_handle.package_info().version.to_string();
    let mut response = HTTP_CLIENT
        .get(&update.download_url)
        .timeout(Duration::from_secs(300))
        .header(
            reqwest::header::USER_AGENT,
            format!("VapourLauncher/{}", current_version),
        )
        .send()
        .await
        .map_err(|e| {
            emit_status(
                app_handle,
                "error",
                format!("Update download failed: {}", e),
                None,
            );
            AppError::Other(format!("Update download failed: {}", e))
        })?;

    if !response.status().is_success() {
        let err = format!("Download failed with HTTP {}", response.status());
        emit_status(app_handle, "error", err.clone(), None);
        return Err(AppError::Other(err));
    }

    let total_bytes = response.content_length();
    let mut bytes = Vec::with_capacity(total_bytes.unwrap_or(0) as usize);
    let mut downloaded: u64 = 0;

    while let Some(chunk) = response.chunk().await.map_err(|e| {
        emit_status(
            app_handle,
            "error",
            format!("Update stream interrupted: {}", e),
            None,
        );
        AppError::Other(format!("Update download stream error: {}", e))
    })? {
        downloaded += chunk.len() as u64;
        bytes.extend_from_slice(&chunk);
        if let Some(total) = total_bytes {
            emit_status(
                app_handle,
                "downloading",
                format!("Downloading v{} ({:.1} MB)...", update.version, downloaded as f64 / 1_048_576.0),
                Some((downloaded, total)),
            );
        } else {
            emit_status(
                app_handle,
                "downloading",
                format!("Downloading v{} ({} bytes)...", update.version, downloaded),
                None,
            );
        }
    }

    if bytes.is_empty() {
        let err = "Downloaded update file was empty.".to_string();
        emit_status(app_handle, "error", err.clone(), None);
        return Err(AppError::Other(err));
    }

    emit_status(
        app_handle,
        "installing",
        format!("Installing Vapour Launcher v{}...", update.version),
        None,
    );

    install_downloaded_asset(&update, &bytes, app_handle)
}

fn validate_asset_bytes(target_os: &str, bytes: &[u8]) -> AppResult<()> {
    match target_os {
        "windows" if !bytes.starts_with(b"MZ") => Err(AppError::Other(
            "Downloaded Windows installer did not have a valid executable header.".to_string(),
        )),
        "linux" if !bytes.starts_with(b"\x7fELF") => Err(AppError::Other(
            "Downloaded Linux AppImage did not have a valid ELF header.".to_string(),
        )),
        _ => Ok(()),
    }
}

fn install_downloaded_asset(
    update: &ResolvedGitHubUpdate,
    bytes: &[u8],
    app_handle: &AppHandle,
) -> AppResult<()> {
    validate_asset_bytes(std::env::consts::OS, bytes)?;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const DETACHED_PROCESS: u32 = 0x00000008;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let installer_path =
            std::env::temp_dir().join(format!("VapourLauncher-update-{}.exe", update.version));
        std::fs::write(&installer_path, bytes)?;

        let current_exe_relaunch = std::env::current_exe()
            .ok()
            .map(|p| format!(" && start \"\" \"{}\"", p.to_string_lossy()))
            .unwrap_or_default();

        let cmd_line = format!(
            "ping -n 3 127.0.0.1 > nul && \"{}\" /S{}",
            installer_path.to_string_lossy(),
            current_exe_relaunch
        );

        std::process::Command::new("cmd")
            .args(["/C", &cmd_line])
            .creation_flags(DETACHED_PROCESS | CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| AppError::Other(format!("Failed to start installer: {}", e)))?;

        emit_status(
            app_handle,
            "finished",
            "Installer launched — restarting...".to_string(),
            None,
        );
        app_handle.exit(0);
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::PermissionsExt;

        if let Some(appimage_os) = std::env::var_os("APPIMAGE") {
            let appimage_path = PathBuf::from(appimage_os);
            let parent = appimage_path.parent().unwrap_or_else(|| Path::new("/tmp"));
            let staged_path = parent.join(format!(
                ".{}.update.tmp",
                appimage_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("VapourLauncher.AppImage")
            ));

            std::fs::write(&staged_path, bytes)?;
            std::fs::set_permissions(&staged_path, std::fs::Permissions::from_mode(0o755))?;
            std::fs::rename(&staged_path, &appimage_path)?;

            emit_status(
                app_handle,
                "finished",
                "Update installed! Restarting...".to_string(),
                None,
            );
            app_handle.restart();
        } else {
            let dest_dir = dirs::download_dir().unwrap_or_else(std::env::temp_dir);
            let dest_path = dest_dir.join(format!("VapourLauncher-{}.AppImage", update.version));
            std::fs::write(&dest_path, bytes)?;
            std::fs::set_permissions(&dest_path, std::fs::Permissions::from_mode(0o755))?;
            emit_status(
                app_handle,
                "finished",
                format!("Downloaded AppImage to {}", dest_path.display()),
                None,
            );
        }
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let dest_dir = dirs::download_dir().unwrap_or_else(std::env::temp_dir);
        let dest_path = dest_dir.join(format!("VapourLauncher-{}.dmg", update.version));
        std::fs::write(&dest_path, bytes)?;
        let _ = std::process::Command::new("open").arg(&dest_path).spawn();
        emit_status(
            app_handle,
            "finished",
            format!("Opened update image {}", dest_path.display()),
            None,
        );
        return Ok(());
    }

    #[allow(unreachable_code)]
    {
        let _ = (bytes, HTTP_CONNECT_TIMEOUT);
        Err(AppError::Other(
            "Self-update is not supported on this platform.".to_string(),
        ))
    }
}
