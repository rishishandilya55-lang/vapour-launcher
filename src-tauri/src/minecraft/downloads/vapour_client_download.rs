use crate::config::{ProjectDirsExt, HTTP_CLIENT, LAUNCHER_DIRECTORY};
use crate::error::{AppError, Result};
use crate::integrations::modrinth::{self, ModrinthFile, ModrinthVersion, ModrinthVersionType};
use crate::state::event_state::{EventPayload, EventType};
use crate::state::profile_state::{Mod, ModSource, Profile};
use crate::state::state_manager::State;
use crate::utils::download_utils::{DownloadConfig, DownloadUtils};
use crate::utils::file_utils::write_atomic;
use crate::utils::hash_utils::{calculate_md5_from_file, calculate_sha256_from_file};
use crate::utils::import_safety::safe_file_component;
use chrono::Utc;
use futures::stream::StreamExt;
use log::{debug, info, warn};
use once_cell::sync::Lazy;
use reqwest::header::{CACHE_CONTROL, CONTENT_LENGTH, CONTENT_RANGE, ETAG, LAST_MODIFIED, RANGE, USER_AGENT};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use std::time::Duration;
use tokio::fs;
use tokio::io::AsyncWriteExt;
use url::Url;
use uuid::Uuid;

pub const DEFAULT_CDN_BASE_URL: &str = "https://cdn.vapourclient.bond";
pub const DEFAULT_VERSIONS_API_URL: &str = "https://cdn.vapourclient.bond/api/versions";
pub const R2_VERSIONS_PREFIX: &str = "launcher/versions/";
pub const VAPOUR_LOADER: &str = "fabric";

pub const FABRIC_API_PROJECT_ID: &str = "P7dR8mSH";
pub const OWO_LIB_PROJECT_ID: &str = "ccKDOlHs";
pub const FABRIC_API_CF_PROJECT_ID: &str = "306612";
pub const OWO_LIB_CF_PROJECT_ID: &str = "532610";

const VAPOUR_CACHE_DIR: &str = "vapour_cache";
const DISCOVERED_CACHE_FILENAME: &str = "discovered_versions.json";
const INSTANCE_MANAGED_MARKER: &str = ".vapour-managed.json";
const MOD_CACHE_DIR: &str = "mod_cache";
const HEAD_TIMEOUT: Duration = Duration::from_secs(6);
const API_TIMEOUT: Duration = Duration::from_secs(10);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(120);

static DISCOVERED_CACHE_MEM: Lazy<RwLock<Option<Vec<DiscoveredVapourVersion>>>> =
    Lazy::new(|| RwLock::new(None));

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredVapourVersion {
    pub id: String,
    pub filename: String,
    pub url: String,
    #[serde(default)]
    pub size: Option<u64>,
    #[serde(default)]
    pub etag: Option<String>,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub md5: Option<String>,
    #[serde(default)]
    pub uploaded: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VapourVersionCatalogCache {
    #[serde(default)]
    pub versions: Vec<DiscoveredVapourVersion>,
    #[serde(default)]
    pub last_synced_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VapourVersionStatusItem {
    pub id: String,
    pub filename: String,
    pub url: String,
    pub size: Option<u64>,
    pub etag: Option<String>,
    pub sha256: Option<String>,
    pub md5: Option<String>,
    pub uploaded: Option<String>,
    pub cached: bool,
    pub installed: bool,
    pub update_available: bool,
    pub local_size: Option<u64>,
    pub profile_id: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VapourVersionDiscoveryState {
    pub versions: Vec<VapourVersionStatusItem>,
    pub new_versions: Vec<String>,
    pub from_cache: bool,
    pub online: bool,
    pub last_synced_at: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CachedRemoteMeta {
    pub url: String,
    pub etag: Option<String>,
    pub sha256: Option<String>,
    pub md5: Option<String>,
    pub last_modified: Option<String>,
    pub content_length: Option<u64>,
    pub checked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VapourCdnStatus {
    pub mc_version: Option<String>,
    pub online: bool,
    pub cdn_url: String,
    pub jar_url: String,
    pub status_code: Option<u16>,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub content_length: Option<u64>,
    pub local_cached: bool,
    pub local_size: Option<u64>,
    pub update_available: bool,
    pub checked_at: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedModrinthDep {
    pub slug: String,
    pub project_id: String,
    pub version_id: String,
    pub version_number: String,
    pub filename: String,
    pub download_url: String,
    pub sha1: Option<String>,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct CachedDependencyCatalog {
    pub minecraft_version: String,
    pub loader: String,
    pub updated_at: String,
    pub dependencies: Vec<ResolvedModrinthDep>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct InstanceManagedState {
    pub files: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct PreparedVapourMods {
    pub installed_filenames: Vec<String>,
    pub excluded_project_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ExistingVapourDeps {
    pub has_fabric_api: bool,
    pub has_owo_lib: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawWorkerResponse {
    #[serde(default)]
    versions: Vec<RawWorkerVersion>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawWorkerVersion {
    id: String,
    #[serde(default)]
    filename: Option<String>,
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    size: Option<u64>,
    #[serde(default)]
    etag: Option<String>,
    #[serde(default)]
    sha256: Option<String>,
    #[serde(default)]
    md5: Option<String>,
    #[serde(default)]
    uploaded: Option<String>,
}

#[derive(Debug, Clone)]
struct RemoteHeaders {
    status_code: u16,
    etag: Option<String>,
    sha256: Option<String>,
    last_modified: Option<String>,
    content_length: Option<u64>,
}

/// Parses a numeric Minecraft version into components (e.g. `1.21.4` -> `[1, 21, 4]`).
/// Strictly rejects non-numeric strings, pre-release escapes, slashes, or path traversal.
pub fn parse_mc_version_parts(version: &str) -> Option<Vec<u64>> {
    if version.is_empty()
        || version.contains('/')
        || version.contains('\\')
        || version.contains("..")
        || version.chars().any(char::is_whitespace)
    {
        return None;
    }

    let segments: Vec<&str> = version.split('.').collect();
    if !(2..=4).contains(&segments.len()) {
        return None;
    }

    let mut out = Vec::with_capacity(segments.len());
    for seg in segments {
        if seg.is_empty() || (seg.len() > 1 && seg.starts_with('0')) {
            return None;
        }
        let num = seg.parse::<u64>().ok()?;
        out.push(num);
    }
    Some(out)
}

pub fn is_valid_mc_version_id(version: &str) -> bool {
    parse_mc_version_parts(version).is_some()
}

/// Semantic component ordering (descending: newest first, e.g. `1.21.11` > `1.21.4` > `1.21.1` > `1.21`).
pub fn compare_mc_versions_desc(a: &str, b: &str) -> std::cmp::Ordering {
    match (parse_mc_version_parts(a), parse_mc_version_parts(b)) {
        (Some(pa), Some(pb)) => {
            let max_len = pa.len().max(pb.len());
            for i in 0..max_len {
                let va = pa.get(i).copied().unwrap_or(0);
                let vb = pb.get(i).copied().unwrap_or(0);
                if va != vb {
                    return vb.cmp(&va);
                }
            }
            pb.len().cmp(&pa.len())
        }
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => b.cmp(a),
    }
}

pub fn jar_filename_for(mc_version: &str) -> Result<String> {
    if !is_valid_mc_version_id(mc_version) {
        return Err(AppError::Other(format!(
            "Invalid Minecraft version identifier '{}'",
            mc_version
        )));
    }
    let name = format!("vapour-{}.jar", mc_version);
    safe_file_component(&name)
}

fn configured_cdn_base_url() -> String {
    std::env::var("VAPOUR_CDN_URL")
        .unwrap_or_else(|_| DEFAULT_CDN_BASE_URL.to_string())
        .trim()
        .trim_end_matches('/')
        .to_string()
}

fn configured_versions_api_url() -> String {
    std::env::var("VAPOUR_VERSIONS_API_URL")
        .unwrap_or_else(|_| DEFAULT_VERSIONS_API_URL.to_string())
        .trim()
        .to_string()
}

fn is_loopback_host(host: Option<&str>) -> bool {
    matches!(host, Some("127.0.0.1") | Some("localhost") | Some("::1"))
}

pub fn validate_endpoint_url(raw: &str) -> Result<Url> {
    let parsed = Url::parse(raw.trim())
        .map_err(|e| AppError::Other(format!("Invalid endpoint URL '{}': {}", raw, e)))?;
    if parsed.scheme() == "https" {
        return Ok(parsed);
    }
    if parsed.scheme() == "http" && is_loopback_host(parsed.host_str()) {
        return Ok(parsed);
    }
    Err(AppError::Other(format!(
        "Refusing insecure non-HTTPS endpoint URL '{}'",
        raw
    )))
}

pub fn canonical_jar_url_for(cdn_base: &str, mc_version: &str) -> Result<String> {
    let base = validate_endpoint_url(cdn_base)?;
    let filename = jar_filename_for(mc_version)?;
    let base_str = format!("{}{}", base.origin().ascii_serialization(), base.path().trim_end_matches('/'));
    Ok(format!("{}/{}{}", base_str, R2_VERSIONS_PREFIX, filename))
}

fn validate_worker_download_url(raw_url: &str, expected_cdn_base: &str, mc_version: &str) -> Result<String> {
    let base = validate_endpoint_url(expected_cdn_base)?;
    let candidate = validate_endpoint_url(raw_url)?;

    if candidate.scheme() != base.scheme()
        || candidate.host_str() != base.host_str()
        || candidate.port_or_known_default() != base.port_or_known_default()
    {
        return Err(AppError::Other(format!(
            "Untrusted download origin in Worker response: {}",
            raw_url
        )));
    }

    let expected_url = canonical_jar_url_for(expected_cdn_base, mc_version)?;
    let expected_parsed = Url::parse(&expected_url)
        .map_err(|e| AppError::Other(format!("Canonical URL error: {}", e)))?;

    if candidate.path() != expected_parsed.path() {
        return Err(AppError::Other(format!(
            "Unexpected download path '{}' for version {}",
            candidate.path(),
            mc_version
        )));
    }

    Ok(expected_url)
}

fn normalize_hex_hash(raw: Option<&str>, expected_len: usize) -> Option<String> {
    let val = raw?.trim().to_ascii_lowercase();
    if val.len() == expected_len && val.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(val)
    } else {
        None
    }
}

fn clean_etag(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?
        .trim()
        .trim_start_matches("W/")
        .trim_matches('"')
        .trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// Validates Worker `/api/versions` JSON response strictly against expected filenames,
/// semantic MC version IDs, and trusted CDN origin/paths. Never trusts arbitrary URLs.
pub fn validate_and_normalize_worker_response(
    raw_json: &str,
    expected_cdn_base: &str,
) -> Result<Vec<DiscoveredVapourVersion>> {
    validate_endpoint_url(expected_cdn_base)?;
    let parsed: RawWorkerResponse = serde_json::from_str(raw_json)
        .map_err(|e| AppError::Other(format!("Invalid Worker versions JSON: {}", e)))?;

    let mut dedup: HashMap<String, DiscoveredVapourVersion> = HashMap::new();

    for entry in parsed.versions {
        let id = entry.id.trim();
        if !is_valid_mc_version_id(id) {
            warn!("[Vapour Discovery] Ignoring invalid version id '{}'", entry.id);
            continue;
        }

        let expected_filename = match jar_filename_for(id) {
            Ok(name) => name,
            Err(_) => continue,
        };

        if let Some(ref provided_name) = entry.filename {
            if provided_name.trim() != expected_filename {
                warn!(
                    "[Vapour Discovery] Ignoring mismatched filename '{}' for version '{}'",
                    provided_name, id
                );
                continue;
            }
        }

        let canonical_url = match entry.url.as_deref() {
            Some(url_str) => match validate_worker_download_url(url_str, expected_cdn_base, id) {
                Ok(u) => u,
                Err(err) => {
                    warn!("[Vapour Discovery] Rejected untrusted URL for {}: {}", id, err);
                    continue;
                }
            },
            None => canonical_jar_url_for(expected_cdn_base, id)?,
        };

        let etag = clean_etag(entry.etag.as_deref());
        let sha256 = normalize_hex_hash(entry.sha256.as_deref(), 64);
        let md5 = normalize_hex_hash(entry.md5.as_deref(), 32)
            .or_else(|| etag.as_deref().and_then(|e| normalize_hex_hash(Some(e), 32)));

        let item = DiscoveredVapourVersion {
            id: id.to_string(),
            filename: expected_filename,
            url: canonical_url,
            size: entry.size,
            etag,
            sha256,
            md5,
            uploaded: entry.uploaded,
        };

        match dedup.get(id) {
            None => {
                dedup.insert(id.to_string(), item);
            }
            Some(prev) => {
                let is_newer = match (&item.uploaded, &prev.uploaded) {
                    (Some(a), Some(b)) => a > b,
                    (Some(_), None) => true,
                    _ => false,
                };
                if is_newer {
                    dedup.insert(id.to_string(), item);
                }
            }
        }
    }

    let mut list: Vec<DiscoveredVapourVersion> = dedup.into_values().collect();
    list.sort_by(|a, b| compare_mc_versions_desc(&a.id, &b.id));
    Ok(list)
}

fn is_fabric_api_filename(filename: &str) -> bool {
    let lower = filename.to_ascii_lowercase();
    lower.ends_with(".jar")
        && (lower.starts_with("fabric-api-") || lower == "fabric-api.jar")
}

fn is_owo_lib_filename(filename: &str) -> bool {
    let lower = filename.to_ascii_lowercase();
    lower.ends_with(".jar")
        && (lower.starts_with("owo-lib-")
            || lower.starts_with("owo_lib-")
            || lower == "owo-lib.jar")
}

fn classify_mod_entry(entry: &Mod) -> ExistingVapourDeps {
    if !entry.enabled {
        return ExistingVapourDeps::default();
    }

    let mut found = ExistingVapourDeps::default();
    match &entry.source {
        ModSource::Modrinth {
            project_id,
            file_name,
            ..
        } => {
            if project_id == FABRIC_API_PROJECT_ID || is_fabric_api_filename(file_name) {
                found.has_fabric_api = true;
            }
            if project_id == OWO_LIB_PROJECT_ID || is_owo_lib_filename(file_name) {
                found.has_owo_lib = true;
            }
        }
        ModSource::CurseForge {
            project_id,
            file_name,
            ..
        } => {
            if project_id == FABRIC_API_CF_PROJECT_ID || is_fabric_api_filename(file_name) {
                found.has_fabric_api = true;
            }
            if project_id == OWO_LIB_CF_PROJECT_ID || is_owo_lib_filename(file_name) {
                found.has_owo_lib = true;
            }
        }
        ModSource::Local { file_name } => {
            found.has_fabric_api |= is_fabric_api_filename(file_name);
            found.has_owo_lib |= is_owo_lib_filename(file_name);
        }
        ModSource::Url {
            file_name: Some(file_name),
            ..
        } => {
            found.has_fabric_api |= is_fabric_api_filename(file_name);
            found.has_owo_lib |= is_owo_lib_filename(file_name);
        }
        _ => {}
    }

    if let Some(override_name) = &entry.file_name_override {
        found.has_fabric_api |= is_fabric_api_filename(override_name);
        found.has_owo_lib |= is_owo_lib_filename(override_name);
    }
    found
}

/// Checks if `mc_version` + `loader` matches any currently known discovered Vapour version (or cached JAR).
pub fn is_vapour_supported_profile_for(
    profile: &Profile,
    supported_versions: &[String],
) -> bool {
    profile.loader.as_str().eq_ignore_ascii_case(VAPOUR_LOADER)
        && is_valid_mc_version_id(&profile.game_version)
        && supported_versions.iter().any(|v| v == &profile.game_version)
}

/// Checks if `profile` matches the launcher's dynamically discovered Vapour versions (or local cache / standard profile).
pub fn is_vapour_supported_profile(profile: &Profile) -> bool {
    if !profile.loader.as_str().eq_ignore_ascii_case(VAPOUR_LOADER)
        || !is_valid_mc_version_id(&profile.game_version)
    {
        return false;
    }
    if profile.is_standard_version {
        return true;
    }
    VapourClientDownloadService::is_vapour_target(&profile.game_version, profile.loader.as_str())
}

/// Decides whether Vapour Client JAR should be injected into `profile`.
/// Official Vapour standard profiles always opt in; user profiles and modpacks
/// require explicit opt-in (`use_vapour_client == Some(true)`).
pub fn should_inject_vapour_client_for(
    profile: &Profile,
    supported_versions: &[String],
) -> bool {
    is_vapour_supported_profile_for(profile, supported_versions)
        && (profile.is_standard_version || profile.use_vapour_client == Some(true))
}

pub fn should_inject_vapour_client(profile: &Profile) -> bool {
    is_vapour_supported_profile(profile)
        && (profile.is_standard_version || profile.use_vapour_client == Some(true))
}

/// Detects whether `fabric-api` or `owo-lib` are already supplied by the profile or unmanaged `mods/` JARs.
pub fn detect_existing_deps_from_profile(
    profile: &Profile,
    unmanaged_mod_filenames: &[String],
) -> ExistingVapourDeps {
    let mut deps = ExistingVapourDeps::default();
    for entry in &profile.mods {
        let hit = classify_mod_entry(entry);
        deps.has_fabric_api |= hit.has_fabric_api;
        deps.has_owo_lib |= hit.has_owo_lib;
    }
    for filename in unmanaged_mod_filenames {
        deps.has_fabric_api |= is_fabric_api_filename(filename);
        deps.has_owo_lib |= is_owo_lib_filename(filename);
    }
    deps
}

pub fn set_memory_discovered_versions(versions: Vec<DiscoveredVapourVersion>) {
    if let Ok(mut guard) = DISCOVERED_CACHE_MEM.write() {
        *guard = Some(versions);
    }
}

pub fn get_memory_discovered_versions() -> Vec<DiscoveredVapourVersion> {
    if let Ok(guard) = DISCOVERED_CACHE_MEM.read() {
        if let Some(ref list) = *guard {
            return list.clone();
        }
    }
    let cache = VapourClientDownloadService::load_discovered_cache_sync();
    set_memory_discovered_versions(cache.versions.clone());
    cache.versions
}

pub struct VapourClientDownloadService;

impl VapourClientDownloadService {
    pub fn cache_dir() -> PathBuf {
        LAUNCHER_DIRECTORY.meta_dir().join(VAPOUR_CACHE_DIR)
    }

    pub fn cached_client_jar_path_for(mc_version: &str) -> Result<PathBuf> {
        Ok(Self::cache_dir().join(jar_filename_for(mc_version)?))
    }

    pub fn cached_client_jar_path_in(cache_dir: &Path, mc_version: &str) -> Result<PathBuf> {
        Ok(cache_dir.join(jar_filename_for(mc_version)?))
    }

    fn client_meta_path_in(cache_dir: &Path, mc_version: &str) -> Result<PathBuf> {
        Ok(cache_dir.join(format!("vapour-{}.meta.json", jar_filename_for(mc_version)?)))
    }

    fn deps_catalog_path_in(cache_dir: &Path, mc_version: &str) -> Result<PathBuf> {
        if !is_valid_mc_version_id(mc_version) {
            return Err(AppError::Other(format!("Invalid MC version '{}'", mc_version)));
        }
        Ok(cache_dir.join(format!("modrinth_deps_{}.json", mc_version)))
    }

    fn discovered_cache_path_in(cache_dir: &Path) -> PathBuf {
        cache_dir.join(DISCOVERED_CACHE_FILENAME)
    }

    fn mod_cache_dir() -> PathBuf {
        LAUNCHER_DIRECTORY.meta_dir().join(MOD_CACHE_DIR)
    }

    /// Checks synchronously whether `(mc_version, loader)` matches any dynamically discovered
    /// or locally cached Vapour client build.
    pub fn is_vapour_target(mc_version: &str, loader: &str) -> bool {
        if !loader.eq_ignore_ascii_case(VAPOUR_LOADER) || !is_valid_mc_version_id(mc_version) {
            return false;
        }
        let discovered = get_memory_discovered_versions();
        if discovered.iter().any(|v| v.id == mc_version) {
            return true;
        }
        Self::cached_client_jar_path_for(mc_version)
            .map(|p| p.is_file())
            .unwrap_or(false)
    }

    pub fn load_discovered_cache_sync() -> VapourVersionCatalogCache {
        Self::load_discovered_cache_from_sync(&Self::cache_dir()).0
    }

    pub fn load_discovered_cache_from_sync(cache_dir: &Path) -> (VapourVersionCatalogCache, bool) {
        let path = Self::discovered_cache_path_in(cache_dir);
        if !path.is_file() {
            return (VapourVersionCatalogCache::default(), false);
        }
        match std::fs::read_to_string(&path) {
            Ok(raw) => match serde_json::from_str::<VapourVersionCatalogCache>(&raw) {
                Ok(mut parsed) => {
                    parsed
                        .versions
                        .retain(|v| is_valid_mc_version_id(&v.id) && safe_file_component(&v.filename).is_ok());
                    parsed
                        .versions
                        .sort_by(|a, b| compare_mc_versions_desc(&a.id, &b.id));
                    (parsed, true)
                }
                Err(err) => {
                    warn!("[Vapour Discovery] Ignoring corrupted cache {:?}: {}", path, err);
                    (VapourVersionCatalogCache::default(), false)
                }
            },
            Err(err) => {
                warn!("[Vapour Discovery] Could not read cache {:?}: {}", path, err);
                (VapourVersionCatalogCache::default(), false)
            }
        }
    }

    pub async fn get_cached_discovery_state(
        profile_ids_by_version: &HashMap<String, Uuid>,
    ) -> VapourVersionDiscoveryState {
        let cache = Self::load_discovered_cache_sync();
        set_memory_discovered_versions(cache.versions.clone());
        let versions = Self::build_status_items_in(
            &Self::cache_dir(),
            &cache.versions,
            profile_ids_by_version,
        )
        .await;
        VapourVersionDiscoveryState {
            versions,
            new_versions: Vec::new(),
            from_cache: true,
            online: false,
            last_synced_at: cache.last_synced_at,
            error: None,
        }
    }

    pub async fn refresh_discovered_versions(
        profile_ids_by_version: &HashMap<String, Uuid>,
    ) -> VapourVersionDiscoveryState {
        let api_url = configured_versions_api_url();
        let cdn_base = configured_cdn_base_url();
        Self::refresh_discovered_versions_in(
            &Self::cache_dir(),
            &api_url,
            &cdn_base,
            profile_ids_by_version,
        )
        .await
    }

    pub async fn refresh_discovered_versions_in(
        cache_dir: &Path,
        api_url: &str,
        cdn_base: &str,
        profile_ids_by_version: &HashMap<String, Uuid>,
    ) -> VapourVersionDiscoveryState {
        let (prev_cache, prev_existed) = Self::load_discovered_cache_from_sync(cache_dir);
        let prev_ids: HashSet<String> = prev_cache.versions.iter().map(|v| v.id.clone()).collect();

        match Self::fetch_worker_versions(api_url, cdn_base).await {
            Ok(fresh_versions) => {
                let now = Utc::now().to_rfc3339();
                let new_versions: Vec<String> = if prev_existed {
                    fresh_versions
                        .iter()
                        .filter(|v| !prev_ids.contains(&v.id))
                        .map(|v| v.id.clone())
                        .collect()
                } else {
                    Vec::new()
                };

                let next_cache = VapourVersionCatalogCache {
                    versions: fresh_versions.clone(),
                    last_synced_at: Some(now.clone()),
                };

                if let Err(err) = fs::create_dir_all(cache_dir).await {
                    warn!("[Vapour Discovery] Failed to create cache dir: {}", err);
                } else if let Ok(bytes) = serde_json::to_vec_pretty(&next_cache) {
                    if let Err(err) =
                        write_atomic(Self::discovered_cache_path_in(cache_dir), bytes).await
                    {
                        warn!("[Vapour Discovery] Failed to save discovered cache: {}", err);
                    }
                }

                set_memory_discovered_versions(fresh_versions.clone());
                let items =
                    Self::build_status_items_in(cache_dir, &fresh_versions, profile_ids_by_version)
                        .await;

                VapourVersionDiscoveryState {
                    versions: items,
                    new_versions,
                    from_cache: false,
                    online: true,
                    last_synced_at: Some(now),
                    error: None,
                }
            }
            Err(err) => {
                warn!("[Vapour Discovery] Worker fetch failed ({}); using cached list", err);
                set_memory_discovered_versions(prev_cache.versions.clone());
                let items = Self::build_status_items_in(
                    cache_dir,
                    &prev_cache.versions,
                    profile_ids_by_version,
                )
                .await;
                VapourVersionDiscoveryState {
                    versions: items,
                    new_versions: Vec::new(),
                    from_cache: true,
                    online: false,
                    last_synced_at: prev_cache.last_synced_at,
                    error: Some(err.to_string()),
                }
            }
        }
    }

    async fn fetch_worker_versions(
        api_url: &str,
        cdn_base: &str,
    ) -> Result<Vec<DiscoveredVapourVersion>> {
        let validated_api = validate_endpoint_url(api_url)?;
        let resp = HTTP_CLIENT
            .get(validated_api.clone())
            .timeout(API_TIMEOUT)
            .header(USER_AGENT, format!("VapourLauncher/{}", env!("CARGO_PKG_VERSION")))
            .header(CACHE_CONTROL, "no-cache")
            .send()
            .await
            .map_err(|e| AppError::RequestError(format!("GET {} failed: {}", validated_api, e)))?;

        if !resp.status().is_success() {
            return Err(AppError::HttpStatus {
                status: resp.status().as_u16(),
                message: format!("GET {} returned HTTP {}", validated_api, resp.status()),
            });
        }

        let raw_text = resp
            .text()
            .await
            .map_err(|e| AppError::RequestError(format!("Failed reading Worker response: {}", e)))?;

        validate_and_normalize_worker_response(&raw_text, cdn_base)
    }

    async fn build_status_items_in(
        cache_dir: &Path,
        discovered: &[DiscoveredVapourVersion],
        profile_ids_by_version: &HashMap<String, Uuid>,
    ) -> Vec<VapourVersionStatusItem> {
        let mut out = Vec::with_capacity(discovered.len());
        for entry in discovered {
            let jar_path = cache_dir.join(&entry.filename);
            let local_valid = Self::is_valid_jar(&jar_path).await;
            let local_size = if local_valid {
                fs::metadata(&jar_path).await.ok().map(|m| m.len())
            } else {
                None
            };
            let local_meta = Self::read_cached_meta_in(cache_dir, &entry.id).await;
            let remote = RemoteHeaders {
                status_code: 200,
                etag: entry.etag.clone(),
                sha256: entry.sha256.clone(),
                last_modified: entry.uploaded.clone(),
                content_length: entry.size,
            };
            let update_available =
                Self::needs_download(local_valid, local_size, local_meta.as_ref(), &remote);
            let profile_id = profile_ids_by_version.get(&entry.id).copied();

            out.push(VapourVersionStatusItem {
                id: entry.id.clone(),
                filename: entry.filename.clone(),
                url: entry.url.clone(),
                size: entry.size,
                etag: entry.etag.clone(),
                sha256: entry.sha256.clone(),
                md5: entry.md5.clone(),
                uploaded: entry.uploaded.clone(),
                cached: local_valid,
                installed: local_valid && profile_id.is_some(),
                update_available,
                local_size,
                profile_id,
            });
        }
        out
    }

    /// Checks live availability and headers for the target (or newest discovered) Minecraft version.
    pub async fn check_cdn_status_for(mc_version: Option<&str>) -> VapourCdnStatus {
        let now = Utc::now().to_rfc3339();
        let cdn_base = configured_cdn_base_url();
        let discovered = get_memory_discovered_versions();

        let target_version = mc_version
            .filter(|v| is_valid_mc_version_id(v))
            .map(ToString::to_string)
            .or_else(|| discovered.first().map(|v| v.id.clone()));

        let Some(version) = target_version else {
            return VapourCdnStatus {
                mc_version: None,
                online: false,
                cdn_url: cdn_base,
                jar_url: String::new(),
                status_code: None,
                etag: None,
                last_modified: None,
                content_length: None,
                local_cached: false,
                local_size: None,
                update_available: false,
                checked_at: now,
                error: Some("No Vapour client version discovered yet".to_string()),
            };
        };

        let jar_url = canonical_jar_url_for(&cdn_base, &version).unwrap_or_default();
        let jar_path = Self::cached_client_jar_path_in(&Self::cache_dir(), &version)
            .unwrap_or_else(|_| Self::cache_dir().join(format!("vapour-{}.jar", version)));
        let local_valid = Self::is_valid_jar(&jar_path).await;
        let local_size = if local_valid {
            fs::metadata(&jar_path).await.ok().map(|m| m.len())
        } else {
            None
        };
        let local_meta = Self::read_cached_meta_in(&Self::cache_dir(), &version).await;

        match Self::probe_remote_headers(&jar_url).await {
            Ok(remote) => {
                let update_available =
                    Self::needs_download(local_valid, local_size, local_meta.as_ref(), &remote);
                VapourCdnStatus {
                    mc_version: Some(version),
                    online: true,
                    cdn_url: cdn_base,
                    jar_url,
                    status_code: Some(remote.status_code),
                    etag: remote.etag,
                    last_modified: remote.last_modified,
                    content_length: remote.content_length,
                    local_cached: local_valid,
                    local_size,
                    update_available,
                    checked_at: now,
                    error: None,
                }
            }
            Err(err) => VapourCdnStatus {
                mc_version: Some(version),
                online: false,
                cdn_url: cdn_base,
                jar_url,
                status_code: None,
                etag: local_meta.as_ref().and_then(|m| m.etag.clone()),
                last_modified: local_meta.as_ref().and_then(|m| m.last_modified.clone()),
                content_length: local_meta.as_ref().and_then(|m| m.content_length),
                local_cached: local_valid,
                local_size,
                update_available: !local_valid,
                checked_at: now,
                error: Some(err.to_string()),
            },
        }
    }

    /// Detects `fabric-api` / `owo-lib` already provided by the profile's mod list or
    /// unmanaged override JARs in `<instance>/mods/` (excluding Vapour-managed files).
    pub async fn detect_existing_deps(
        profile: &Profile,
        instance_dir: &Path,
    ) -> ExistingVapourDeps {
        let mods_dir = instance_dir.join("mods");
        let managed = Self::read_managed_state(&mods_dir.join(INSTANCE_MANAGED_MARKER)).await;
        let managed_set: HashSet<String> = managed.files.into_iter().collect();

        let mut unmanaged_filenames = Vec::new();
        if let Ok(mut entries) = fs::read_dir(&mods_dir).await {
            while let Ok(Some(entry)) = entries.next_entry().await {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if managed_set.contains(name) {
                    continue;
                }
                if name.to_ascii_lowercase().starts_with("vapour-") {
                    continue;
                }
                unmanaged_filenames.push(name.to_string());
            }
        }

        detect_existing_deps_from_profile(profile, &unmanaged_filenames)
    }

    async fn read_managed_state(marker_path: &Path) -> InstanceManagedState {
        if marker_path.exists() {
            fs::read_to_string(marker_path)
                .await
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_default()
        } else {
            InstanceManagedState::default()
        }
    }

    pub async fn prepare_for_instance_for_version(
        instance_dir: &Path,
        mc_version: &str,
        profile_id: Option<Uuid>,
        existing_deps: ExistingVapourDeps,
        trusted_entry: Option<&DiscoveredVapourVersion>,
    ) -> Result<PreparedVapourMods> {
        let cache_dir = Self::cache_dir();
        let mod_cache_dir = Self::mod_cache_dir();
        fs::create_dir_all(&cache_dir).await?;
        fs::create_dir_all(&mod_cache_dir).await?;

        let jar_filename = jar_filename_for(mc_version)?;
        let cdn_base = configured_cdn_base_url();

        Self::emit_progress(
            profile_id,
            &format!("Checking Vapour {} update & integrity on CDN...", mc_version),
            0.1,
        )
        .await;
        let client_jar_cache = Self::ensure_client_jar_cached_in(
            &cache_dir,
            &cdn_base,
            mc_version,
            trusted_entry,
        )
        .await?;

        let need_fabric_api = !existing_deps.has_fabric_api;
        let need_owo_lib = !existing_deps.has_owo_lib;

        let deps = if need_fabric_api || need_owo_lib {
            Self::emit_progress(
                profile_id,
                &format!("Resolving {} Fabric dependencies (fabric-api, owo-lib)...", mc_version),
                0.45,
            )
            .await;
            Self::ensure_modrinth_deps_cached_for(
                mc_version,
                &mod_cache_dir,
                &cache_dir,
                need_fabric_api,
                need_owo_lib,
            )
            .await?
        } else {
            info!("[Vapour Deps] Modpack already provides fabric-api & owo-lib; skipping dependency injection");
            Vec::new()
        };

        Self::emit_progress(
            profile_id,
            &format!("Syncing {} & dependencies to mods/...", jar_filename),
            0.8,
        )
        .await;
        let mods_dir = instance_dir.join("mods");
        fs::create_dir_all(&mods_dir).await?;

        let mut desired_files: Vec<(String, PathBuf)> =
            vec![(jar_filename, client_jar_cache)];
        let mut excluded_project_ids = Vec::new();
        for dep in &deps {
            desired_files.push((dep.filename.clone(), mod_cache_dir.join(&dep.filename)));
            excluded_project_ids.push(dep.project_id.clone());
        }

        Self::sync_files_to_mods_dir(
            &mods_dir,
            &desired_files,
            need_fabric_api,
            need_owo_lib,
        )
        .await?;

        let installed_filenames = desired_files.into_iter().map(|(name, _)| name).collect();
        Self::emit_progress(profile_id, "Vapour Client & dependencies ready.", 1.0).await;

        Ok(PreparedVapourMods {
            installed_filenames,
            excluded_project_ids,
        })
    }

    /// Removes Vapour-managed client/dependency JARs recorded in `.vapour-managed.json`
    /// when a non-supported profile or modpack without Vapour runs cleanly.
    pub async fn cleanup_managed_mods(instance_dir: &Path) {
        let mods_dir = instance_dir.join("mods");
        let marker_path = mods_dir.join(INSTANCE_MANAGED_MARKER);
        if !marker_path.is_file() {
            return;
        }
        if let Ok(raw) = fs::read_to_string(&marker_path).await {
            if let Ok(state) = serde_json::from_str::<InstanceManagedState>(&raw) {
                for filename in state.files {
                    if let Ok(safe) = safe_file_component(&filename) {
                        let path = mods_dir.join(safe);
                        if path.is_file() {
                            info!(
                                "[Vapour Mods] Removing managed mod from non-Vapour profile: {:?}",
                                path
                            );
                            let _ = fs::remove_file(&path).await;
                        }
                    }
                }
            }
        }
        let _ = fs::remove_file(&marker_path).await;
    }

    async fn emit_progress(profile_id: Option<Uuid>, message: &str, progress: f64) {
        let Some(target_id) = profile_id else {
            return;
        };
        if let Ok(state) = State::get().await {
            let _ = state
                .emit_event(EventPayload {
                    event_id: Uuid::new_v4(),
                    event_type: EventType::DownloadingMods,
                    target_id: Some(target_id),
                    message: message.to_string(),
                    progress: Some(progress),
                    error: None,
                })
                .await;
        }
    }

    pub async fn ensure_client_jar_cached_in(
        cache_dir: &Path,
        cdn_base: &str,
        mc_version: &str,
        trusted_entry: Option<&DiscoveredVapourVersion>,
    ) -> Result<PathBuf> {
        fs::create_dir_all(cache_dir).await?;
        let jar_filename = jar_filename_for(mc_version)?;
        let jar_url = canonical_jar_url_for(cdn_base, mc_version)?;
        let jar_path = Self::cached_client_jar_path_in(cache_dir, mc_version)?;
        let meta_path = Self::client_meta_path_in(cache_dir, mc_version)?;

        let local_valid = Self::is_valid_jar(&jar_path).await;
        let local_size = if local_valid {
            fs::metadata(&jar_path).await.ok().map(|m| m.len())
        } else {
            None
        };
        let local_meta = Self::read_cached_meta_in(cache_dir, mc_version).await;

        match Self::probe_remote_headers(&jar_url).await {
            Ok(mut remote) => {
                if let Some(entry) = trusted_entry {
                    if remote.sha256.is_none() {
                        remote.sha256 = entry.sha256.clone();
                    }
                    if remote.etag.is_none() {
                        remote.etag = entry.etag.clone();
                    }
                    if remote.content_length.is_none() {
                        remote.content_length = entry.size;
                    }
                }
                if !Self::needs_download(local_valid, local_size, local_meta.as_ref(), &remote) {
                    info!(
                        "[Vapour R2] {} is up to date (ETag: {:?}, SHA256: {:?}, Size: {:?})",
                        jar_filename, remote.etag, remote.sha256, remote.content_length
                    );
                    return Ok(jar_path);
                }

                info!(
                    "[Vapour R2] Downloading {} from {} (ETag: {:?}, Size: {:?})",
                    jar_filename, jar_url, remote.etag, remote.content_length
                );
                Self::download_client_jar_to(
                    &jar_url,
                    &jar_filename,
                    &jar_path,
                    &meta_path,
                    Some(&remote),
                    trusted_entry,
                )
                .await?;
                Ok(jar_path)
            }
            Err(err) => {
                if local_valid {
                    warn!(
                        "[Vapour R2] Could not reach {} ({}); using cached local JAR at {:?}",
                        jar_url, err, jar_path
                    );
                    return Ok(jar_path);
                }
                Err(AppError::Download(format!(
                    "Failed to fetch {} from {}: {}",
                    jar_filename, jar_url, err
                )))
            }
        }
    }

    async fn probe_remote_headers(jar_url: &str) -> Result<RemoteHeaders> {
        let validated = validate_endpoint_url(jar_url)?;
        let head_resp = HTTP_CLIENT
            .head(validated.clone())
            .timeout(HEAD_TIMEOUT)
            .send()
            .await
            .map_err(|e| AppError::RequestError(format!("HEAD {} failed: {}", validated, e)))?;

        if head_resp.status().is_success() {
            return Ok(Self::extract_headers(
                head_resp.status().as_u16(),
                head_resp.headers(),
                false,
            ));
        }

        if matches!(head_resp.status().as_u16(), 405 | 501) {
            let range_resp = HTTP_CLIENT
                .get(validated.clone())
                .header(RANGE, "bytes=0-0")
                .timeout(HEAD_TIMEOUT)
                .send()
                .await
                .map_err(|e| {
                    AppError::RequestError(format!("Range probe {} failed: {}", validated, e))
                })?;

            if range_resp.status().is_success() {
                let partial = range_resp.status().as_u16() == 206;
                return Ok(Self::extract_headers(
                    range_resp.status().as_u16(),
                    range_resp.headers(),
                    partial,
                ));
            }

            return Err(AppError::HttpStatus {
                status: range_resp.status().as_u16(),
                message: format!("Range probe returned HTTP {}", range_resp.status()),
            });
        }

        Err(AppError::HttpStatus {
            status: head_resp.status().as_u16(),
            message: format!("HEAD {} returned HTTP {}", validated, head_resp.status()),
        })
    }

    fn extract_headers(
        status_code: u16,
        headers: &reqwest::header::HeaderMap,
        is_partial_range: bool,
    ) -> RemoteHeaders {
        let etag = clean_etag(headers.get(ETAG).and_then(|v| v.to_str().ok()));
        let sha256 = normalize_hex_hash(
            headers
                .get("x-amz-checksum-sha256")
                .or_else(|| headers.get("x-vapour-sha256"))
                .and_then(|v| v.to_str().ok()),
            64,
        );
        let last_modified = headers
            .get(LAST_MODIFIED)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let content_length = if is_partial_range {
            headers
                .get(CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(|raw| raw.rsplit('/').next())
                .and_then(|total| total.trim().parse::<u64>().ok())
        } else {
            headers
                .get(CONTENT_LENGTH)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.trim().parse::<u64>().ok())
        };

        RemoteHeaders {
            status_code,
            etag,
            sha256,
            last_modified,
            content_length,
        }
    }

    fn needs_download(
        local_valid: bool,
        local_size: Option<u64>,
        local_meta: Option<&CachedRemoteMeta>,
        remote: &RemoteHeaders,
    ) -> bool {
        if !local_valid {
            return true;
        }
        let Some(meta) = local_meta else {
            return true;
        };

        if let Some(remote_len) = remote.content_length {
            if meta.content_length != Some(remote_len) || local_size != Some(remote_len) {
                return true;
            }
        }

        if let Some(remote_sha) = &remote.sha256 {
            if meta.sha256.as_deref() != Some(remote_sha.as_str()) {
                return true;
            }
        }

        if let Some(remote_etag) = &remote.etag {
            return meta.etag.as_deref() != Some(remote_etag.as_str());
        }

        if let Some(remote_last_mod) = &remote.last_modified {
            return meta.last_modified.as_deref() != Some(remote_last_mod.as_str());
        }

        remote.content_length.is_none()
    }

    /// Verifies size, cryptographic hash (SHA-256 or non-multipart MD5/ETag), and valid ZIP structure.
    pub async fn verify_downloaded_integrity(
        path: &Path,
        filename: &str,
        expected_len: Option<u64>,
        expected_sha256: Option<&str>,
        expected_md5: Option<&str>,
    ) -> Result<()> {
        let actual_len = fs::metadata(path).await?.len();
        if let Some(expected) = expected_len {
            if actual_len != expected {
                return Err(AppError::Download(format!(
                    "Downloaded {} size mismatch: expected {} bytes, got {}",
                    filename, expected, actual_len
                )));
            }
        }

        if let Some(sha_hex) = normalize_hex_hash(expected_sha256, 64) {
            let actual_sha = calculate_sha256_from_file(path).await?;
            if !actual_sha.eq_ignore_ascii_case(&sha_hex) {
                return Err(AppError::Download(format!(
                    "Downloaded {} SHA-256 checksum mismatch: expected {}, got {}",
                    filename, sha_hex, actual_sha
                )));
            }
        } else if let Some(md5_hex) = normalize_hex_hash(expected_md5, 32) {
            let actual_md5 = calculate_md5_from_file(path).await?;
            if !actual_md5.eq_ignore_ascii_case(&md5_hex) {
                return Err(AppError::Download(format!(
                    "Downloaded {} MD5 checksum mismatch: expected {}, got {}",
                    filename, md5_hex, actual_md5
                )));
            }
        }

        if !DownloadUtils::is_zip_file_complete(path).await {
            return Err(AppError::Download(format!(
                "Downloaded {} is not a valid JAR archive",
                filename
            )));
        }

        Ok(())
    }

    async fn download_client_jar_to(
        jar_url: &str,
        jar_filename: &str,
        target_path: &Path,
        meta_path: &Path,
        probed: Option<&RemoteHeaders>,
        trusted_entry: Option<&DiscoveredVapourVersion>,
    ) -> Result<()> {
        let validated_url = validate_endpoint_url(jar_url)?;
        let part_path = target_path.with_extension("jar.part");
        let _ = fs::remove_file(&part_path).await;

        let resp = HTTP_CLIENT
            .get(validated_url.clone())
            .timeout(DOWNLOAD_TIMEOUT)
            .send()
            .await
            .map_err(|e| AppError::Download(format!("GET {} failed: {}", validated_url, e)))?;

        if !resp.status().is_success() {
            return Err(AppError::HttpStatus {
                status: resp.status().as_u16(),
                message: format!("GET {} returned HTTP {}", validated_url, resp.status()),
            });
        }

        let get_headers = Self::extract_headers(resp.status().as_u16(), resp.headers(), false);

        let mut file = fs::File::create(&part_path).await?;
        let mut stream = resp.bytes_stream();
        let mut written: u64 = 0;

        while let Some(chunk_res) = stream.next().await {
            let chunk = chunk_res.map_err(|e| {
                AppError::Download(format!("Stream error downloading {}: {}", jar_filename, e))
            })?;
            file.write_all(&chunk).await?;
            written += chunk.len() as u64;
        }
        file.sync_all().await?;
        drop(file);

        let expected_len = get_headers
            .content_length
            .or_else(|| probed.and_then(|p| p.content_length))
            .or_else(|| trusted_entry.and_then(|e| e.size));

        let expected_sha256 = trusted_entry
            .and_then(|e| e.sha256.clone())
            .or_else(|| get_headers.sha256.clone())
            .or_else(|| probed.and_then(|p| p.sha256.clone()));

        let final_etag = get_headers
            .etag
            .clone()
            .or_else(|| probed.and_then(|p| p.etag.clone()))
            .or_else(|| trusted_entry.and_then(|e| e.etag.clone()));

        let expected_md5 = trusted_entry
            .and_then(|e| e.md5.clone())
            .or_else(|| final_etag.as_deref().and_then(|e| normalize_hex_hash(Some(e), 32)));

        if let Err(err) = Self::verify_downloaded_integrity(
            &part_path,
            jar_filename,
            expected_len,
            expected_sha256.as_deref(),
            expected_md5.as_deref(),
        )
        .await
        {
            let _ = fs::remove_file(&part_path).await;
            return Err(err);
        }

        if target_path.exists() {
            let _ = fs::remove_file(target_path).await;
        }
        fs::rename(&part_path, target_path).await?;

        let meta = CachedRemoteMeta {
            url: jar_url.to_string(),
            etag: final_etag,
            sha256: expected_sha256,
            md5: expected_md5,
            last_modified: get_headers
                .last_modified
                .or_else(|| probed.and_then(|p| p.last_modified.clone())),
            content_length: expected_len.or(Some(written)),
            checked_at: Some(Utc::now().to_rfc3339()),
        };
        let meta_json = serde_json::to_vec_pretty(&meta)?;
        write_atomic(meta_path, meta_json).await?;

        info!(
            "[Vapour R2] Updated {} ({} bytes, ETag: {:?}, SHA256: {:?})",
            jar_filename, written, meta.etag, meta.sha256
        );
        Ok(())
    }

    pub async fn ensure_modrinth_deps_cached_for(
        mc_version: &str,
        mod_cache_dir: &Path,
        cache_dir: &Path,
        need_fabric_api: bool,
        need_owo_lib: bool,
    ) -> Result<Vec<ResolvedModrinthDep>> {
        let mut required: Vec<(&str, &str, bool)> = Vec::new();
        if need_fabric_api {
            required.push(("fabric-api", FABRIC_API_PROJECT_ID, true));
        }
        if need_owo_lib {
            required.push(("owo-lib", OWO_LIB_PROJECT_ID, false));
        }
        if required.is_empty() {
            return Ok(Vec::new());
        }

        fs::create_dir_all(mod_cache_dir).await?;
        let mut resolved = Vec::with_capacity(required.len());
        let mut required_lookup_failed = false;

        for &(slug, project_id, mandatory) in &required {
            match Self::fetch_latest_modrinth_dep(mc_version, slug, project_id).await {
                Ok(dep) => {
                    let target_path = mod_cache_dir.join(&dep.filename);
                    let mut config = DownloadConfig::new()
                        .with_size(dep.size)
                        .with_streaming(true)
                        .with_retries(3);
                    if let Some(sha1) = &dep.sha1 {
                        config = config.with_sha1(sha1.clone());
                    }
                    DownloadUtils::download_file(&dep.download_url, &target_path, config).await?;
                    resolved.push(dep);
                }
                Err(err) => {
                    if mandatory {
                        warn!(
                            "[Vapour Deps] Modrinth lookup failed for '{}' ({}) on {}: {}",
                            slug, project_id, mc_version, err
                        );
                        required_lookup_failed = true;
                        break;
                    } else {
                        warn!(
                            "[Vapour Deps] Optional dependency '{}' ({}) unavailable for {}: {}; continuing",
                            slug, project_id, mc_version, err
                        );
                    }
                }
            }
        }

        let catalog_path = Self::deps_catalog_path_in(cache_dir, mc_version)?;
        if !required_lookup_failed && !resolved.is_empty() {
            let mut merged = Self::read_cached_deps_at(&catalog_path)
                .await
                .map(|c| c.dependencies)
                .unwrap_or_default();
            for dep in &resolved {
                merged.retain(|existing| existing.project_id != dep.project_id);
                merged.push(dep.clone());
            }
            let catalog = CachedDependencyCatalog {
                minecraft_version: mc_version.to_string(),
                loader: VAPOUR_LOADER.to_string(),
                updated_at: Utc::now().to_rfc3339(),
                dependencies: merged,
            };
            if let Ok(json) = serde_json::to_vec_pretty(&catalog) {
                let _ = write_atomic(&catalog_path, json).await;
            }
            return Ok(resolved);
        }

        if let Some(cached) = Self::read_cached_deps_at(&catalog_path).await {
            let mandatory_ids: HashSet<&str> = required
                .iter()
                .filter(|(_, _, m)| *m)
                .map(|(_, id, _)| *id)
                .collect();
            let all_requested_ids: HashSet<&str> = required.iter().map(|(_, id, _)| *id).collect();
            let matching: Vec<ResolvedModrinthDep> = cached
                .dependencies
                .into_iter()
                .filter(|d| all_requested_ids.contains(d.project_id.as_str()))
                .collect();
            let has_all_mandatory = mandatory_ids
                .iter()
                .all(|id| matching.iter().any(|d| d.project_id == *id));
            let mut all_valid = !matching.is_empty() && has_all_mandatory;
            for dep in &matching {
                let path = mod_cache_dir.join(&dep.filename);
                if !Self::is_valid_jar(&path).await {
                    all_valid = false;
                    break;
                }
            }
            if all_valid {
                warn!(
                    "[Vapour Deps] Using cached {} Fabric dependencies ({} mods) offline",
                    mc_version,
                    matching.len()
                );
                return Ok(matching);
            }
        }

        Err(AppError::Download(format!(
            "Failed to resolve required {} Fabric dependencies from Modrinth",
            mc_version
        )))
    }

    async fn fetch_latest_modrinth_dep(
        mc_version: &str,
        slug: &str,
        project_id: &str,
    ) -> Result<ResolvedModrinthDep> {
        let versions = modrinth::get_mod_versions(
            project_id.to_string(),
            Some(vec![VAPOUR_LOADER.to_string()]),
            Some(vec![mc_version.to_string()]),
        )
        .await?;

        let chosen = Self::pick_latest_version(&versions).ok_or_else(|| {
            AppError::Other(format!(
                "No compatible {} {} version found on Modrinth for {} ({})",
                mc_version, VAPOUR_LOADER, slug, project_id
            ))
        })?;

        let file = Self::pick_primary_jar(chosen).ok_or_else(|| {
            AppError::Other(format!(
                "No .jar file attached to Modrinth version {} of {}",
                chosen.version_number, slug
            ))
        })?;

        let safe_filename = safe_file_component(&file.filename)?;

        info!(
            "[Vapour Deps] Resolved {} ({}) for {} -> {} ({})",
            slug, project_id, mc_version, chosen.version_number, safe_filename
        );

        Ok(ResolvedModrinthDep {
            slug: slug.to_string(),
            project_id: project_id.to_string(),
            version_id: chosen.id.clone(),
            version_number: chosen.version_number.clone(),
            filename: safe_filename,
            download_url: file.url.clone(),
            sha1: file.hashes.sha1.clone(),
            size: file.size,
        })
    }

    fn pick_latest_version(versions: &[ModrinthVersion]) -> Option<&ModrinthVersion> {
        versions
            .iter()
            .filter(|v| v.version_type == ModrinthVersionType::Release && !v.files.is_empty())
            .max_by(|a, b| a.date_published.cmp(&b.date_published))
            .or_else(|| {
                versions
                    .iter()
                    .filter(|v| !v.files.is_empty())
                    .max_by(|a, b| a.date_published.cmp(&b.date_published))
            })
    }

    fn pick_primary_jar(version: &ModrinthVersion) -> Option<&ModrinthFile> {
        version
            .files
            .iter()
            .find(|f| f.primary && f.filename.ends_with(".jar"))
            .or_else(|| version.files.iter().find(|f| f.filename.ends_with(".jar")))
            .or_else(|| version.files.first())
    }

    async fn sync_files_to_mods_dir(
        mods_dir: &Path,
        desired: &[(String, PathBuf)],
        manage_fabric_api: bool,
        manage_owo_lib: bool,
    ) -> Result<()> {
        let marker_path = mods_dir.join(INSTANCE_MANAGED_MARKER);
        let prev_managed = Self::read_managed_state(&marker_path).await;

        let desired_names: HashSet<&str> = desired.iter().map(|(name, _)| name.as_str()).collect();

        for old_name in &prev_managed.files {
            if !desired_names.contains(old_name.as_str()) {
                let old_path = mods_dir.join(old_name);
                if old_path.is_file() {
                    info!("[Vapour Mods] Removing outdated managed mod: {:?}", old_path);
                    let _ = fs::remove_file(&old_path).await;
                }
            }
        }

        if let Ok(mut entries) = fs::read_dir(mods_dir).await {
            while let Ok(Some(entry)) = entries.next_entry().await {
                let path = entry.path();
                if !path.is_file() {
                    continue;
                }
                let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if desired_names.contains(name) {
                    continue;
                }
                let lower = name.to_ascii_lowercase();
                let should_replace = (manage_fabric_api && is_fabric_api_filename(name))
                    || (manage_owo_lib && is_owo_lib_filename(name))
                    || (lower.ends_with(".jar") && lower.starts_with("vapour-"));
                if should_replace {
                    info!(
                        "[Vapour Mods] Replacing existing managed dependency in mods/: {}",
                        name
                    );
                    let _ = fs::remove_file(&path).await;
                }
            }
        }

        for (filename, source_path) in desired {
            let target_path = mods_dir.join(filename);
            let needs_copy = !Self::files_match(&target_path, source_path).await;
            if needs_copy {
                info!("[Vapour Mods] Copying {} -> {:?}", filename, target_path);
                let data = fs::read(source_path).await?;
                write_atomic(&target_path, data).await?;
            } else {
                debug!("[Vapour Mods] {} is already synced in {:?}", filename, target_path);
            }
        }

        let new_state = InstanceManagedState {
            files: desired.iter().map(|(name, _)| name.clone()).collect(),
        };
        let state_bytes = serde_json::to_vec_pretty(&new_state)?;
        write_atomic(&marker_path, state_bytes).await?;

        Ok(())
    }

    async fn files_match(target: &Path, source: &Path) -> bool {
        let (Ok(t_meta), Ok(s_meta)) = (fs::metadata(target).await, fs::metadata(source).await) else {
            return false;
        };
        if t_meta.len() != s_meta.len() {
            return false;
        }
        Self::is_valid_jar(target).await
    }

    pub async fn is_valid_jar(path: &Path) -> bool {
        if !path.is_file() {
            return false;
        }
        DownloadUtils::is_zip_file_complete(path).await
    }

    async fn read_cached_meta_in(cache_dir: &Path, mc_version: &str) -> Option<CachedRemoteMeta> {
        let path = Self::client_meta_path_in(cache_dir, mc_version).ok()?;
        let raw = fs::read_to_string(path).await.ok()?;
        serde_json::from_str(&raw).ok()
    }

    async fn read_cached_deps_at(path: &Path) -> Option<CachedDependencyCatalog> {
        let raw = fs::read_to_string(path).await.ok()?;
        serde_json::from_str(&raw).ok()
    }
}
