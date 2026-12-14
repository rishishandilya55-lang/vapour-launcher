use noriskclient_launcher_v3_lib::minecraft::launch::cleanup_stale_fabric_remap_temps;
use std::fs;
use tempfile::tempdir;

#[test]
fn cleanup_removes_only_tmp_files_under_fabric_remapped_jars() {
    let temp = tempdir().unwrap();
    let root = temp.path();

    let remap_dir = root.join(".fabric/remappedJars/minecraft-1.21.4-0.20.1");
    fs::create_dir_all(&remap_dir).unwrap();

    let stale_tmp = remap_dir.join("client-intermediary.jar.tmp");
    let nested_dir = remap_dir.join("nested");
    fs::create_dir_all(&nested_dir).unwrap();
    let nested_tmp = nested_dir.join("mod.jar.tmp");
    let valid_jar = remap_dir.join("client-intermediary.jar");
    let outside_tmp = root.join("logs/other.tmp");
    fs::create_dir_all(outside_tmp.parent().unwrap()).unwrap();

    fs::write(&stale_tmp, b"partial").unwrap();
    fs::write(&nested_tmp, b"partial").unwrap();
    fs::write(&valid_jar, b"valid").unwrap();
    fs::write(&outside_tmp, b"keep").unwrap();

    let removed = cleanup_stale_fabric_remap_temps(root);

    assert_eq!(removed, 2);
    assert!(!stale_tmp.exists());
    assert!(!nested_tmp.exists());
    assert!(valid_jar.exists());
    assert!(outside_tmp.exists());
}

#[test]
fn cleanup_is_noop_when_remapped_jars_missing() {
    let temp = tempdir().unwrap();
    assert_eq!(cleanup_stale_fabric_remap_temps(temp.path()), 0);
}
