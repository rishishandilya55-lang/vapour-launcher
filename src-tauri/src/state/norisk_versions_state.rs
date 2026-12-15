use crate::config::{ProjectDirsExt, LAUNCHER_DIRECTORY};
use crate::error::Result;
use crate::integrations::norisk_versions::NoriskVersionsConfig;
use crate::state::post_init::PostInitializationHandler;
use crate::state::profile_state::{ModLoader, NoriskInformation, Profile, ProfileSettings, ProfileState};
use crate::state::state_manager::State;
use async_trait::async_trait;
use chrono::Utc;
use log::{error, info, trace};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::fs;
use tokio::sync::Mutex;
use tokio::sync::RwLock;
use uuid::Uuid;

// Fixed deterministic ID for the built-in Vapour Client 1.21.4 (Fabric) standard profile.
const VAPOUR_STANDARD_PROFILE_ID: &str = "01950000-7661-706f-7572-313231340001";

pub fn default_vapour_versions_config() -> NoriskVersionsConfig {
    let profile_id = Uuid::parse_str(VAPOUR_STANDARD_PROFILE_ID).expect("valid fixed vapour UUID");
    let vapour_profile = Profile {
        id: profile_id,
        name: "Vapour Client 1.21.4".to_string(),
        path: "vapour-1.21.4".to_string(),
        game_version: "1.21.4".to_string(),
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
        description: Some(
            "Official Vapour Client 1.21.4 (Fabric) profile with R2 auto-updates and Modrinth dependencies."
                .to_string(),
        ),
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
    };

    NoriskVersionsConfig {
        profiles: vec![vapour_profile],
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

    /// Seeds the built-in Vapour Client 1.21.4 standard profile locally without querying NoRisk servers.
    pub async fn fetch_and_update_config(
        &self,
        _norisk_token: &str,
        _is_experimental: bool,
    ) -> Result<()> {
        let new_config = default_vapour_versions_config();
        {
            let mut config_guard = self.config.write().await;
            *config_guard = new_config;
        }
        let _ = self.save_config().await;
        Ok(())
    }

    /// Loads the Norisk versions configuration from a JSON file.
    /// Returns a default empty config if the file doesn't exist or cannot be parsed.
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
    async fn on_state_ready(&self, _app_handle: Arc<tauri::AppHandle>) -> Result<()> {
        trace!("NoriskVersionManager: on_state_ready called. Loading configuration...");
        // Load initial config. If loading fails critically (e.g., IO error other than NotFound), propagate the error.
        // If parsing fails or file not found, use default. This logic is now effectively in load_config_internal.
        let load_path = if let Ok(state) = State::get().await {
            let is_exp = state.config_manager.is_experimental_mode().await;
            norisk_versions_path_for(is_exp)
        } else {
            self.config_path.clone()
        };
        let mut loaded_config = self.load_config_internal(&load_path).await.unwrap_or_else(|e| {
            error!(
                "NoriskVersionManager: Critical error in on_state_ready loading config (path: {:?}): {}. Using default Vapour config.",
                load_path,
                e
            );
            default_vapour_versions_config()
        });

        let vapour_defaults = default_vapour_versions_config();
        let vapour_id = vapour_defaults.profiles[0].id;
        if !loaded_config.profiles.iter().any(|p| p.id == vapour_id) {
            loaded_config.profiles = vapour_defaults.profiles;
        }

        let version_count = loaded_config.profiles.len();
        let mut config_guard = self.config.write().await;
        *config_guard = loaded_config;
        drop(config_guard);

        info!("NoriskVersionManager: {} standard version(s) ready", version_count);
        Ok(())
    }
}

/// Returns the default path for the norisk_versions.json file within the launcher directory.
pub fn default_norisk_versions_path() -> PathBuf {
    LAUNCHER_DIRECTORY.root_dir().join(NORISK_VERSIONS_FILENAME)
}
