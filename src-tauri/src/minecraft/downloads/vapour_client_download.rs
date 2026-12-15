use crate::config::{ProjectDirsExt, HTTP_CLIENT, LAUNCHER_DIRECTORY};
use crate::error::{AppError, Result};
use crate::integrations::modrinth::{self, ModrinthFile, ModrinthVersion, ModrinthVersionType};
use crate::state::event_state::{EventPayload, EventType};
use crate::state::profile_state::{Mod, ModSource, Profile};
use crate::state::state_manager::State;
use crate::utils::download_utils::{DownloadConfig, DownloadUtils};
use crate::utils::file_utils::write_atomic;
use crate::utils::import_safety::safe_file_component;
use chrono::Utc;
use futures::stream::StreamExt;
use log::{debug, info, warn};
use reqwest::header::{CONTENT_LENGTH, CONTENT_RANGE, ETAG, LAST_MODIFIED, RANGE};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tokio::fs;
use tokio::io::AsyncWriteExt;
use uuid::Uuid;

pub const VAPOUR_CDN_URL: &str = "https://cdn.vapourclient.bond";
pub const VAPOUR_CLIENT_JAR_URL: &str = "https://cdn.vapourclient.bond/vapour-1.21.4.jar";
pub const VAPOUR_CLIENT_JAR_FILENAME: &str = "vapour-1.21.4.jar";
pub const VAPOUR_MINECRAFT_VERSION: &str = "1.21.4";
pub const VAPOUR_LOADER: &str = "fabric";

pub const FABRIC_API_PROJECT_ID: &str = "P7dR8mSH";
pub const OWO_LIB_PROJECT_ID: &str = "ccKDOlHs";
pub const FABRIC_API_CF_PROJECT_ID: &str = "306612";
pub const OWO_LIB_CF_PROJECT_ID: &str = "532610";

const VAPOUR_CACHE_DIR: &str = "vapour_cache";
const VAPOUR_META_FILENAME: &str = "vapour-1.21.4.meta.json";
const DEPS_CACHE_FILENAME: &str = "modrinth_deps_1.21.4.json";
const INSTANCE_MANAGED_MARKER: &str = ".vapour-managed.json";
const MOD_CACHE_DIR: &str = "mod_cache";
const HEAD_TIMEOUT: Duration = Duration::from_secs(6);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CachedRemoteMeta {
    pub url: String,
    pub etag: Option<String>,
    pub last_modified: Option<String>,
    pub content_length: Option<u64>,
    pub checked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VapourCdnStatus {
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

/// Returns true when the profile uses the supported Minecraft/loader target (`1.21.4` + `fabric`).
pub fn is_vapour_supported_profile(profile: &Profile) -> bool {
    VapourClientDownloadService::is_vapour_target(
        &profile.game_version,
        profile.loader.as_str(),
    )
}

/// Decides whether Vapour Client JAR should be injected into `profile`.
/// Built-in standard Vapour profiles always opt in; user profiles and modpacks
/// must explicitly opt in via `use_vapour_client == Some(true)` so modpacks run untouched by default.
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

#[derive(Debug, Clone)]
struct RemoteHeaders {
    status_code: u16,
    etag: Option<String>,
    last_modified: Option<String>,
    content_length: Option<u64>,
}

pub struct VapourClientDownloadService;

impl VapourClientDownloadService {
    pub fn cache_dir() -> PathBuf {
        LAUNCHER_DIRECTORY.meta_dir().join(VAPOUR_CACHE_DIR)
    }

    pub fn cached_client_jar_path() -> PathBuf {
        Self::cache_dir().join(VAPOUR_CLIENT_JAR_FILENAME)
    }

    fn client_meta_path() -> PathBuf {
        Self::cache_dir().join(VAPOUR_META_FILENAME)
    }

    fn deps_catalog_path() -> PathBuf {
        Self::cache_dir().join(DEPS_CACHE_FILENAME)
    }

    fn mod_cache_dir() -> PathBuf {
        LAUNCHER_DIRECTORY.meta_dir().join(MOD_CACHE_DIR)
    }

    pub fn is_vapour_target(mc_version: &str, loader: &str) -> bool {
        mc_version == VAPOUR_MINECRAFT_VERSION && loader.eq_ignore_ascii_case(VAPOUR_LOADER)
    }

    /// Checks live availability and ETag/Last-Modified/Content-Length headers of the Cloudflare R2 client JAR.
    pub async fn check_cdn_status() -> VapourCdnStatus {
        let now = Utc::now().to_rfc3339();
        let jar_path = Self::cached_client_jar_path();
        let local_valid = Self::is_valid_jar(&jar_path).await;
        let local_size = if local_valid {
            fs::metadata(&jar_path).await.ok().map(|m| m.len())
        } else {
            None
        };
        let local_meta = Self::read_cached_meta().await;

        match Self::probe_remote_headers().await {
            Ok(remote) => {
                let update_available =
                    Self::needs_download(local_valid, local_size, local_meta.as_ref(), &remote);
                VapourCdnStatus {
                    online: true,
                    cdn_url: VAPOUR_CDN_URL.to_string(),
                    jar_url: VAPOUR_CLIENT_JAR_URL.to_string(),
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
                online: false,
                cdn_url: VAPOUR_CDN_URL.to_string(),
                jar_url: VAPOUR_CLIENT_JAR_URL.to_string(),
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

    /// Ensures `vapour-1.21.4.jar` (via R2 header check), `fabric-api` (`P7dR8mSH`),
    /// and `owo-lib` (`ccKDOlHs`) are cached, verified, and copied into `<instance>/mods/`.
    pub async fn prepare_for_instance(
        instance_dir: &Path,
        profile_id: Option<Uuid>,
    ) -> Result<PreparedVapourMods> {
        Self::prepare_for_instance_with_deps(
            instance_dir,
            profile_id,
            ExistingVapourDeps::default(),
        )
        .await
    }

    /// Prepares `vapour-1.21.4.jar` plus only whichever required dependency (`fabric-api` / `owo-lib`)
    /// is not already provided by the target profile or modpack.
    pub async fn prepare_for_instance_with_deps(
        instance_dir: &Path,
        profile_id: Option<Uuid>,
        existing_deps: ExistingVapourDeps,
    ) -> Result<PreparedVapourMods> {
        fs::create_dir_all(Self::cache_dir()).await?;
        fs::create_dir_all(Self::mod_cache_dir()).await?;

        Self::emit_progress(profile_id, "Checking Vapour Client update on Cloudflare R2...", 0.1).await;
        let client_jar_cache = Self::ensure_client_jar_cached().await?;

        let need_fabric_api = !existing_deps.has_fabric_api;
        let need_owo_lib = !existing_deps.has_owo_lib;

        let deps = if need_fabric_api || need_owo_lib {
            Self::emit_progress(
                profile_id,
                "Resolving missing 1.21.4 Fabric dependencies...",
                0.45,
            )
            .await;
            Self::ensure_modrinth_deps_cached_for(need_fabric_api, need_owo_lib).await?
        } else {
            info!("[Vapour Deps] Modpack already provides fabric-api & owo-lib; skipping dependency injection");
            Vec::new()
        };

        Self::emit_progress(profile_id, "Syncing Vapour Client & dependencies to mods/...", 0.8).await;
        let mods_dir = instance_dir.join("mods");
        fs::create_dir_all(&mods_dir).await?;

        let mut desired_files: Vec<(String, PathBuf)> = vec![(
            VAPOUR_CLIENT_JAR_FILENAME.to_string(),
            client_jar_cache,
        )];
        let mut excluded_project_ids = Vec::new();
        for dep in &deps {
            desired_files.push((
                dep.filename.clone(),
                Self::mod_cache_dir().join(&dep.filename),
            ));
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

    /// Removes Vapour-managed 1.21.4 client/dependency JARs recorded in `.vapour-managed.json`
    /// when a non-1.21.4 (or non-Fabric) profile launches in the same instance directory.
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
                                "[Vapour Mods] Removing 1.21.4 managed mod from non-1.21.4 profile: {:?}",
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

    async fn ensure_client_jar_cached() -> Result<PathBuf> {
        let cache_dir = Self::cache_dir();
        fs::create_dir_all(&cache_dir).await?;

        let jar_path = Self::cached_client_jar_path();
        let local_valid = Self::is_valid_jar(&jar_path).await;
        let local_size = if local_valid {
            fs::metadata(&jar_path).await.ok().map(|m| m.len())
        } else {
            None
        };
        let local_meta = Self::read_cached_meta().await;

        match Self::probe_remote_headers().await {
            Ok(remote) => {
                if !Self::needs_download(local_valid, local_size, local_meta.as_ref(), &remote) {
                    info!(
                        "[Vapour R2] {} is up to date (ETag: {:?}, Last-Modified: {:?}, Size: {:?})",
                        VAPOUR_CLIENT_JAR_FILENAME,
                        remote.etag,
                        remote.last_modified,
                        remote.content_length
                    );
                    return Ok(jar_path);
                }

                info!(
                    "[Vapour R2] Downloading {} from {} (remote ETag: {:?}, Last-Modified: {:?}, Size: {:?})",
                    VAPOUR_CLIENT_JAR_FILENAME,
                    VAPOUR_CLIENT_JAR_URL,
                    remote.etag,
                    remote.last_modified,
                    remote.content_length
                );
                Self::download_client_jar(&jar_path, Some(&remote)).await?;
                Ok(jar_path)
            }
            Err(err) => {
                if local_valid {
                    warn!(
                        "[Vapour R2] Could not reach {} ({}); using cached local JAR at {:?}",
                        VAPOUR_CLIENT_JAR_URL, err, jar_path
                    );
                    return Ok(jar_path);
                }
                Err(AppError::Download(format!(
                    "Failed to fetch {} from {}: {}",
                    VAPOUR_CLIENT_JAR_FILENAME, VAPOUR_CLIENT_JAR_URL, err
                )))
            }
        }
    }

    async fn probe_remote_headers() -> Result<RemoteHeaders> {
        let head_resp = HTTP_CLIENT
            .head(VAPOUR_CLIENT_JAR_URL)
            .timeout(HEAD_TIMEOUT)
            .send()
            .await
            .map_err(|e| AppError::RequestError(format!("HEAD {} failed: {}", VAPOUR_CLIENT_JAR_URL, e)))?;

        if head_resp.status().is_success() {
            return Ok(Self::extract_headers(head_resp.status().as_u16(), head_resp.headers(), false));
        }

        // Some proxies/buckets reject HEAD with 405/501; probe with a 1-byte range GET.
        if matches!(head_resp.status().as_u16(), 405 | 501) {
            let range_resp = HTTP_CLIENT
                .get(VAPOUR_CLIENT_JAR_URL)
                .header(RANGE, "bytes=0-0")
                .timeout(HEAD_TIMEOUT)
                .send()
                .await
                .map_err(|e| {
                    AppError::RequestError(format!("Range probe {} failed: {}", VAPOUR_CLIENT_JAR_URL, e))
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
            message: format!("HEAD {} returned HTTP {}", VAPOUR_CLIENT_JAR_URL, head_resp.status()),
        })
    }

    fn extract_headers(
        status_code: u16,
        headers: &reqwest::header::HeaderMap,
        is_partial_range: bool,
    ) -> RemoteHeaders {
        let etag = headers
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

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

        if let Some(remote_etag) = &remote.etag {
            return meta.etag.as_deref() != Some(remote_etag.as_str());
        }

        if let Some(remote_last_mod) = &remote.last_modified {
            return meta.last_modified.as_deref() != Some(remote_last_mod.as_str());
        }

        // Neither ETag nor Last-Modified was provided — check size-only if known, else refresh.
        remote.content_length.is_none()
    }

    async fn download_client_jar(target_path: &Path, probed: Option<&RemoteHeaders>) -> Result<()> {
        let part_path = target_path.with_extension("jar.part");
        let _ = fs::remove_file(&part_path).await;

        let resp = HTTP_CLIENT
            .get(VAPOUR_CLIENT_JAR_URL)
            .timeout(DOWNLOAD_TIMEOUT)
            .send()
            .await
            .map_err(|e| AppError::Download(format!("GET {} failed: {}", VAPOUR_CLIENT_JAR_URL, e)))?;

        if !resp.status().is_success() {
            return Err(AppError::HttpStatus {
                status: resp.status().as_u16(),
                message: format!("GET {} returned HTTP {}", VAPOUR_CLIENT_JAR_URL, resp.status()),
            });
        }

        let get_headers = Self::extract_headers(resp.status().as_u16(), resp.headers(), false);

        let mut file = fs::File::create(&part_path).await?;
        let mut stream = resp.bytes_stream();
        let mut written: u64 = 0;

        while let Some(chunk_res) = stream.next().await {
            let chunk = chunk_res.map_err(|e| {
                AppError::Download(format!("Stream error downloading {}: {}", VAPOUR_CLIENT_JAR_FILENAME, e))
            })?;
            file.write_all(&chunk).await?;
            written += chunk.len() as u64;
        }
        file.sync_all().await?;
        drop(file);

        let expected_len = get_headers
            .content_length
            .or_else(|| probed.and_then(|p| p.content_length));
        if let Some(expected) = expected_len {
            if written != expected {
                let _ = fs::remove_file(&part_path).await;
                return Err(AppError::Download(format!(
                    "Downloaded {} size mismatch: expected {} bytes, got {}",
                    VAPOUR_CLIENT_JAR_FILENAME, expected, written
                )));
            }
        }

        if !DownloadUtils::is_zip_file_complete(&part_path).await {
            let _ = fs::remove_file(&part_path).await;
            return Err(AppError::Download(format!(
                "Downloaded {} is not a valid JAR archive",
                VAPOUR_CLIENT_JAR_FILENAME
            )));
        }

        if target_path.exists() {
            let _ = fs::remove_file(target_path).await;
        }
        fs::rename(&part_path, target_path).await?;

        let meta = CachedRemoteMeta {
            url: VAPOUR_CLIENT_JAR_URL.to_string(),
            etag: get_headers
                .etag
                .or_else(|| probed.and_then(|p| p.etag.clone())),
            last_modified: get_headers
                .last_modified
                .or_else(|| probed.and_then(|p| p.last_modified.clone())),
            content_length: expected_len.or(Some(written)),
            checked_at: Some(Utc::now().to_rfc3339()),
        };
        let meta_json = serde_json::to_vec_pretty(&meta)?;
        write_atomic(Self::client_meta_path(), meta_json).await?;

        info!(
            "[Vapour R2] Updated {} ({} bytes, ETag: {:?})",
            VAPOUR_CLIENT_JAR_FILENAME, written, meta.etag
        );
        Ok(())
    }

    async fn ensure_modrinth_deps_cached_for(
        need_fabric_api: bool,
        need_owo_lib: bool,
    ) -> Result<Vec<ResolvedModrinthDep>> {
        let mut required = Vec::new();
        if need_fabric_api {
            required.push(("fabric-api", FABRIC_API_PROJECT_ID));
        }
        if need_owo_lib {
            required.push(("owo-lib", OWO_LIB_PROJECT_ID));
        }
        if required.is_empty() {
            return Ok(Vec::new());
        }

        let mut resolved = Vec::with_capacity(required.len());
        let mut live_fetch_failed = false;

        for &(slug, project_id) in &required {
            match Self::fetch_latest_modrinth_dep(slug, project_id).await {
                Ok(dep) => {
                    let target_path = Self::mod_cache_dir().join(&dep.filename);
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
                    warn!(
                        "[Vapour Deps] Modrinth lookup failed for '{}' ({}): {}",
                        slug, project_id, err
                    );
                    live_fetch_failed = true;
                    break;
                }
            }
        }

        if !live_fetch_failed && resolved.len() == required.len() {
            // Merge with any already-cached sibling dependency so the offline catalog stays populated.
            let mut merged = Self::read_cached_deps()
                .await
                .map(|c| c.dependencies)
                .unwrap_or_default();
            for dep in &resolved {
                merged.retain(|existing| existing.project_id != dep.project_id);
                merged.push(dep.clone());
            }
            let catalog = CachedDependencyCatalog {
                minecraft_version: VAPOUR_MINECRAFT_VERSION.to_string(),
                loader: VAPOUR_LOADER.to_string(),
                updated_at: Utc::now().to_rfc3339(),
                dependencies: merged,
            };
            if let Ok(json) = serde_json::to_vec_pretty(&catalog) {
                let _ = write_atomic(Self::deps_catalog_path(), json).await;
            }
            return Ok(resolved);
        }

        let needed_ids: HashSet<&str> = required.iter().map(|(_, id)| *id).collect();
        // Offline fallback using cached catalog + verified JARs in mod_cache.
        if let Some(cached) = Self::read_cached_deps().await {
            let matching: Vec<ResolvedModrinthDep> = cached
                .dependencies
                .into_iter()
                .filter(|d| needed_ids.contains(d.project_id.as_str()))
                .collect();
            let mut all_valid = matching.len() == needed_ids.len();
            for dep in &matching {
                let path = Self::mod_cache_dir().join(&dep.filename);
                if !Self::is_valid_jar(&path).await {
                    all_valid = false;
                    break;
                }
            }
            if all_valid {
                warn!(
                    "[Vapour Deps] Using cached 1.21.4 Fabric dependencies ({} mods) offline",
                    matching.len()
                );
                return Ok(matching);
            }
        }

        Err(AppError::Download(
            "Failed to resolve and download required 1.21.4 Fabric dependencies (fabric-api, owo-lib) from Modrinth"
                .to_string(),
        ))
    }

    async fn fetch_latest_modrinth_dep(
        slug: &str,
        project_id: &str,
    ) -> Result<ResolvedModrinthDep> {
        let versions = modrinth::get_mod_versions(
            project_id.to_string(),
            Some(vec![VAPOUR_LOADER.to_string()]),
            Some(vec![VAPOUR_MINECRAFT_VERSION.to_string()]),
        )
        .await?;

        let chosen = Self::pick_latest_version(&versions).ok_or_else(|| {
            AppError::Other(format!(
                "No compatible {} {} version found on Modrinth for {} ({})",
                VAPOUR_MINECRAFT_VERSION, VAPOUR_LOADER, slug, project_id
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
            "[Vapour Deps] Resolved {} ({}) -> {} ({})",
            slug, project_id, chosen.version_number, safe_filename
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

        // Remove stale versions previously placed by Vapour (e.g. an older fabric-api or owo-lib jar
        // or a Vapour-managed dependency that the modpack now supplies itself).
        for old_name in &prev_managed.files {
            if !desired_names.contains(old_name.as_str()) {
                let old_path = mods_dir.join(old_name);
                if old_path.is_file() {
                    info!("[Vapour Mods] Removing outdated managed mod: {:?}", old_path);
                    let _ = fs::remove_file(&old_path).await;
                }
            }
        }

        // Only replace untracked jars for dependencies Vapour itself is managing;
        // never delete modpack-supplied fabric-api / owo-lib jars.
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

    async fn is_valid_jar(path: &Path) -> bool {
        if !path.is_file() {
            return false;
        }
        DownloadUtils::is_zip_file_complete(path).await
    }

    async fn read_cached_meta() -> Option<CachedRemoteMeta> {
        let path = Self::client_meta_path();
        let raw = fs::read_to_string(path).await.ok()?;
        serde_json::from_str(&raw).ok()
    }

    async fn read_cached_deps() -> Option<CachedDependencyCatalog> {
        let path = Self::deps_catalog_path();
        let raw = fs::read_to_string(path).await.ok()?;
        serde_json::from_str(&raw).ok()
    }
}
