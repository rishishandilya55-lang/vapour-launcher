use crate::config::{ProjectDirsExt, LAUNCHER_DIRECTORY};
use crate::error::Result;
use crate::integrations::norisk_versions::NoriskVersionsConfig;
use crate::minecraft::downloads::vapour_client_download::{
    compare_mc_versions_desc, is_valid_mc_version_id, set_memory_discovered_versions,
    DiscoveredVapourVersion, VapourClientDownloadService, VapourVersionDiscoveryState,
};
use crate::state::post_init::PostInitializationHandler;
use crate::state::profile_state::{ModLoader, NoriskInformation, Profile, ProfileSettings, ProfileState};
use crate::state::state_manager::State;
use async_trait::async_trait;
use chrono::Utc;
use log::{error, info, trace, warn};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::Emitter;
use tokio::fs;
use tokio::sync::Mutex;
use tokio::sync::RwLock;
use uuid::Uuid;

// Fixed UUIDv5 namespace used to derive deterministic standard profile IDs per Minecraft version.
const VAPOUR_PROFILE_NAMESPACE: Uuid = Uuid::from_u128(0x01950000_7661_706f_7572_000000000001);

pub fn standard_profile_id_for_mc_version(mc_version: &str) -> Uuid {
    Uuid::new_v5(
        &VAPOUR_PROFILE_NAMESPACE,
        format!("vapour-client:{mc_version}:fabric").as_bytes(),
    )
}

pub fn standard_profile_for_version(mc_version: &str) -> Profile {
    let profile_id = standard_profile_id_for_mc_version(mc_version);
    Profile {
        id: profile_id,
        name: format!("Vapour Client {mc_version}"),
        path: format!("vapour-{mc_version}"),
        game_version: mc_version.to_string(),
        loader: ModLoader::Fabric,
        loader_version: None,
        created: Utc::now(),
        last_played: None,
        settings: ProfileSettings::default(),
        state: ProfileState::NotInstalled,
        mods: Vec::new(),
        selected_norisk_pack_id: None,
        disabled_norisk_mods_detailed: HashSet::new(),
        source_standard_profile_id: None,
        group: Some("Vapour Client".to_string()),
        use_shared_minecraft_folder: false,
        is_standard_version: true,
        description: Some(format!(
            "Official Vapour Client {mc_version} (Fabric) profile with dynamic R2 CDN sync and Modrinth dependencies."
        )),
        banner: None,
        background: None,
        norisk_information: Some(NoriskInformation {
            is_experimental: false,
            copy_initial_mc_data: true,
            is_main_version: true,
        }),
        modpack_info: None,
        preferred_account_id: None,
        playtime_seconds: 0,
        sync_pack_ids: Vec::new(),
        use_vapour_client: Some(true),
        extra: serde_json::Map::new(),
    }
}

pub fn config_from_discovered_versions(
    versions: &[DiscoveredVapourVersion],
) -> NoriskVersionsConfig {
    let mut ids: Vec<String> = versions
        .iter()
        .map(|v| v.id.clone())
        .filter(|id| is_valid_mc_version_id(id))
        .collect();
    ids.sort_by(|a, b| compare_mc_versions_desc(a, b));
    ids.dedup();
    NoriskVersionsConfig {
        profiles: ids
            .into_iter()
            .map(|id| standard_profile_for_version(&id))
            .collect(),
    }
}

pub fn config_from_discovery_state(state: &VapourVersionDiscoveryState) -> NoriskVersionsConfig {
    let mut ids: Vec<String> = state
        .versions
        .iter()
        .map(|v| v.id.clone())
        .filter(|id| is_valid_mc_version_id(id))
        .collect();
    ids.sort_by(|a, b| compare_mc_versions_desc(a, b));
    ids.dedup();
    NoriskVersionsConfig {
        profiles: ids
            .into_iter()
            .map(|id| standard_profile_for_version(&id))
            .collect(),
    }
}

// Default filename for the Norisk versions configuration
const NORISK_VERSIONS_FILENAME: &str = "norisk_versions.json";

/// Returns the path for the norisk versions config depending on experimental mode
pub fn norisk_versions_path_for(is_experimental: bool) -> PathBuf {
    let filename = if is_experimental {
        "norisk_versions_exp.json"
    } else {
        NORISK_VERSIONS_FILENAME
    };
    LAUNCHER_DIRECTORY.root_dir().join(filename)
}

pub struct NoriskVersionManager {
    config: Arc<RwLock<NoriskVersionsConfig>>,
    config_path: PathBuf,
    save_lock: Mutex<()>, // Lock for potential future save operations
}

impl NoriskVersionManager {
    /// Creates a new NoriskVersionManager instance, loading the configuration from the specified path.
    /// If the file doesn't exist, it initializes with a default empty configuration.
    pub fn new(config_path: PathBuf) -> Result<Self> {
        trace!(
            "NoriskVersionManager: Initializing with path: {:?} (config loading deferred)",
            config_path
        );
        Ok(Self {
            config: Arc::new(RwLock::new(NoriskVersionsConfig::default())),
            config_path,
            save_lock: Mutex::new(()),
        })
    }

    /// Refreshes dynamically discovered Vapour Client versions from the Cloudflare Worker and saves config.
    pub async fn fetch_and_update_config(
        &self,
        _norisk_token: &str,
        _is_experimental: bool,
    ) -> Result<()> {
        let discovery =
            VapourClientDownloadService::refresh_discovered_versions(&HashMap::new()).await;
        self.apply_discovery_state(&discovery).await?;
        Ok(())
    }

    /// Replaces the in-memory & saved standard profile list from a discovery result when appropriate.
    pub async fn apply_discovery_state(
        &self,
        discovery: &VapourVersionDiscoveryState,
    ) -> Result<()> {
        let next_config = config_from_discovery_state(discovery);
        {
            let mut config_guard = self.config.write().await;
            if discovery.online || config_guard.profiles.is_empty() {
                *config_guard = next_config;
            }
        }
        let _ = self.save_config().await;
        Ok(())
    }

    /// Ensures a dynamically selected Minecraft version is registered as a standard profile.
    pub async fn upsert_version_profile(&self, mc_version: &str) -> Result<Profile> {
        let profile = standard_profile_for_version(mc_version);
        {
            let mut config_guard = self.config.write().await;
            if let Some(existing) = config_guard
                .profiles
                .iter()
                .find(|p| p.id == profile.id || p.game_version == mc_version)
                .cloned()
            {
                return Ok(existing);
            }
            config_guard.profiles.push(profile.clone());
            config_guard
                .profiles
                .sort_by(|a, b| compare_mc_versions_desc(&a.game_version, &b.game_version));
        }
        let _ = self.save_config().await;
        Ok(profile)
    }

    /// Loads the Norisk versions configuration from a JSON file.
    /// Returns a default empty config if the file doesn't exist or cannot be parsed.
    #[allow(dead_code)]
    async fn load_config_internal(&self, path: &PathBuf) -> Result<NoriskVersionsConfig> {
        if !path.exists() {
            info!(
                "Norisk versions config file not found at {:?}, using default empty config.",
                path
            );
            return Ok(NoriskVersionsConfig { profiles: vec![] });
        }

        let data = fs::read_to_string(path).await?;

        match serde_json::from_str(&data) {
            Ok(config) => Ok(config),
            Err(e) => {
                error!("Failed to parse norisk_versions.json at {:?}: {}. Returning default empty config.", path, e);
                // Return default instead of error to allow launcher to start even with broken config
                Ok(NoriskVersionsConfig { profiles: vec![] })
            }
        }
    }

    /// Saves the current configuration back to the JSON file.
    /// Note: This might not be frequently used for standard versions unless caching fetched data.
    async fn save_config(&self) -> Result<()> {
        let _guard = self.save_lock.lock().await;

        let config_data = {
            let config_guard = self.config.read().await;
            serde_json::to_string_pretty(&*config_guard)?
        };

        // Choose path based on experimental mode if available; fall back to manager's path
        let path_to_write = if let Ok(state) = State::get().await {
            let is_exp = state.config_manager.is_experimental_mode().await;
            norisk_versions_path_for(is_exp)
        } else {
            self.config_path.clone()
        };

        if let Some(parent_dir) = path_to_write.parent() {
            if !parent_dir.exists() {
                fs::create_dir_all(parent_dir).await?;
                info!(
                    "Created directory for norisk versions config: {:?}",
                    parent_dir
                );
            }
        }

        fs::write(&path_to_write, config_data).await?;
        info!(
            "Successfully saved norisk versions config to {:?}",
            path_to_write
        );
        Ok(())
    }

    /// Returns a clone of the entire current NoriskVersionsConfig.
    pub async fn get_config(&self) -> NoriskVersionsConfig {
        self.config.read().await.clone()
    }

    /// Returns a standard profile by ID if found
    pub async fn get_profile_by_id(&self, id: Uuid) -> Option<Profile> {
        let config = self.config.read().await;
        config.profiles.iter().find(|p| p.id == id).cloned()
    }

    // Add more specific accessor methods if needed, e.g.:
    // pub async fn get_standard_profile(&self, profile_id: Uuid) -> Option<NoriskVersionProfile> { ... }
}

#[async_trait]
impl PostInitializationHandler for NoriskVersionManager {
    async fn on_state_ready(&self, app_handle: Arc<tauri::AppHandle>) -> Result<()> {
        trace!("NoriskVersionManager: on_state_ready called. Loading cached discovered versions...");
        let cached_discovery = VapourClientDownloadService::load_discovered_cache_sync();
        set_memory_discovered_versions(cached_discovery.versions.clone());

        let initial_config = config_from_discovered_versions(&cached_discovery.versions);
        let version_count = initial_config.profiles.len();
        {
            let mut config_guard = self.config.write().await;
            *config_guard = initial_config;
        }

        info!(
            "NoriskVersionManager: {} cached standard version(s) loaded immediately (non-blocking)",
            version_count
        );

        // Query the Cloudflare Worker asynchronously so launcher startup never freezes.
        let app_clone = app_handle.clone();
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            let Ok(state) = State::get().await else {
                return;
            };

            let mut profile_ids = HashMap::new();
            if let Ok(profiles) = state.profile_manager.list_profiles().await {
                for p in profiles {
                    if p.loader == ModLoader::Fabric
                        && (p.source_standard_profile_id.is_some()
                            || p.use_vapour_client == Some(true))
                    {
                        profile_ids.entry(p.game_version.clone()).or_insert(p.id);
                    }
                }
            }

            let mut discovery =
                VapourClientDownloadService::refresh_discovered_versions(&profile_ids).await;

            if let Err(e) = state
                .norisk_version_manager
                .apply_discovery_state(&discovery)
                .await
            {
                warn!(
                    "NoriskVersionManager: Failed to apply discovered version state: {}",
                    e
                );
            }

            if discovery.online {
                if let Err(e) = state.profile_manager.sync_standard_profiles().await {
                    warn!(
                        "NoriskVersionManager: Failed to sync standard profiles after discovery: {}",
                        e
                    );
                }

                let mut refreshed_ids = HashMap::new();
                if let Ok(profiles) = state.profile_manager.list_profiles().await {
                    for p in profiles {
                        if p.loader == ModLoader::Fabric
                            && (p.source_standard_profile_id.is_some()
                                || p.use_vapour_client == Some(true))
                        {
                            refreshed_ids.entry(p.game_version.clone()).or_insert(p.id);
                        }
                    }
                }
                for item in &mut discovery.versions {
                    item.profile_id = refreshed_ids.get(&item.id).copied();
                }
            }

            if let Err(e) = app_clone.emit("vapour_versions_updated", &discovery) {
                trace!(
                    "NoriskVersionManager: Could not emit vapour_versions_updated: {}",
                    e
                );
            }
        });

        Ok(())
    }
}

/// Returns the default path for the norisk_versions.json file within the launcher directory.
pub fn default_norisk_versions_path() -> PathBuf {
    LAUNCHER_DIRECTORY.root_dir().join(NORISK_VERSIONS_FILENAME)
}
