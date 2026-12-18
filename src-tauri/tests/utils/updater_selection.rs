use noriskclient_launcher_v3_lib::utils::updater_utils::{
    extract_github_asset_sha256, normalize_sha256, parse_cdn_manifest_update,
    parse_release_version, select_best_update, select_release_asset, select_update_with_sha256,
    CdnManifestCandidate, CdnProbeResult, GitHubAsset, GitHubRelease, ResolvedGitHubUpdate,
    DEFAULT_CDN_MANIFEST_URL,
};

fn asset(name: &str) -> GitHubAsset {
    GitHubAsset {
        name: name.to_string(),
        browser_download_url: format!("https://example.invalid/{name}"),
        size: 1024,
        digest: None,
    }
}

fn asset_with_sha(name: &str, sha256_hex: &str) -> GitHubAsset {
    GitHubAsset {
        name: name.to_string(),
        browser_download_url: format!("https://github.com/rishishandilya55-lang/vapour-launcher/releases/download/test/{name}"),
        size: 4096,
        digest: Some(format!("sha256:{sha256_hex}")),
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

#[test]
fn reconciles_github_sha256_with_cdn_availability() {
    let sha_new = "a".repeat(64);
    let sha_old = "b".repeat(64);
    let sha_local = "c".repeat(64);
    let cdn_base = "https://cdn.vapourclient.bond";

    let gh_asset = asset_with_sha("VapourLauncher-Linux-Portable-x86_64.AppImage", &sha_new);
    assert_eq!(
        extract_github_asset_sha256(&gh_asset).as_deref(),
        Some(sha_new.as_str())
    );
    assert_eq!(
        normalize_sha256(&format!("SHA256:{}  file.bin", sha_new.to_ascii_uppercase())).as_deref(),
        Some(sha_new.as_str())
    );

    let github_newer = ResolvedGitHubUpdate {
        version: "0.6.33".to_string(),
        tag: "v0.6.33".to_string(),
        date: Some("2026-12-18T12:00:00Z".to_string()),
        body: Some("Release 0.6.33".to_string()),
        asset_name: gh_asset.name.clone(),
        download_url: gh_asset.browser_download_url.clone(),
        fallback_download_url: None,
        html_url: "https://github.com/rishishandilya55-lang/vapour-launcher/releases/tag/v0.6.33".to_string(),
        is_prerelease: false,
        sha256: Some(sha_new.clone()),
        commit: Some("1111111111111111111111111111111111111111".to_string()),
        source: "github".to_string(),
    };

    // 1. CDN manifest was not bumped (0.6.32), BUT CDN binary SHA-256 matches GitHub's newer SHA-256 -> download fast from CDN!
    let cdn_mirrored = CdnProbeResult {
        manifest: Some(CdnManifestCandidate {
            version: parse_release_version("0.6.32").unwrap(),
            is_prerelease: false,
            date: Some("2026-12-18T12:05:00Z".to_string()),
            body: None,
            asset_name: "VapourLauncher-Linux-Portable-x86_64.AppImage".to_string(),
            download_url: format!("{cdn_base}/VapourLauncher-Linux-Portable-x86_64.AppImage"),
            sha256: Some(sha_new.clone()),
            commit: None,
        }),
        default_asset_name: "VapourLauncher-Linux-Portable-x86_64.AppImage".to_string(),
        default_asset_url: format!("{cdn_base}/VapourLauncher-Linux-Portable-x86_64.AppImage"),
        sidecar_or_header_sha256: Some(sha_new.clone()),
        asset_exists_on_cdn: true,
        last_modified_date: None,
    };
    let chosen_cdn = select_update_with_sha256(
        "0.6.32",
        Some(&sha_local),
        Some("0000000000000000000000000000000000000000"),
        Some(1700000000),
        Some(&cdn_mirrored),
        Some(&github_newer),
        cdn_base,
    )
    .expect("should pick update");
    assert_eq!(chosen_cdn.source, "cdn");
    assert_eq!(
        chosen_cdn.download_url,
        "https://cdn.vapourclient.bond/VapourLauncher-Linux-Portable-x86_64.AppImage"
    );
    assert_eq!(
        chosen_cdn.fallback_download_url.as_deref(),
        Some(gh_asset.browser_download_url.as_str())
    );
    assert_eq!(chosen_cdn.sha256.as_deref(), Some(sha_new.as_str()));

    // 2. CDN still holds an old SHA-256 while GitHub has a newer SHA-256 -> fall back to GitHub download URL.
    let cdn_stale = CdnProbeResult {
        manifest: Some(CdnManifestCandidate {
            version: parse_release_version("0.6.32").unwrap(),
            is_prerelease: false,
            date: Some("2026-12-17T10:00:00Z".to_string()),
            body: None,
            asset_name: "VapourLauncher-Linux-Portable-x86_64.AppImage".to_string(),
            download_url: format!("{cdn_base}/VapourLauncher-Linux-Portable-x86_64.AppImage"),
            sha256: Some(sha_old.clone()),
            commit: None,
        }),
        default_asset_name: "VapourLauncher-Linux-Portable-x86_64.AppImage".to_string(),
        default_asset_url: format!("{cdn_base}/VapourLauncher-Linux-Portable-x86_64.AppImage"),
        sidecar_or_header_sha256: Some(sha_old),
        asset_exists_on_cdn: true,
        last_modified_date: None,
    };
    let chosen_gh = select_update_with_sha256(
        "0.6.32",
        Some(&sha_local),
        Some("0000000000000000000000000000000000000000"),
        Some(1700000000),
        Some(&cdn_stale),
        Some(&github_newer),
        cdn_base,
    )
    .expect("should pick github update");
    assert_eq!(chosen_gh.source, "github");
    assert_eq!(chosen_gh.download_url, gh_asset.browser_download_url);
    assert_eq!(chosen_gh.sha256.as_deref(), Some(sha_new.as_str()));

    // 3. Same semver (0.6.32 test-build): local binary SHA-256 differs -> detects update; once matching -> None!
    let mut github_same_ver = github_newer.clone();
    github_same_ver.version = "0.6.32".to_string();
    github_same_ver.tag = "test-build".to_string();
    github_same_ver.is_prerelease = true;

    let rolling_update = select_update_with_sha256(
        "0.6.32",
        Some(&sha_local),
        Some("0000000000000000000000000000000000000000"),
        Some(1700000000),
        Some(&cdn_mirrored),
        Some(&github_same_ver),
        cdn_base,
    )
    .expect("should update when rolling SHA-256 differs");
    assert_eq!(rolling_update.source, "cdn");

    let already_up_to_date = select_update_with_sha256(
        "0.6.32",
        Some(&sha_new),
        Some("0000000000000000000000000000000000000000"),
        Some(1700000000),
        Some(&cdn_mirrored),
        Some(&github_same_ver),
        cdn_base,
    );
    assert!(already_up_to_date.is_none());
}
