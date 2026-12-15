use chrono::Utc;
use noriskclient_launcher_v3_lib::minecraft::downloads::vapour_client_download::{
    detect_existing_deps_from_profile, is_vapour_supported_profile, should_inject_vapour_client,
    ExistingVapourDeps, FABRIC_API_CF_PROJECT_ID, FABRIC_API_PROJECT_ID, OWO_LIB_CF_PROJECT_ID,
    OWO_LIB_PROJECT_ID,
};
use noriskclient_launcher_v3_lib::state::profile_state::{
    Mod, ModLoader, ModSource, Profile, ProfileSettings, ProfileState,
};
use std::collections::HashSet;
use uuid::Uuid;

fn test_profile(game_version: &str, loader: ModLoader, is_standard: bool, use_vapour: Option<bool>) -> Profile {
    Profile {
        id: Uuid::new_v4(),
        name: "Test Profile".to_string(),
        path: "test-profile".to_string(),
        game_version: game_version.to_string(),
        loader,
        loader_version: None,
        created: Utc::now(),
        last_played: None,
        settings: ProfileSettings::default(),
        state: ProfileState::NotInstalled,
        mods: Vec::new(),
        selected_norisk_pack_id: None,
        disabled_norisk_mods_detailed: HashSet::new(),
        source_standard_profile_id: None,
        group: None,
        use_shared_minecraft_folder: false,
        is_standard_version: is_standard,
        description: None,
        banner: None,
        background: None,
        norisk_information: None,
        modpack_info: None,
        preferred_account_id: None,
        playtime_seconds: 0,
        sync_pack_ids: Vec::new(),
        use_vapour_client: use_vapour,
        extra: Default::default(),
    }
}

fn modrinth_mod(project_id: &str, file_name: &str, enabled: bool) -> Mod {
    Mod {
        id: Uuid::new_v4(),
        source: ModSource::Modrinth {
            project_id: project_id.to_string(),
            version_id: "ver".to_string(),
            file_name: file_name.to_string(),
            download_url: "https://example.invalid/mod.jar".to_string(),
            file_hash_sha1: None,
        },
        enabled,
        display_name: None,
        version: None,
        game_versions: None,
        file_name_override: None,
        associated_loader: Some(ModLoader::Fabric),
        mod_loaders: vec![ModLoader::Fabric],
        modpack_origin: None,
        updates_enabled: true,
        force_include_versions: Vec::new(),
        extra: Default::default(),
    }
}

#[test]
fn injects_only_for_standard_or_explicitly_opted_in_1_21_4_fabric_profiles() {
    let standard = test_profile("1.21.4", ModLoader::Fabric, true, None);
    assert!(is_vapour_supported_profile(&standard));
    assert!(should_inject_vapour_client(&standard));

    let modpack_unset = test_profile("1.21.4", ModLoader::Fabric, false, None);
    assert!(is_vapour_supported_profile(&modpack_unset));
    assert!(!should_inject_vapour_client(&modpack_unset));

    let modpack_declined = test_profile("1.21.4", ModLoader::Fabric, false, Some(false));
    assert!(!should_inject_vapour_client(&modpack_declined));

    let modpack_opted_in = test_profile("1.21.4", ModLoader::Fabric, false, Some(true));
    assert!(should_inject_vapour_client(&modpack_opted_in));

    let forge_profile = test_profile("1.21.4", ModLoader::Forge, false, Some(true));
    assert!(!is_vapour_supported_profile(&forge_profile));
    assert!(!should_inject_vapour_client(&forge_profile));

    let old_mc = test_profile("1.20.1", ModLoader::Fabric, false, Some(true));
    assert!(!is_vapour_supported_profile(&old_mc));
    assert!(!should_inject_vapour_client(&old_mc));
}

#[test]
fn detects_modpack_provided_dependencies_without_overwriting() {
    let mut profile = test_profile("1.21.4", ModLoader::Fabric, false, Some(true));
    assert_eq!(
        detect_existing_deps_from_profile(&profile, &[]),
        ExistingVapourDeps {
            has_fabric_api: false,
            has_owo_lib: false,
        }
    );

    // Disabled mod entry should NOT count as providing fabric-api.
    profile.mods.push(modrinth_mod(
        FABRIC_API_PROJECT_ID,
        "fabric-api-0.115.0+1.21.4.jar",
        false,
    ));
    assert!(!detect_existing_deps_from_profile(&profile, &[]).has_fabric_api);

    // Enabled Modrinth fabric-api counts; owo-lib still missing.
    profile.mods[0].enabled = true;
    assert_eq!(
        detect_existing_deps_from_profile(&profile, &[]),
        ExistingVapourDeps {
            has_fabric_api: true,
            has_owo_lib: false,
        }
    );

    // Unmanaged override JAR for owo-lib also detected.
    assert_eq!(
        detect_existing_deps_from_profile(&profile, &["owo-lib-0.12.20+1.21.4.jar".to_string()]),
        ExistingVapourDeps {
            has_fabric_api: true,
            has_owo_lib: true,
        }
    );

    // CurseForge project IDs for both are recognized too.
    let mut cf_profile = test_profile("1.21.4", ModLoader::Fabric, false, Some(true));
    cf_profile.mods.push(Mod {
        id: Uuid::new_v4(),
        source: ModSource::CurseForge {
            project_id: FABRIC_API_CF_PROJECT_ID.to_string(),
            file_id: "1".to_string(),
            file_name: "custom-fapi.jar".to_string(),
            download_url: "https://example.invalid/fapi.jar".to_string(),
            file_hash_sha1: None,
            file_fingerprint: None,
        },
        enabled: true,
        display_name: None,
        version: None,
        game_versions: None,
        file_name_override: None,
        associated_loader: Some(ModLoader::Fabric),
        mod_loaders: vec![ModLoader::Fabric],
        modpack_origin: None,
        updates_enabled: true,
        force_include_versions: Vec::new(),
        extra: Default::default(),
    });
    cf_profile.mods.push(modrinth_mod(OWO_LIB_PROJECT_ID, "owo.jar", true));
    assert_eq!(
        detect_existing_deps_from_profile(&cf_profile, &[]),
        ExistingVapourDeps {
            has_fabric_api: true,
            has_owo_lib: true,
        }
    );
    let _ = OWO_LIB_CF_PROJECT_ID;
}
