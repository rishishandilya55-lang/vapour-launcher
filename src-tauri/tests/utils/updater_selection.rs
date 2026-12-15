use noriskclient_launcher_v3_lib::utils::updater_utils::{
    parse_cdn_manifest_update, parse_release_version, select_best_update, select_release_asset,
    GitHubAsset, GitHubRelease, DEFAULT_CDN_MANIFEST_URL,
};

fn asset(name: &str) -> GitHubAsset {
    GitHubAsset {
        name: name.to_string(),
        browser_download_url: format!("https://example.invalid/{name}"),
        size: 1024,
    }
}

fn release(tag: &str, prerelease: bool, draft: bool, assets: Vec<GitHubAsset>) -> GitHubRelease {
    GitHubRelease {
        tag_name: tag.to_string(),
        name: format!("Vapour Launcher {tag}"),
        body: Some("Release notes".to_string()),
        prerelease,
        draft,
        published_at: Some("2026-12-15T12:00:00Z".to_string()),
        html_url: format!("https://github.com/rishishandilya55-lang/vapour-launcher/releases/tag/{tag}"),
        assets,
    }
}

#[test]
fn parses_semver_from_tags_and_titles() {
    assert_eq!(parse_release_version("v0.6.33").unwrap().to_string(), "0.6.33");
    assert_eq!(parse_release_version("0.7.0-beta.2").unwrap().to_string(), "0.7.0-beta.2");
    assert_eq!(
        parse_release_version("Vapour Launcher v0.6.34").unwrap().to_string(),
        "0.6.34"
    );
    assert_eq!(parse_release_version("test-build"), None);
}

#[test]
fn selects_platform_installer_and_ignores_signatures() {
    let assets = vec![
        asset("VapourLauncher-Windows-setup.exe.sig"),
        asset("VapourLauncher-Windows-setup.exe"),
        asset("VapourLauncher-Linux-Portable-x86_64.AppImage"),
        asset("VapourLauncher-MacOS-arm64.dmg"),
        asset("VapourLauncher-MacOS-x86_64.dmg"),
    ];

    assert_eq!(
        select_release_asset(&assets, "windows", "x86_64").unwrap().name,
        "VapourLauncher-Windows-setup.exe"
    );
    assert_eq!(
        select_release_asset(&assets, "linux", "x86_64").unwrap().name,
        "VapourLauncher-Linux-Portable-x86_64.AppImage"
    );
    assert_eq!(
        select_release_asset(&assets, "macos", "aarch64").unwrap().name,
        "VapourLauncher-MacOS-arm64.dmg"
    );
    assert_eq!(
        select_release_asset(&assets, "macos", "x86_64").unwrap().name,
        "VapourLauncher-MacOS-x86_64.dmg"
    );
}

#[test]
fn picks_newest_valid_release_for_channel() {
    let releases = vec![
        release("test-build", true, false, vec![asset("VapourLauncher-Windows-setup.exe")]),
        release("v0.6.34-beta.1", true, false, vec![asset("VapourLauncher-Windows-setup.exe")]),
        release("v0.6.33", false, false, vec![asset("VapourLauncher-Windows-setup.exe")]),
        release("v0.6.35", false, true, vec![asset("VapourLauncher-Windows-setup.exe")]),
    ];

    // Stable channel ignores prereleases and drafts
    let stable = select_best_update(&releases, "0.6.32", false, "windows", "x86_64").unwrap();
    assert_eq!(stable.version, "0.6.33");

    // Beta channel picks newer prerelease 0.6.34-beta.1
    let beta = select_best_update(&releases, "0.6.32", true, "windows", "x86_64").unwrap();
    assert_eq!(beta.version, "0.6.34-beta.1");

    // Up to date returns None
    assert!(select_best_update(&releases, "0.6.33", false, "windows", "x86_64").is_none());
}

#[test]
fn parses_cdn_manifest_json_and_defaults() {
    assert_eq!(
        DEFAULT_CDN_MANIFEST_URL,
        "https://cdn.vapourclient.bond/launcher-version.json"
    );

    // Version-only JSON resolves default CDN asset URLs per OS
    let minimal = r#"{ "version": "0.6.33", "notes": "CDN release" }"#;
    let linux_update = parse_cdn_manifest_update(
        minimal,
        "0.6.32",
        false,
        "linux",
        "x86_64",
        "https://cdn.vapourclient.bond",
    )
    .unwrap()
    .unwrap();
    assert_eq!(linux_update.version, "0.6.33");
    assert_eq!(
        linux_update.download_url,
        "https://cdn.vapourclient.bond/VapourLauncher-Linux-Portable-x86_64.AppImage"
    );
    assert_eq!(linux_update.body.as_deref(), Some("CDN release"));

    // Explicit URLs and beta version respected
    let full = r#"{
        "version": "0.6.33",
        "beta_version": "0.6.34-beta.1",
        "windows": "/custom/Vapour-Setup.exe"
    }"#;
    let win_stable = parse_cdn_manifest_update(
        full,
        "0.6.32",
        false,
        "windows",
        "x86_64",
        "https://cdn.vapourclient.bond",
    )
    .unwrap()
    .unwrap();
    assert_eq!(win_stable.version, "0.6.33");
    assert_eq!(
        win_stable.download_url,
        "https://cdn.vapourclient.bond/custom/Vapour-Setup.exe"
    );

    let win_beta = parse_cdn_manifest_update(
        full,
        "0.6.33",
        true,
        "windows",
        "x86_64",
        "https://cdn.vapourclient.bond",
    )
    .unwrap()
    .unwrap();
    assert_eq!(win_beta.version, "0.6.34-beta.1");
    assert!(win_beta.is_prerelease);

    // Same or older version returns Ok(None)
    assert!(parse_cdn_manifest_update(
        minimal,
        "0.6.33",
        false,
        "linux",
        "x86_64",
        "https://cdn.vapourclient.bond",
    )
    .unwrap()
    .is_none());

    // Plain-text version also works
    let plain = parse_cdn_manifest_update(
        "0.6.35\n",
        "0.6.32",
        false,
        "macos",
        "aarch64",
        "https://cdn.vapourclient.bond",
    )
    .unwrap()
    .unwrap();
    assert_eq!(
        plain.download_url,
        "https://cdn.vapourclient.bond/VapourLauncher-MacOS-arm64.dmg"
    );
}
