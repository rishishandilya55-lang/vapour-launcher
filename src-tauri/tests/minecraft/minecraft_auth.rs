use noriskclient_launcher_v3_lib::error::AppError;
use noriskclient_launcher_v3_lib::minecraft::auth::minecraft_auth::*;
use reqwest::StatusCode;

fn deserialize_failure(status: StatusCode) -> AppError {
    let source = serde_json::from_str::<serde_json::Value>("<html>login</html>").unwrap_err();
    AppError::MinecraftAuthenticationError(MinecraftAuthenticationError::DeserializeResponse {
        step: MinecraftAuthStep::RefreshOAuthToken,
        raw: "<html>login</html>".to_string(),
        source,
        status_code: status,
    })
}

#[test]
fn keeps_cached_credentials_on_captive_portal_body() {
    assert!(keep_cached_credentials_reason(&deserialize_failure(StatusCode::OK)).is_some());
}

#[test]
fn keeps_cached_credentials_on_rate_limit_and_server_errors() {
    assert!(
        keep_cached_credentials_reason(&deserialize_failure(StatusCode::TOO_MANY_REQUESTS))
            .is_some()
    );
    assert!(keep_cached_credentials_reason(&deserialize_failure(
        StatusCode::INTERNAL_SERVER_ERROR
    ))
    .is_some());
    assert!(
        keep_cached_credentials_reason(&deserialize_failure(StatusCode::BAD_GATEWAY)).is_some()
    );
}

#[test]
fn does_not_mask_real_auth_rejections() {
    assert!(
        keep_cached_credentials_reason(&deserialize_failure(StatusCode::BAD_REQUEST)).is_none()
    );
    assert!(
        keep_cached_credentials_reason(&deserialize_failure(StatusCode::UNAUTHORIZED)).is_none()
    );
    assert!(keep_cached_credentials_reason(&deserialize_failure(StatusCode::FORBIDDEN)).is_none());
}

#[test]
fn ignores_unrelated_errors() {
    assert!(keep_cached_credentials_reason(&AppError::NoCredentialsError).is_none());
    assert!(keep_cached_credentials_reason(&AppError::Other("boom".to_string())).is_none());
}

#[test]
fn does_not_treat_request_error_as_unreachable() {
    assert!(keep_cached_credentials_reason(&AppError::RequestError(
        "Request failed with status 401 Unauthorized".to_string()
    ))
    .is_none());
}

#[test]
fn offline_toast_only_on_true_unreachable() {
    assert!(!is_offline_error(&deserialize_failure(StatusCode::OK)));
    assert!(!is_offline_error(&deserialize_failure(
        StatusCode::TOO_MANY_REQUESTS
    )));
    assert!(!is_offline_error(&deserialize_failure(
        StatusCode::INTERNAL_SERVER_ERROR
    )));
    assert!(!is_offline_error(&deserialize_failure(
        StatusCode::BAD_REQUEST
    )));
    assert!(!is_offline_error(&AppError::RequestError(
        "boom".to_string()
    )));
    assert!(!is_offline_error(&AppError::NoCredentialsError));
}

#[test]
fn transient_auth_failures_become_service_unavailable() {
    for status in [
        StatusCode::OK,
        StatusCode::TOO_MANY_REQUESTS,
        StatusCode::BAD_GATEWAY,
    ] {
        assert!(matches!(
            credentials_unavailable_error(&deserialize_failure(status)),
            AppError::AuthServiceUnavailable
        ));
    }
}

#[test]
fn rejected_or_unknown_auth_failures_stay_no_credentials() {
    for err in [
        deserialize_failure(StatusCode::BAD_REQUEST),
        deserialize_failure(StatusCode::UNAUTHORIZED),
        AppError::NoCredentialsError,
        AppError::Other("boom".to_string()),
    ] {
        assert!(matches!(
            credentials_unavailable_error(&err),
            AppError::NoCredentialsError
        ));
    }
}

#[tokio::test]
async fn unreachable_auth_host_becomes_service_unavailable() {
    let source = reqwest::Client::new()
        .get("http://127.0.0.1:1")
        .send()
        .await
        .unwrap_err();
    let err = AppError::MinecraftAuthenticationError(MinecraftAuthenticationError::Request {
        step: MinecraftAuthStep::RefreshOAuthToken,
        source,
    });
    assert!(matches!(
        credentials_unavailable_error(&err),
        AppError::AuthServiceUnavailable
    ));
}

#[test]
fn frontend_sees_distinct_error_kinds() {
    use noriskclient_launcher_v3_lib::error::CommandError;
    assert_eq!(
        CommandError::from(AppError::AuthServiceUnavailable).kind,
        "AuthServiceUnavailable"
    );
    assert_eq!(
        CommandError::from(AppError::NoCredentialsError).kind,
        "NoCredentialsError"
    );
}

#[test]
fn offline_player_uuid_matches_minecraft_v3_spec() {
    assert_eq!(
        offline_player_uuid("Steve").to_string(),
        "5627dd98-e6be-3c21-b8a8-e92344183641"
    );
}

#[test]
fn offline_username_validation_enforces_minecraft_rules() {
    assert_eq!(validate_offline_username(" Steve_01 ").unwrap(), "Steve_01");
    assert!(validate_offline_username("").is_err());
    assert!(validate_offline_username("   ").is_err());
    assert!(validate_offline_username("waytoolongusername17").is_err());
    assert!(validate_offline_username("bad name").is_err());
    assert!(validate_offline_username("bad-name!").is_err());
}

#[tokio::test]
async fn offline_account_stores_and_skips_token_refresh() {
    let temp = tempfile::tempdir().unwrap();
    let store_path = temp.path().join("accounts.json");
    let store = MinecraftAuthStore::new_with_store_path(store_path.clone())
        .await
        .unwrap();

    let creds = store.add_offline_account("VapourPlayer").await.unwrap();
    assert!(creds.is_offline());
    assert_eq!(creds.username, "VapourPlayer");
    assert_eq!(creds.id, offline_player_uuid("VapourPlayer"));
    assert_eq!(creds.access_token, "0");
    assert!(creds.active);

    // Offline accounts never hit Microsoft or NoRisk token refresh endpoints.
    let refresh_update = store
        .update_norisk_and_microsoft_token(&creds, false)
        .await
        .unwrap();
    assert!(refresh_update.is_none());

    let refreshed = store
        .get_account_by_id_with_refresh(creds.id, false)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(refreshed.id, creds.id);
    assert!(refreshed.is_offline());

    let reloaded = MinecraftAuthStore::new_with_store_path(store_path)
        .await
        .unwrap();
    let all = reloaded.get_all_accounts().await.unwrap();
    assert_eq!(all.len(), 1);
    assert_eq!(all[0].username, "VapourPlayer");
    assert!(all[0].is_offline());
}
