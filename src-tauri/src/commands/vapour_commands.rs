use crate::error::{AppError, CommandError};
use crate::minecraft::downloads::vapour_client_download::{
    get_memory_discovered_versions, is_valid_mc_version_id, DiscoveredVapourVersion,
    VapourCdnStatus, VapourClientDownloadService, VapourVersionDiscoveryState,
};
use crate::state::profile_state::{ModLoader, Profile};
use crate::state::state_manager::State;
use serde::Serialize;
use std::collections::HashMap;
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallVapourVersionResult {
    pub mc_version: String,
    pub profile_id: Uuid,
    pub installed_files: Vec<String>,
    pub state: VapourVersionDiscoveryState,
}

fn is_vapour_managed_profile(profile: &Profile) -> bool {
    profile.loader == ModLoader::Fabric
        && (profile.source_standard_profile_id.is_some()
            || profile.use_vapour_client == Some(true))
}

async fn collect_vapour_profile_ids() -> HashMap<String, Uuid> {
    let mut ids = HashMap::new();
    let Ok(state) = State::get().await else {
        return ids;
    };
    if let Ok(profiles) = state.profile_manager.list_profiles().await {
        // Prefer standard profile copies first, then custom opted-in Fabric profiles.
        for p in &profiles {
            if p.loader == ModLoader::Fabric && p.source_standard_profile_id.is_some() {
                ids.entry(p.game_version.clone()).or_insert(p.id);
            }
        }
        for p in &profiles {
            if is_vapour_managed_profile(p) {
                ids.entry(p.game_version.clone()).or_insert(p.id);
            }
        }
    }
    ids
}

fn find_trusted_entry(mc_version: &str) -> Option<DiscoveredVapourVersion> {
    get_memory_discovered_versions()
        .into_iter()
        .find(|v| v.id == mc_version)
        .or_else(|| {
            VapourClientDownloadService::load_discovered_cache_sync()
                .versions
                .into_iter()
                .find(|v| v.id == mc_version)
        })
}

#[tauri::command]
pub async fn get_vapour_cdn_status(
    mc_version: Option<String>,
) -> Result<VapourCdnStatus, CommandError> {
    Ok(VapourClientDownloadService::check_cdn_status_for(mc_version.as_deref()).await)
}

#[tauri::command]
pub async fn get_cached_vapour_versions() -> Result<VapourVersionDiscoveryState, CommandError> {
    let profile_ids = collect_vapour_profile_ids().await;
    Ok(VapourClientDownloadService::get_cached_discovery_state(&profile_ids).await)
}

#[tauri::command]
pub async fn refresh_vapour_versions(
    app: AppHandle,
) -> Result<VapourVersionDiscoveryState, CommandError> {
    let profile_ids = collect_vapour_profile_ids().await;
    let mut discovery = VapourClientDownloadService::refresh_discovered_versions(&profile_ids).await;

    if let Ok(state) = State::get().await {
        let _ = state
            .norisk_version_manager
            .apply_discovery_state(&discovery)
            .await;
        if discovery.online {
            if let Err(e) = state.profile_manager.sync_standard_profiles().await {
                log::warn!(
                    "[Vapour] Failed to sync standard profiles after refresh: {}",
                    e
                );
            }
            let updated_ids = collect_vapour_profile_ids().await;
            for item in &mut discovery.versions {
                item.profile_id = updated_ids.get(&item.id).copied();
            }
        }
    }

    let _ = app.emit("vapour_versions_updated", &discovery);
    Ok(discovery)
}

#[tauri::command]
pub async fn install_vapour_version(
    app: AppHandle,
    mc_version: String,
) -> Result<InstallVapourVersionResult, CommandError> {
    let normalized = mc_version.trim().to_string();
    if !is_valid_mc_version_id(&normalized) {
        return Err(CommandError::from(AppError::Other(format!(
            "Invalid Minecraft version identifier '{}'",
            mc_version
        ))));
    }

    let state = State::get().await?;
    let mut trusted_entry = find_trusted_entry(&normalized);
    if trusted_entry.is_none() {
        let profile_ids = collect_vapour_profile_ids().await;
        let _ = VapourClientDownloadService::refresh_discovered_versions(&profile_ids).await;
        trusted_entry = find_trusted_entry(&normalized);
    }

    let trusted = trusted_entry.ok_or_else(|| {
        AppError::Other(format!(
            "Minecraft {} is not currently listed by the Vapour CDN discovery service.",
            normalized
        ))
    })?;

    let standard_profile = state
        .norisk_version_manager
        .upsert_version_profile(&normalized)
        .await?;
    state.profile_manager.sync_standard_profiles().await?;

    let profiles = state.profile_manager.list_profiles().await?;
    let profile = profiles
        .into_iter()
        .find(|p| p.source_standard_profile_id == Some(standard_profile.id))
        .ok_or_else(|| {
            AppError::Other(format!(
                "Could not locate synced Vapour profile for Minecraft {}",
                normalized
            ))
        })?;

    let instance_dir = state
        .profile_manager
        .calculate_instance_path_for_profile(&profile)?;
    let existing_deps =
        VapourClientDownloadService::detect_existing_deps(&profile, &instance_dir).await;
    let prepared = VapourClientDownloadService::prepare_for_instance_for_version(
        &instance_dir,
        &normalized,
        Some(profile.id),
        existing_deps,
        Some(&trusted),
    )
    .await?;

    let profile_ids = collect_vapour_profile_ids().await;
    let updated_state = VapourClientDownloadService::get_cached_discovery_state(&profile_ids).await;
    let _ = app.emit("vapour_versions_updated", &updated_state);

    Ok(InstallVapourVersionResult {
        mc_version: normalized,
        profile_id: profile.id,
        installed_files: prepared.installed_filenames,
        state: updated_state,
    })
}

#[tauri::command]
pub async fn sync_vapour_client_mods(profile_id: Uuid) -> Result<Vec<String>, CommandError> {
    let state = State::get().await?;
    let profile = state.profile_manager.get_profile(profile_id).await?;
    if !VapourClientDownloadService::is_vapour_target(
        &profile.game_version,
        profile.loader.as_str(),
    ) {
        return Err(CommandError::from(AppError::Other(format!(
            "Vapour Client supports Fabric profiles with valid Minecraft versions; '{}' is {} ({}).",
            profile.name,
            profile.game_version,
            profile.loader.as_str()
        ))));
    }
    let instance_dir = state
        .profile_manager
        .calculate_instance_path_for_profile(&profile)?;
    let existing_deps =
        VapourClientDownloadService::detect_existing_deps(&profile, &instance_dir).await;
    let trusted_entry = find_trusted_entry(&profile.game_version);
    let prepared = VapourClientDownloadService::prepare_for_instance_for_version(
        &instance_dir,
        &profile.game_version,
        Some(profile_id),
        existing_deps,
        trusted_entry.as_ref(),
    )
    .await?;
    Ok(prepared.installed_filenames)
}
