use axum::{
    extract::State,
    http::{header, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use noriskclient_launcher_v3_lib::minecraft::downloads::vapour_client_download::{
    compare_mc_versions_desc, is_valid_mc_version_id, validate_and_normalize_worker_response,
    VapourClientDownloadService,
};
use noriskclient_launcher_v3_lib::utils::hash_utils::{
    calculate_md5_from_bytes, calculate_sha256_from_bytes,
};
use serde_json::json;
use std::collections::HashMap;
use std::io::Write;
use std::sync::{Arc, Mutex};
use tempfile::TempDir;
use tokio::net::TcpListener;

#[derive(Clone, Default)]
struct MockServerState {
    worker_payload: Arc<Mutex<Option<serde_json::Value>>>,
    jar_bytes_by_path: Arc<Mutex<HashMap<String, Vec<u8>>>>,
    override_sha256_header: Arc<Mutex<Option<String>>>,
}

fn minimal_valid_jar(entry_name: &str) -> Vec<u8> {
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut writer = zip::ZipWriter::new(&mut cursor);
        let options = zip::write::SimpleFileOptions::default();
        writer.start_file(entry_name, options).unwrap();
        writer.write_all(b"{}").unwrap();
        writer.finish().unwrap();
    }
    cursor.into_inner()
}

async fn spawn_mock_cdn(state: MockServerState) -> String {
    async fn handle_versions(State(s): State<MockServerState>) -> impl IntoResponse {
        match s.worker_payload.lock().unwrap().clone() {
            Some(payload) => (StatusCode::OK, Json(payload)).into_response(),
            None => (StatusCode::SERVICE_UNAVAILABLE, "worker unavailable").into_response(),
        }
    }

    async fn handle_jar(
        State(s): State<MockServerState>,
        axum::extract::Path(filename): axum::extract::Path<String>,
    ) -> impl IntoResponse {
        let map = s.jar_bytes_by_path.lock().unwrap();
        match map.get(&filename) {
            Some(bytes) => {
                let sha256 = s
                    .override_sha256_header
                    .lock()
                    .unwrap()
                    .clone()
                    .unwrap_or_else(|| calculate_sha256_from_bytes(bytes));
                let md5 = calculate_md5_from_bytes(bytes);
                let mut headers = axum::http::HeaderMap::new();
                headers.insert(header::ETAG, format!("\"{}\"", md5).parse().unwrap());
                headers.insert("x-amz-meta-sha256", sha256.parse().unwrap());
                (StatusCode::OK, headers, bytes.clone()).into_response()
            }
            None => (StatusCode::NOT_FOUND, "not found").into_response(),
        }
    }

    let app = Router::new()
        .route("/api/versions", get(handle_versions))
        .route("/launcher/versions/:filename", get(handle_jar).head(handle_jar))
        .with_state(state);

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });
    format!("http://{}", addr)
}

#[test]
fn validates_sorts_dedups_and_rejects_untrusted_worker_entries() {
    assert!(is_valid_mc_version_id("1.21.11"));
    assert!(is_valid_mc_version_id("1.21.4"));
    assert!(!is_valid_mc_version_id("../1.21.4"));
    assert!(!is_valid_mc_version_id("vapour-1.21.4"));

    let mut versions = vec!["1.21", "1.21.11", "1.21.1", "1.20.6", "1.21.4"];
    versions.sort_by(|a, b| compare_mc_versions_desc(a, b));
    assert_eq!(versions, vec!["1.21.11", "1.21.4", "1.21.1", "1.21", "1.20.6"]);

    let cdn = "https://cdn.vapourclient.bond";
    let raw = r#"{
        "versions": [
            { "id": "1.21", "filename": "vapour-1.21.jar", "url": "https://cdn.vapourclient.bond/launcher/versions/vapour-1.21.jar", "size": 100 },
            { "id": "1.21.11", "filename": "vapour-1.21.11.jar", "url": "https://cdn.vapourclient.bond/launcher/versions/vapour-1.21.11.jar", "size": 200 },
            { "id": "1.21.4", "filename": "vapour-1.21.4.jar", "url": "https://evil.example/vapour-1.21.4.jar", "size": 300 },
            { "id": "1.21.4", "filename": "vapour-1.21.4.jar", "url": "https://cdn.vapourclient.bond/launcher/versions/vapour-1.21.4.jar", "size": 300 },
            { "id": "1.21.4", "filename": "vapour-1.21.4.jar", "url": "https://cdn.vapourclient.bond/launcher/versions/vapour-1.21.4.jar", "size": 300 },
            { "id": "../bad", "filename": "vapour-../bad.jar", "url": "https://cdn.vapourclient.bond/launcher/versions/vapour-bad.jar" }
        ]
    }"#;

    let parsed = validate_and_normalize_worker_response(raw, cdn).unwrap();
    let ids: Vec<&str> = parsed.iter().map(|v| v.id.as_str()).collect();
    // Evil off-origin URL and path traversal rejected; duplicates collapsed; sorted descending.
    assert_eq!(ids, vec!["1.21.11", "1.21.4", "1.21"]);
}

#[tokio::test]
async fn discovery_handles_empty_single_updates_offline_cache_and_bad_checksum() {
    let temp = TempDir::new().unwrap();
    let state = MockServerState::default();
    let base_url = spawn_mock_cdn(state.clone()).await;
    let api_url = format!("{}/api/versions", base_url);

    // 1. Empty bucket -> empty list, no error.
    *state.worker_payload.lock().unwrap() = Some(json!({ "versions": [] }));
    let empty_res = VapourClientDownloadService::refresh_discovered_versions_in(
        temp.path(),
        &api_url,
        &base_url,
        &HashMap::new(),
    )
    .await;
    assert!(empty_res.online);
    assert!(empty_res.versions.is_empty());

    // 2. Single JAR uploaded while closed -> detected cleanly.
    let jar_1214 = minimal_valid_jar("fabric.mod.json");
    let sha_1214 = calculate_sha256_from_bytes(&jar_1214);
    let md5_1214 = calculate_md5_from_bytes(&jar_1214);
    state
        .jar_bytes_by_path
        .lock()
        .unwrap()
        .insert("vapour-1.21.4.jar".to_string(), jar_1214.clone());
    *state.worker_payload.lock().unwrap() = Some(json!({
        "versions": [
            {
                "id": "1.21.4",
                "filename": "vapour-1.21.4.jar",
                "url": format!("{}/launcher/versions/vapour-1.21.4.jar", base_url),
                "size": jar_1214.len(),
                "etag": format!("\"{}\"", md5_1214),
                "sha256": sha_1214
            }
        ]
    }));

    let single_res = VapourClientDownloadService::refresh_discovered_versions_in(
        temp.path(),
        &api_url,
        &base_url,
        &HashMap::new(),
    )
    .await;
    assert!(single_res.online);
    assert_eq!(single_res.versions.len(), 1);
    assert_eq!(single_res.versions[0].id, "1.21.4");
    assert_eq!(single_res.new_versions, vec!["1.21.4"]);

    // 3. New JAR uploaded while running -> 1.21.11 detected in new_versions and sorted before 1.21.4.
    let jar_12111 = minimal_valid_jar("fabric.mod.json");
    let sha_12111 = calculate_sha256_from_bytes(&jar_12111);
    state
        .jar_bytes_by_path
        .lock()
        .unwrap()
        .insert("vapour-1.21.11.jar".to_string(), jar_12111.clone());
    *state.worker_payload.lock().unwrap() = Some(json!({
        "versions": [
            {
                "id": "1.21.4",
                "filename": "vapour-1.21.4.jar",
                "url": format!("{}/launcher/versions/vapour-1.21.4.jar", base_url),
                "size": jar_1214.len(),
                "sha256": sha_1214
            },
            {
                "id": "1.21.11",
                "filename": "vapour-1.21.11.jar",
                "url": format!("{}/launcher/versions/vapour-1.21.11.jar", base_url),
                "size": jar_12111.len(),
                "sha256": sha_12111
            }
        ]
    }));

    let multi_res = VapourClientDownloadService::refresh_discovered_versions_in(
        temp.path(),
        &api_url,
        &base_url,
        &HashMap::new(),
    )
    .await;
    assert_eq!(
        multi_res.versions.iter().map(|v| v.id.as_str()).collect::<Vec<_>>(),
        vec!["1.21.11", "1.21.4"]
    );
    assert_eq!(multi_res.new_versions, vec!["1.21.11"]);

    // 4. Worker unavailable / offline startup -> returns cached versions cleanly.
    *state.worker_payload.lock().unwrap() = None;
    let offline_res = VapourClientDownloadService::refresh_discovered_versions_in(
        temp.path(),
        &api_url,
        &base_url,
        &HashMap::new(),
    )
    .await;
    assert!(!offline_res.online);
    assert!(offline_res.from_cache);
    assert_eq!(
        offline_res.versions.iter().map(|v| v.id.as_str()).collect::<Vec<_>>(),
        vec!["1.21.11", "1.21.4"]
    );

    // 5. Incorrect file checksum rejected and cache left clean.
    let bad_entry = noriskclient_launcher_v3_lib::minecraft::downloads::vapour_client_download::DiscoveredVapourVersion {
        id: "1.21.11".to_string(),
        filename: "vapour-1.21.11.jar".to_string(),
        url: format!("{}/launcher/versions/vapour-1.21.11.jar", base_url),
        size: Some(jar_12111.len() as u64),
        etag: None,
        sha256: Some("f".repeat(64)),
        md5: None,
        uploaded: None,
    };
    let bad_download = VapourClientDownloadService::ensure_client_jar_cached_in(
        temp.path(),
        &base_url,
        "1.21.11",
        Some(&bad_entry),
    )
    .await;
    assert!(bad_download.is_err());

    // 6. Valid checksum succeeds cleanly.
    let good_entry = noriskclient_launcher_v3_lib::minecraft::downloads::vapour_client_download::DiscoveredVapourVersion {
        id: "1.21.4".to_string(),
        filename: "vapour-1.21.4.jar".to_string(),
        url: format!("{}/launcher/versions/vapour-1.21.4.jar", base_url),
        size: Some(jar_1214.len() as u64),
        etag: Some(format!("\"{}\"", md5_1214)),
        sha256: Some(sha_1214),
        md5: Some(md5_1214),
        uploaded: None,
    };
    let downloaded_path = VapourClientDownloadService::ensure_client_jar_cached_in(
        temp.path(),
        &base_url,
        "1.21.4",
        Some(&good_entry),
    )
    .await
    .unwrap();
    assert!(downloaded_path.exists());
}
