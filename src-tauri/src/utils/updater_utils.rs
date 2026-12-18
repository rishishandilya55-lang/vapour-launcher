use crate::config::{ProjectDirsExt, HTTP_CLIENT, HTTP_CONNECT_TIMEOUT, LAUNCHER_DIRECTORY};
use crate::error::{AppError, Result as AppResult};
use crate::utils::file_utils::write_atomic_sync;
use crate::utils::hash_utils::{calculate_sha256_from_bytes, calculate_sha256_from_file};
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
const LOCAL_UPDATE_STATE_FILENAME: &str = "updater_state.json";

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
    #[serde(default)]
    pub digest: Option<String>,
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
    pub fallback_download_url: Option<String>,
    pub html_url: String,
    pub is_prerelease: bool,
    pub sha256: Option<String>,
    pub commit: Option<String>,
    pub source: String,
}

impl ResolvedGitHubUpdate {
    pub fn to_update_info(&self) -> UpdateInfo {
        UpdateInfo {
            version: self.version.clone(),
            date: self.date.clone(),
            body: self.body.clone(),
            download_url: Some(self.download_url.clone()),
            sha256: self.sha256.clone(),
            source: Some(self.source.clone()),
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
    pub sha256: Option<String>,
    pub source: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocalUpdateState {
    pub version: String,
    pub sha256: String,
    #[serde(default)]
    pub commit: Option<String>,
    pub updated_at: String,
}

/// Normalizes a SHA-256 digest string (supports `sha256:<hex>`, `<hex>  filename`, or bare hex).
pub fn normalize_sha256(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let without_prefix = trimmed
        .strip_prefix("sha256:")
        .or_else(|| trimmed.strip_prefix("SHA256:"))
        .unwrap_or(trimmed);
    let token = without_prefix.split_whitespace().next().unwrap_or("");
    if token.len() == 64 && token.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(token.to_ascii_lowercase())
    } else {
        None
    }
}

/// Extracts GitHub's native SHA-256 digest from a release asset (`"sha256:..."`).
pub fn extract_github_asset_sha256(asset: &GitHubAsset) -> Option<String> {
    asset.digest.as_deref().and_then(normalize_sha256)
}

/// Extracts a 40-character Git commit SHA embedded in release notes or manifest strings.
pub fn extract_commit_sha_from_text(text: Option<&str>) -> Option<String> {
    let body = text?;
    for raw_token in body.split(|c: char| !c.is_ascii_hexdigit()) {
        if raw_token.len() == 40 && raw_token.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Some(raw_token.to_ascii_lowercase());
        }
    }
    None
}

fn parse_rfc3339_unix(raw: Option<&str>) -> Option<i64> {
    let text = raw?.trim();
    if text.is_empty() {
        return None;
    }
    chrono::DateTime::parse_from_rfc3339(text)
        .ok()
        .map(|dt| dt.timestamp())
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
            fallback_download_url: None,
            html_url: release.html_url.clone(),
            is_prerelease: release.prerelease,
            sha256: extract_github_asset_sha256(asset),
            commit: extract_commit_sha_from_text(release.body.as_deref()),
            source: "github".to_string(),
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

/// Finds the latest GitHub release matching `target_os`/`target_arch` (including rolling tags like `test-build`
/// or releases at the same version) so its GitHub-provided asset SHA-256 digest can be compared against the CDN.
pub fn select_latest_github_release(
    releases: &[GitHubRelease],
    current_version: &str,
    include_prerelease: bool,
    target_os: &str,
    target_arch: &str,
) -> Option<ResolvedGitHubUpdate> {
    if let Some(strictly_newer) = select_best_update(
        releases,
        current_version,
        include_prerelease,
        target_os,
        target_arch,
    ) {
        return Some(strictly_newer);
    }

    let current = parse_release_version(current_version)?;
    let mut best: Option<(semver::Version, i64, ResolvedGitHubUpdate)> = None;

    for release in releases {
        if release.draft || (!include_prerelease && release.prerelease) {
            continue;
        }
        let Some(asset) = select_release_asset(&release.assets, target_os, target_arch) else {
            continue;
        };
        let version = parse_release_version(&release.tag_name)
            .or_else(|| parse_release_version(&release.name))
            .unwrap_or_else(|| current.clone());
        if version < current {
            continue;
        }
        let published_unix = parse_rfc3339_unix(release.published_at.as_deref()).unwrap_or(0);
        let resolved = ResolvedGitHubUpdate {
            version: version.to_string(),
            tag: release.tag_name.clone(),
            date: release.published_at.clone(),
            body: release.body.clone(),
            asset_name: asset.name.clone(),
            download_url: asset.browser_download_url.clone(),
            fallback_download_url: None,
            html_url: release.html_url.clone(),
            is_prerelease: release.prerelease,
            sha256: extract_github_asset_sha256(asset),
            commit: extract_commit_sha_from_text(release.body.as_deref()),
            source: "github".to_string(),
        };
        let should_replace = best.as_ref().is_none_or(|(b_ver, b_ts, _)| {
            version > *b_ver || (version == *b_ver && published_unix > *b_ts)
        });
        if should_replace {
            best = Some((version, published_unix, resolved));
        }
    }

    best.map(|(_, _, resolved)| resolved)
}

#[derive(Clone, Debug, Deserialize, Default)]
struct CdnPlatformEntry {
    url: String,
    #[serde(default)]
    sha256: Option<String>,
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
    sha256: Option<String>,
    #[serde(default)]
    commit: Option<String>,
    #[serde(default)]
    windows: Option<String>,
    #[serde(default)]
    windows_sha256: Option<String>,
    #[serde(default)]
    linux: Option<String>,
    #[serde(default)]
    linux_sha256: Option<String>,
    #[serde(default)]
    macos: Option<String>,
    #[serde(default)]
    macos_sha256: Option<String>,
    #[serde(default)]
    macos_arm64: Option<String>,
    #[serde(default)]
    macos_arm64_sha256: Option<String>,
    #[serde(default)]
    macos_x86_64: Option<String>,
    #[serde(default)]
    macos_x86_64_sha256: Option<String>,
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
    #[serde(default)]
    sha256: Option<String>,
    #[serde(default, alias = "git_sha")]
    commit: Option<String>,
    #[serde(default, alias = "windows_x86_64")]
    windows: Option<String>,
    #[serde(default)]
    windows_sha256: Option<String>,
    #[serde(default, alias = "linux_x86_64", alias = "appimage")]
    linux: Option<String>,
    #[serde(default)]
    linux_sha256: Option<String>,
    #[serde(default, alias = "dmg")]
    macos: Option<String>,
    #[serde(default)]
    macos_sha256: Option<String>,
    #[serde(default)]
    macos_arm64: Option<String>,
    #[serde(default)]
    macos_arm64_sha256: Option<String>,
    #[serde(default)]
    macos_x86_64: Option<String>,
    #[serde(default)]
    macos_x86_64_sha256: Option<String>,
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

fn pick_platform_map_entry<'a>(
    platforms: Option<&'a std::collections::HashMap<String, CdnPlatformEntry>>,
    target_os: &str,
    target_arch: &str,
) -> Option<&'a CdnPlatformEntry> {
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
            if !entry.url.trim().is_empty() || entry.sha256.is_some() {
                return Some(entry);
            }
        }
    }
    None
}

fn pick_platform_map_url<'a>(
    platforms: Option<&'a std::collections::HashMap<String, CdnPlatformEntry>>,
    target_os: &str,
    target_arch: &str,
) -> Option<&'a str> {
    let entry = pick_platform_map_entry(platforms, target_os, target_arch)?;
    let url = entry.url.trim();
    if url.is_empty() {
        None
    } else {
        Some(url)
    }
}

fn pick_platform_sha256(
    explicit_win: Option<&str>,
    explicit_linux: Option<&str>,
    explicit_mac_arm: Option<&str>,
    explicit_mac_x64: Option<&str>,
    explicit_mac: Option<&str>,
    platforms: Option<&std::collections::HashMap<String, CdnPlatformEntry>>,
    top_level: Option<&str>,
    target_os: &str,
    target_arch: &str,
) -> Option<String> {
    let per_os = match target_os {
        "windows" => explicit_win,
        "linux" => explicit_linux,
        "macos" => {
            if target_arch == "aarch64" || target_arch == "arm64" {
                explicit_mac_arm.or(explicit_mac)
            } else {
                explicit_mac_x64.or(explicit_mac)
            }
        }
        _ => None,
    };
    per_os
        .and_then(normalize_sha256)
        .or_else(|| {
            pick_platform_map_entry(platforms, target_os, target_arch)
                .and_then(|entry| entry.sha256.as_deref())
                .and_then(normalize_sha256)
        })
        .or_else(|| top_level.and_then(normalize_sha256))
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CdnManifestCandidate {
    pub version: semver::Version,
    pub is_prerelease: bool,
    pub date: Option<String>,
    pub body: Option<String>,
    pub asset_name: String,
    pub download_url: String,
    pub sha256: Option<String>,
    pub commit: Option<String>,
}

/// Parses a CDN `launcher-version.json` manifest (or plain version string) and returns the best
/// candidate matching `target_os`/`target_arch` (if `include_same_or_older` is false, only > `current_version`).
pub fn extract_cdn_manifest_candidate(
    raw: &str,
    current_version: &str,
    include_beta: bool,
    target_os: &str,
    target_arch: &str,
    cdn_base_url: &str,
) -> Result<Option<CdnManifestCandidate>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Empty CDN manifest".to_string());
    }

    let _current = parse_release_version(current_version)
        .ok_or_else(|| format!("Invalid current version '{}'", current_version))?;

    if !trimmed.starts_with('{') {
        let ver = parse_release_version(trimmed)
            .ok_or_else(|| format!("Unrecognized CDN version payload '{}'", trimmed))?;
        if !include_beta && !ver.pre.is_empty() {
            return Ok(None);
        }
        let default_asset = default_cdn_asset_for(target_os, target_arch)
            .ok_or_else(|| format!("Unsupported OS '{}'", target_os))?;
        return Ok(Some(CdnManifestCandidate {
            version: ver,
            is_prerelease: !trimmed.trim().is_empty() && trimmed.contains('-'),
            date: None,
            body: None,
            asset_name: default_asset.to_string(),
            download_url: resolve_cdn_url(default_asset, cdn_base_url),
            sha256: None,
            commit: None,
        }));
    }

    let manifest: CdnManifest = serde_json::from_str(trimmed)
        .map_err(|e| format!("Invalid CDN launcher-version.json: {}", e))?;

    let mut candidates: Vec<CdnManifestCandidate> = Vec::new();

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
                    let download_url = resolve_cdn_url(url_str, cdn_base_url);
                    let asset_name = download_url
                        .rsplit('/')
                        .next()
                        .unwrap_or("VapourLauncher")
                        .to_string();
                    let sha256 = pick_platform_sha256(
                        manifest.windows_sha256.as_deref(),
                        manifest.linux_sha256.as_deref(),
                        manifest.macos_arm64_sha256.as_deref(),
                        manifest.macos_x86_64_sha256.as_deref(),
                        manifest.macos_sha256.as_deref(),
                        manifest.platforms.as_ref(),
                        manifest.sha256.as_deref(),
                        target_os,
                        target_arch,
                    );
                    candidates.push(CdnManifestCandidate {
                        version: ver,
                        is_prerelease: is_pre,
                        date: manifest.date.clone(),
                        body: manifest.body.clone(),
                        asset_name,
                        download_url,
                        sha256,
                        commit: manifest
                            .commit
                            .as_deref()
                            .and_then(|c| extract_commit_sha_from_text(Some(c))),
                    });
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
                    let download_url = resolve_cdn_url(url_str, cdn_base_url);
                    let asset_name = download_url
                        .rsplit('/')
                        .next()
                        .unwrap_or("VapourLauncher")
                        .to_string();
                    let sha256 = pick_platform_sha256(
                        manifest.windows_sha256.as_deref(),
                        manifest.linux_sha256.as_deref(),
                        manifest.macos_arm64_sha256.as_deref(),
                        manifest.macos_x86_64_sha256.as_deref(),
                        manifest.macos_sha256.as_deref(),
                        manifest.platforms.as_ref(),
                        manifest.sha256.as_deref(),
                        target_os,
                        target_arch,
                    );
                    candidates.push(CdnManifestCandidate {
                        version: ver,
                        is_prerelease: true,
                        date: manifest.date.clone(),
                        body: manifest.body.clone(),
                        asset_name,
                        download_url,
                        sha256,
                        commit: manifest
                            .commit
                            .as_deref()
                            .and_then(|c| extract_commit_sha_from_text(Some(c))),
                    });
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
                        let download_url = resolve_cdn_url(url_str, cdn_base_url);
                        let asset_name = download_url
                            .rsplit('/')
                            .next()
                            .unwrap_or("VapourLauncher")
                            .to_string();
                        let sha256 = pick_platform_sha256(
                            beta.windows_sha256.as_deref(),
                            beta.linux_sha256.as_deref(),
                            beta.macos_arm64_sha256.as_deref(),
                            beta.macos_x86_64_sha256.as_deref(),
                            beta.macos_sha256.as_deref(),
                            beta.platforms.as_ref(),
                            beta.sha256.as_deref(),
                            target_os,
                            target_arch,
                        );
                        candidates.push(CdnManifestCandidate {
                            version: ver,
                            is_prerelease: true,
                            date: beta.date.clone().or_else(|| manifest.date.clone()),
                            body: beta.body.clone().or_else(|| manifest.body.clone()),
                            asset_name,
                            download_url,
                            sha256,
                            commit: beta
                                .commit
                                .as_deref()
                                .and_then(|c| extract_commit_sha_from_text(Some(c)))
                                .or_else(|| {
                                    manifest
                                        .commit
                                        .as_deref()
                                        .and_then(|c| extract_commit_sha_from_text(Some(c)))
                                }),
                        });
                    }
                }
            }
        }
    }

    if candidates.is_empty() {
        return Err("CDN manifest did not contain a valid version for this platform".to_string());
    }

    Ok(candidates.into_iter().max_by(|a, b| a.version.cmp(&b.version)))
}

/// Parses a CDN `launcher-version.json` manifest (or plain version string) and checks
/// whether a newer launcher build is available for `target_os`/`target_arch`.
pub fn parse_cdn_manifest_update(
    raw: &str,
    current_version: &str,
    include_beta: bool,
    target_os: &str,
    target_arch: &str,
    cdn_base_url: &str,
) -> Result<Option<ResolvedGitHubUpdate>, String> {
    let current = parse_release_version(current_version)
        .ok_or_else(|| format!("Invalid current version '{}'", current_version))?;
    let Some(best) = extract_cdn_manifest_candidate(
        raw,
        current_version,
        include_beta,
        target_os,
        target_arch,
        cdn_base_url,
    )?
    else {
        return Ok(None);
    };

    if best.version <= current {
        return Ok(None);
    }

    Ok(Some(ResolvedGitHubUpdate {
        version: best.version.to_string(),
        tag: format!("v{}", best.version),
        date: best.date,
        body: best.body,
        asset_name: best.asset_name,
        download_url: best.download_url,
        fallback_download_url: None,
        html_url: cdn_base_url.to_string(),
        is_prerelease: best.is_prerelease,
        sha256: best.sha256,
        commit: best.commit,
        source: "cdn".to_string(),
    }))
}

#[derive(Clone, Debug, Default)]
pub struct CdnProbeResult {
    pub manifest: Option<CdnManifestCandidate>,
    pub default_asset_name: String,
    pub default_asset_url: String,
    pub sidecar_or_header_sha256: Option<String>,
    pub asset_exists_on_cdn: bool,
    pub last_modified_date: Option<String>,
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

fn local_update_state_path() -> PathBuf {
    LAUNCHER_DIRECTORY.root_dir().join(LOCAL_UPDATE_STATE_FILENAME)
}

pub fn read_local_update_state(path: &Path) -> Option<LocalUpdateState> {
    let raw = std::fs::read_to_string(path).ok()?;
    serde_json::from_str::<LocalUpdateState>(&raw).ok()
}

pub fn write_local_update_state(path: &Path, state: &LocalUpdateState) -> AppResult<()> {
    let json = serde_json::to_vec_pretty(state)?;
    write_atomic_sync(path, &json)
}

async fn detect_local_build_identity(
    current_version: &str,
) -> (Option<String>, Option<String>, Option<i64>) {
    let local_commit = option_env!("VAPOUR_BUILD_GIT_SHA")
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "unknown")
        .map(|s| s.to_ascii_lowercase());
    let local_build_unix = option_env!("VAPOUR_BUILD_UNIX_SECS")
        .and_then(|s| s.trim().parse::<i64>().ok())
        .filter(|v| *v > 0);

    // On Linux Portable AppImage, hashing $APPIMAGE gives the exact binary SHA-256 on disk.
    let mut local_sha256 = if let Some(appimage_os) = std::env::var_os("APPIMAGE") {
        let p = PathBuf::from(appimage_os);
        if p.is_file() {
            calculate_sha256_from_file(&p)
                .await
                .ok()
                .and_then(|s| normalize_sha256(&s))
        } else {
            None
        }
    } else {
        None
    };

    let mut persisted_commit = local_commit;
    if local_sha256.is_none() || persisted_commit.is_none() {
        if let Some(state) = read_local_update_state(&local_update_state_path()) {
            if state.version == current_version {
                if local_sha256.is_none() {
                    local_sha256 = normalize_sha256(&state.sha256);
                }
                if persisted_commit.is_none() {
                    persisted_commit = state.commit.and_then(|c| extract_commit_sha_from_text(Some(&c)));
                }
            }
        }
    }

    (local_sha256, persisted_commit, local_build_unix)
}

/// Reconciles CDN metadata/checksums against GitHub Releases (using GitHub's native SHA-256 digest
/// to verify whether CDN hosts the newest build or if GitHub has a newer release) and determines
/// whether the resulting build is newer than the currently running launcher.
pub fn select_update_with_sha256(
    current_version: &str,
    local_sha256: Option<&str>,
    local_commit: Option<&str>,
    local_build_unix: Option<i64>,
    cdn_probe: Option<&CdnProbeResult>,
    github_candidate: Option<&ResolvedGitHubUpdate>,
    cdn_base_url: &str,
) -> Option<ResolvedGitHubUpdate> {
    let current = parse_release_version(current_version)?;
    let norm_local_sha = local_sha256.and_then(normalize_sha256);
    let norm_local_commit = local_commit.and_then(|c| extract_commit_sha_from_text(Some(c)));

    let cdn_candidate = cdn_probe.and_then(|probe| {
        let header_sha = probe.sidecar_or_header_sha256.as_deref().and_then(normalize_sha256);
        if let Some(ref m) = probe.manifest {
            let eff_sha = m.sha256.clone().or_else(|| header_sha.clone());
            Some((
                m.version.clone(),
                ResolvedGitHubUpdate {
                    version: m.version.to_string(),
                    tag: format!("v{}", m.version),
                    date: m.date.clone().or_else(|| probe.last_modified_date.clone()),
                    body: m.body.clone(),
                    asset_name: m.asset_name.clone(),
                    download_url: m.download_url.clone(),
                    fallback_download_url: None,
                    html_url: cdn_base_url.to_string(),
                    is_prerelease: m.is_prerelease,
                    sha256: eff_sha,
                    commit: m.commit.clone(),
                    source: "cdn".to_string(),
                },
                probe.asset_exists_on_cdn || m.sha256.is_some() || header_sha.is_some(),
            ))
        } else if probe.asset_exists_on_cdn && header_sha.is_some() {
            // CDN holds the installer + SHA-256 directly without launcher-version.json.
            let inferred_ver = github_candidate
                .and_then(|gh| parse_release_version(&gh.version))
                .unwrap_or_else(|| current.clone());
            Some((
                inferred_ver.clone(),
                ResolvedGitHubUpdate {
                    version: inferred_ver.to_string(),
                    tag: github_candidate
                        .map(|gh| gh.tag.clone())
                        .unwrap_or_else(|| format!("v{}", inferred_ver)),
                    date: probe.last_modified_date.clone(),
                    body: github_candidate.and_then(|gh| gh.body.clone()),
                    asset_name: probe.default_asset_name.clone(),
                    download_url: probe.default_asset_url.clone(),
                    fallback_download_url: None,
                    html_url: cdn_base_url.to_string(),
                    is_prerelease: github_candidate.is_some_and(|gh| gh.is_prerelease),
                    sha256: header_sha,
                    commit: None,
                    source: "cdn".to_string(),
                },
                true,
            ))
        } else {
            None
        }
    });

    let gh_parsed = github_candidate.and_then(|gh| {
        parse_release_version(&gh.version).map(|v| (v, gh.clone()))
    });

    let chosen: Option<ResolvedGitHubUpdate> = match (cdn_candidate, gh_parsed) {
        (Some((cdn_ver, mut cdn_u, cdn_usable)), Some((gh_ver, mut gh_u))) => {
            let cdn_sha = cdn_u.sha256.as_deref().and_then(normalize_sha256);
            let gh_sha = gh_u.sha256.as_deref().and_then(normalize_sha256);

            if cdn_ver > gh_ver {
                if cdn_usable {
                    Some(cdn_u)
                } else {
                    Some(gh_u)
                }
            } else if gh_ver > cdn_ver {
                // GitHub has a newer semver: check whether GitHub's SHA-256 matches CDN's asset.
                if let (Some(cs), Some(gs)) = (cdn_sha.as_ref(), gh_sha.as_ref()) {
                    if cs == gs && cdn_usable {
                        cdn_u.version = gh_u.version.clone();
                        cdn_u.tag = gh_u.tag.clone();
                        cdn_u.date = gh_u.date.clone().or(cdn_u.date);
                        cdn_u.body = gh_u.body.clone().or(cdn_u.body);
                        cdn_u.commit = gh_u.commit.clone().or(cdn_u.commit);
                        cdn_u.sha256 = Some(gs.clone());
                        cdn_u.fallback_download_url = Some(gh_u.download_url.clone());
                        cdn_u.is_prerelease = gh_u.is_prerelease;
                        Some(cdn_u)
                    } else {
                        Some(gh_u)
                    }
                } else {
                    Some(gh_u)
                }
            } else {
                // Same semver on both GitHub & CDN: use SHA-256 (provided by GitHub) + date to compare.
                match (cdn_sha.as_ref(), gh_sha.as_ref()) {
                    (Some(cs), Some(gs)) if cs == gs && cdn_usable => {
                        cdn_u.commit = gh_u.commit.clone().or(cdn_u.commit);
                        cdn_u.body = gh_u.body.clone().or(cdn_u.body);
                        cdn_u.date = gh_u.date.clone().or(cdn_u.date);
                        cdn_u.fallback_download_url = Some(gh_u.download_url.clone());
                        cdn_u.sha256 = Some(gs.clone());
                        Some(cdn_u)
                    }
                    (Some(_cs), Some(_gs)) => {
                        let cdn_ts = parse_rfc3339_unix(cdn_u.date.as_deref()).unwrap_or(0);
                        let gh_ts = parse_rfc3339_unix(gh_u.date.as_deref()).unwrap_or(0);
                        if cdn_ts > gh_ts && cdn_usable {
                            Some(cdn_u)
                        } else {
                            gh_u.fallback_download_url = None;
                            Some(gh_u)
                        }
                    }
                    (None, Some(_gs)) => Some(gh_u),
                    (Some(_cs), None) if cdn_usable => Some(cdn_u),
                    _ => Some(gh_u),
                }
            }
        }
        (Some((_, cdn_u, true)), None) => Some(cdn_u),
        (None, Some((_, gh_u))) => Some(gh_u),
        (None, None) | (Some((_, _, false)), None) => None,
    };

    let candidate = chosen?;
    let candidate_ver = parse_release_version(&candidate.version)?;

    if candidate_ver > current {
        if let (Some(ls), Some(cs)) = (norm_local_sha.as_ref(), candidate.sha256.as_ref()) {
            if ls == cs {
                return None;
            }
        }
        return Some(candidate);
    }

    if candidate_ver < current {
        return None;
    }

    // Same semver version: check SHA-256 / commit identity to detect newer builds cleanly.
    if let (Some(ls), Some(cs)) = (norm_local_sha.as_ref(), candidate.sha256.as_ref()) {
        if ls == cs {
            return None;
        }
        if norm_local_commit.is_some() && norm_local_commit == candidate.commit {
            return None;
        }
        let candidate_ts = parse_rfc3339_unix(candidate.date.as_deref());
        let is_not_older = match (candidate_ts, local_build_unix) {
            (Some(ct), Some(lt)) => ct + 120 >= lt,
            _ => true,
        };
        if is_not_older {
            return Some(candidate);
        }
        return None;
    }

    // Without a local binary SHA-256 (e.g. initial manual Windows install), only treat same-version
    // remote build as newer when commit changed AND release was published well after compile time.
    if candidate.sha256.is_some() {
        if let (Some(lc), Some(rc), Some(ct), Some(lt)) = (
            norm_local_commit.as_ref(),
            candidate.commit.as_ref(),
            parse_rfc3339_unix(candidate.date.as_deref()),
            local_build_unix,
        ) {
            if lc != rc && ct > lt + 600 {
                return Some(candidate);
            }
        }
    }

    None
}

async fn fetch_sha256_text_url(url: &str, current_version: &str) -> Option<String> {
    let resp = HTTP_CLIENT
        .get(url)
        .timeout(Duration::from_secs(6))
        .header(
            reqwest::header::USER_AGENT,
            format!("VapourLauncher/{}", current_version),
        )
        .header(reqwest::header::CACHE_CONTROL, "no-cache")
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let text = resp.text().await.ok()?;
    normalize_sha256(&text)
}

async fn fetch_cdn_probe(
    current_version: &str,
    is_beta_channel: bool,
) -> CdnProbeResult {
    let manifest_url = std::env::var("VAPOUR_UPDATE_MANIFEST_URL")
        .unwrap_or_else(|_| DEFAULT_CDN_MANIFEST_URL.to_string());
    let base_url = std::env::var("VAPOUR_UPDATE_CDN_BASE_URL")
        .unwrap_or_else(|_| DEFAULT_CDN_BASE_URL.to_string());

    let default_asset_name =
        default_cdn_asset_for(std::env::consts::OS, std::env::consts::ARCH)
            .unwrap_or("VapourLauncher-Windows-setup.exe")
            .to_string();
    let default_asset_url = resolve_cdn_url(&default_asset_name, &base_url);
    let sidecar_sha_url = format!("{}.sha256", default_asset_url);

    let manifest_fut = async {
        let resp = HTTP_CLIENT
            .get(&manifest_url)
            .timeout(Duration::from_secs(8))
            .header(
                reqwest::header::USER_AGENT,
                format!("VapourLauncher/{}", current_version),
            )
            .header(reqwest::header::CACHE_CONTROL, "no-cache")
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let text = resp.text().await.ok()?;
        extract_cdn_manifest_candidate(
            &text,
            current_version,
            is_beta_channel,
            std::env::consts::OS,
            std::env::consts::ARCH,
            &base_url,
        )
        .ok()
        .flatten()
    };

    let sidecar_fut = fetch_sha256_text_url(&sidecar_sha_url, current_version);

    let head_fut = async {
        let Ok(resp) = HTTP_CLIENT
            .head(&default_asset_url)
            .timeout(Duration::from_secs(6))
            .header(
                reqwest::header::USER_AGENT,
                format!("VapourLauncher/{}", current_version),
            )
            .send()
            .await
        else {
            return (false, None, None);
        };
        if !resp.status().is_success() {
            return (false, None, None);
        }
        let headers = resp.headers();
        let header_sha = headers
            .get("x-amz-checksum-sha256")
            .or_else(|| headers.get("x-amz-meta-sha256"))
            .or_else(|| headers.get("x-checksum-sha256"))
            .and_then(|v| v.to_str().ok())
            .and_then(normalize_sha256);
        let last_mod = headers
            .get(reqwest::header::LAST_MODIFIED)
            .and_then(|v| v.to_str().ok())
            .and_then(|raw| chrono::DateTime::parse_from_rfc2822(raw).ok())
            .map(|dt| dt.to_rfc3339());
        (true, header_sha, last_mod)
    };

    let (manifest, sidecar_sha, (head_ok, head_sha, last_modified_date)) =
        tokio::join!(manifest_fut, sidecar_fut, head_fut);

    let target_url = manifest
        .as_ref()
        .map(|m| m.download_url.clone())
        .unwrap_or_else(|| default_asset_url.clone());

    let resolved_sidecar_or_header_sha = if target_url != default_asset_url {
        fetch_sha256_text_url(&format!("{}.sha256", target_url), current_version)
            .await
            .or(sidecar_sha)
            .or(head_sha)
    } else {
        sidecar_sha.or(head_sha)
    };

    CdnProbeResult {
        manifest,
        default_asset_name,
        default_asset_url,
        sidecar_or_header_sha256: resolved_sidecar_or_header_sha,
        asset_exists_on_cdn: head_ok,
        last_modified_date,
    }
}

async fn fetch_github_release_candidate(
    current_version: &str,
    is_beta_channel: bool,
) -> AppResult<Option<ResolvedGitHubUpdate>> {
    let releases_url = std::env::var("VAPOUR_UPDATE_RELEASES_URL")
        .unwrap_or_else(|_| DEFAULT_GITHUB_RELEASES_URL.to_string());

    let response = HTTP_CLIENT
        .get(&releases_url)
        .timeout(UPDATE_CHECK_TIMEOUT)
        .header(
            reqwest::header::USER_AGENT,
            format!("VapourLauncher/{}", current_version),
        )
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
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

    let mut candidate = select_latest_github_release(
        &releases,
        current_version,
        is_beta_channel,
        std::env::consts::OS,
        std::env::consts::ARCH,
    );

    // Fallback: if GitHub's asset.digest field was omitted, check `.sha256` sidecar release asset.
    if let Some(ref mut resolved) = candidate {
        if resolved.sha256.is_none() {
            if let Some(release) = releases.iter().find(|r| r.tag_name == resolved.tag) {
                let sidecar_name = format!("{}.sha256", resolved.asset_name);
                if let Some(sidecar_asset) = release.assets.iter().find(|a| a.name == sidecar_name) {
                    resolved.sha256 =
                        fetch_sha256_text_url(&sidecar_asset.browser_download_url, current_version)
                            .await;
                }
            }
        }
    }

    Ok(candidate)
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
    let cdn_base = std::env::var("VAPOUR_UPDATE_CDN_BASE_URL")
        .unwrap_or_else(|_| DEFAULT_CDN_BASE_URL.to_string());

    let ((local_sha256, local_commit, local_build_unix), cdn_probe, gh_result) = tokio::join!(
        detect_local_build_identity(&current_version),
        fetch_cdn_probe(&current_version, is_beta_channel),
        fetch_github_release_candidate(&current_version, is_beta_channel),
    );

    let github_candidate = match gh_result {
        Ok(c) => c,
        Err(e) => {
            if cdn_probe.manifest.is_none() && cdn_probe.sidecar_or_header_sha256.is_none() {
                return Err(e);
            }
            debug!(
                "[Updater] GitHub release check failed ({}); using CDN metadata",
                e
            );
            None
        }
    };

    let resolved = select_update_with_sha256(
        &current_version,
        local_sha256.as_deref(),
        local_commit.as_deref(),
        local_build_unix,
        Some(&cdn_probe),
        github_candidate.as_ref(),
        &cdn_base,
    );

    if let Some(ref update) = resolved {
        info!(
            "[Updater] Update {} available via {} (current {}, channel {}, sha256 {:?})",
            update.version, update.source, current_version, channel, update.sha256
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

async fn download_and_verify_bytes(
    app_handle: &AppHandle,
    url: &str,
    current_version: &str,
    target_version: &str,
    expected_sha256: Option<&str>,
) -> AppResult<(Vec<u8>, String)> {
    let mut response = HTTP_CLIENT
        .get(url)
        .timeout(Duration::from_secs(300))
        .header(
            reqwest::header::USER_AGENT,
            format!("VapourLauncher/{}", current_version),
        )
        .send()
        .await
        .map_err(|e| AppError::Other(format!("Update download failed: {}", e)))?;

    if !response.status().is_success() {
        return Err(AppError::Other(format!(
            "Download failed with HTTP {}",
            response.status()
        )));
    }

    let total_bytes = response.content_length();
    let mut bytes = Vec::with_capacity(total_bytes.unwrap_or(0) as usize);
    let mut downloaded: u64 = 0;

    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| AppError::Other(format!("Update download stream error: {}", e)))?
    {
        downloaded += chunk.len() as u64;
        bytes.extend_from_slice(&chunk);
        if let Some(total) = total_bytes {
            emit_status(
                app_handle,
                "downloading",
                format!(
                    "Downloading v{} ({:.1} MB)...",
                    target_version,
                    downloaded as f64 / 1_048_576.0
                ),
                Some((downloaded, total)),
            );
        } else {
            emit_status(
                app_handle,
                "downloading",
                format!("Downloading v{} ({} bytes)...", target_version, downloaded),
                None,
            );
        }
    }

    if bytes.is_empty() {
        return Err(AppError::Other(
            "Downloaded update file was empty.".to_string(),
        ));
    }

    validate_asset_bytes(std::env::consts::OS, &bytes)?;

    let actual_sha256 = calculate_sha256_from_bytes(&bytes);
    if let Some(expected) = expected_sha256.and_then(normalize_sha256) {
        if actual_sha256 != expected {
            return Err(AppError::Other(format!(
                "SHA-256 verification failed for {}: expected {}, got {}",
                url, expected, actual_sha256
            )));
        }
    }

    Ok((bytes, actual_sha256))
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
    let expected_sha = update.sha256.as_deref();

    let (bytes, actual_sha256) = match download_and_verify_bytes(
        app_handle,
        &update.download_url,
        &current_version,
        &update.version,
        expected_sha,
    )
    .await
    {
        Ok(ok) => ok,
        Err(primary_err) => {
            if let Some(ref fallback_url) = update.fallback_download_url {
                warn!(
                    "[Updater] Primary download failed SHA-256/fetch ({}); trying fallback {}",
                    primary_err, fallback_url
                );
                match download_and_verify_bytes(
                    app_handle,
                    fallback_url,
                    &current_version,
                    &update.version,
                    expected_sha,
                )
                .await
                {
                    Ok(ok) => ok,
                    Err(fallback_err) => {
                        let msg = fallback_err.to_string();
                        emit_status(app_handle, "error", msg, None);
                        return Err(fallback_err);
                    }
                }
            } else {
                let msg = primary_err.to_string();
                emit_status(app_handle, "error", msg, None);
                return Err(primary_err);
            }
        }
    };

    let installed_state = LocalUpdateState {
        version: update.version.clone(),
        sha256: actual_sha256,
        commit: update.commit.clone(),
        updated_at: chrono::Utc::now().to_rfc3339(),
    };
    if let Err(e) = write_local_update_state(&local_update_state_path(), &installed_state) {
        warn!("[Updater] Could not persist updater state before install: {}", e);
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
