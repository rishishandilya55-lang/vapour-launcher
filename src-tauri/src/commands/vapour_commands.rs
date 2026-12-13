use crate::error::{AppError, CommandError};
use crate::minecraft::downloads::vapour_client_download::{
    VapourCdnStatus, VapourClientDownloadService,
};
use crate::state::state_manager::State;
use uuid::Uuid;

#[tauri::command]
pub async fn get_vapour_cdn_status() -> Result<VapourCdnStatus, CommandError> {
    Ok(VapourClientDownloadService::check_cdn_status().await)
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
            "Vapour Client currently only supports Minecraft 1.21.4 (Fabric); '{}' is {} ({}). More versions coming soon.",
            profile.name,
            profile.game_version,
            profile.loader.as_str()
        ))));
    }
    let instance_dir = state
        .profile_manager
        .calculate_instance_path_for_profile(&profile)?;
    let prepared = VapourClientDownloadService::prepare_for_instance(&instance_dir, Some(profile_id)).await?;
    Ok(prepared.installed_filenames)
}
