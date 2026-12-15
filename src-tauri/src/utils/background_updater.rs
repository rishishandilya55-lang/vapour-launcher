use crate::config::{ProjectDirsExt, LAUNCHER_DIRECTORY};
use crate::error::Result;
use crate::state::state_manager::State;
use crate::utils::file_utils::write_atomic_sync;
use crate::utils::metered_network;
use crate::utils::updater_utils::{self, UpdateInfo};
use log::{info, warn};
use rand::Rng;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const CHECK_INTERVAL_SECS: std::ops::RangeInclusive<u64> = 5 * 60..=15 * 60;
const RELEASE_FILE: &str = "release.json";
const PACKAGE_FILE: &str = "package";

#[derive(Clone, Serialize)]
pub struct LauncherUpdate {
    #[serde(flatten)]
    pub info: UpdateInfo,
    pub ready: bool,
}

const LAUNCHER_UPDATE_EVENT: &str = "launcher_update";

#[derive(Debug, PartialEq)]
pub struct DownloadedUpdate {
    pub release: serde_json::Value,
    pub package: Vec<u8>,
}

#[derive(Serialize, Deserialize)]
struct ReleaseFile {
    beta_channel: bool,
    release: serde_json::Value,
}

static DETECTED_UPDATE: Mutex<Option<LauncherUpdate>> = Mutex::new(None);
static AUTO_INSTALL_ATTEMPTED: Mutex<Option<String>> = Mutex::new(None);

fn detected_lock() -> MutexGuard<'static, Option<LauncherUpdate>> {
    DETECTED_UPDATE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn ready_update() -> Option<LauncherUpdate> {
    detected_lock().clone()
}

pub fn set_detected_update(app: Option<&AppHandle>, info: Option<UpdateInfo>) {
    let next = info.map(|info| LauncherUpdate { info, ready: true });
    *detected_lock() = next.clone();
    if let (Some(app_handle), Some(update)) = (app, next) {
        announce(app_handle, update.info, update.ready);
    }
}

fn announce(app: &AppHandle, info: UpdateInfo, ready: bool) {
    if let Err(e) = app.emit(LAUNCHER_UPDATE_EVENT, LauncherUpdate { info, ready }) {
        warn!("[Updater] Could not tell the window about update: {}", e);
    }
}

fn pending_dir() -> PathBuf {
    LAUNCHER_DIRECTORY.root_dir().join("pending_update")
}

pub fn save_downloaded(
    dir: &Path,
    beta_channel: bool,
    release: &serde_json::Value,
    package: &[u8],
) -> Result<()> {
    std::fs::create_dir_all(dir)?;
    write_atomic_sync(&dir.join(PACKAGE_FILE), package)?;
    let release = ReleaseFile {
        beta_channel,
        release: release.clone(),
    };
    write_atomic_sync(&dir.join(RELEASE_FILE), &serde_json::to_vec(&release)?)
}

pub fn take_downloaded(dir: &Path, beta_channel: bool) -> Option<DownloadedUpdate> {
    let release = std::fs::read(dir.join(RELEASE_FILE));
    let package = std::fs::read(dir.join(PACKAGE_FILE));
    discard_downloaded(dir);
    let release: ReleaseFile = serde_json::from_slice(&release.ok()?).ok()?;
    if release.beta_channel != beta_channel {
        return None;
    }
    Some(DownloadedUpdate {
        release: release.release,
        package: package.ok()?,
    })
}

pub fn discard_downloaded(dir: &Path) {
    if let Err(e) = std::fs::remove_dir_all(dir) {
        if e.kind() != std::io::ErrorKind::NotFound {
            warn!("[Updater] Could not remove the downloaded update: {}", e);
        }
    }
}

struct UpdatePreferences {
    beta_channel: bool,
    auto_install: bool,
}

async fn update_preferences() -> Option<UpdatePreferences> {
    if updater_utils::is_flatpak() {
        return None;
    }
    let config = State::get().await.ok()?.config_manager.get_config().await;
    if !config.auto_check_updates {
        return None;
    }
    Some(UpdatePreferences {
        beta_channel: config.check_beta_channel,
        auto_install: config.auto_install_updates,
    })
}

pub fn next_check_in() -> Duration {
    Duration::from_secs(rand::thread_rng().gen_range(CHECK_INTERVAL_SECS))
}

pub fn spawn(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        // Short initial delay so window boot and profile sync complete first.
        tokio::time::sleep(Duration::from_secs(4)).await;
        loop {
            if let Some(prefs) = update_preferences().await {
                if !metered_network::is_metered().await {
                    if let Err(e) = check_and_announce(&app, prefs).await {
                        warn!("[Updater] Background check failed: {}", e);
                    }
                } else {
                    info!("[Updater] Metered network detected; deferring automatic update check");
                }
            }
            tokio::time::sleep(next_check_in()).await;
        }
    });
}

async fn check_and_announce(app: &AppHandle, prefs: UpdatePreferences) -> Result<()> {
    let info = updater_utils::check_update_available(app, prefs.beta_channel).await?;
    let detected_version = info.as_ref().map(|u| u.version.clone());
    set_detected_update(Some(app), info);

    let allow_auto_install = !cfg!(debug_assertions)
        || std::env::var_os("VAPOUR_ALLOW_DEBUG_AUTO_UPDATE").is_some();
    if let (Some(ver), true, true) = (detected_version, prefs.auto_install, allow_auto_install) {
        let already_tried = AUTO_INSTALL_ATTEMPTED
            .lock()
            .ok()
            .and_then(|g| g.clone())
            .as_deref()
            == Some(ver.as_str());
        if !already_tried {
            if let Ok(mut guard) = AUTO_INSTALL_ATTEMPTED.lock() {
                *guard = Some(ver.clone());
            }
            info!("[Updater] Auto-install enabled; downloading v{} from CDN...", ver);
            if let Err(err) =
                updater_utils::download_and_install_update(app, prefs.beta_channel).await
            {
                warn!("[Updater] Background auto-install failed: {}", err);
            }
        }
    }
    Ok(())
}

pub fn install_on_exit() {
    // Discard any leftover legacy staged directory if present.
    discard_downloaded(&pending_dir());
}
