use noriskclient_launcher_v3_lib::state::process_state::open_detached_log_stdio;
use std::fs;
use std::process::{Command, Stdio};
use tempfile::tempdir;

#[test]
fn detached_log_stdio_captures_both_stdout_and_stderr_to_file() {
    let temp = tempdir().unwrap();
    let log_path = temp.path().join("nrc-process.log");
    let (stdout_stdio, stderr_stdio) = open_detached_log_stdio(&log_path).unwrap();

    #[cfg(unix)]
    let status = Command::new("sh")
        .arg("-c")
        .arg("echo out_line; echo err_line >&2")
        .stdin(Stdio::null())
        .stdout(stdout_stdio)
        .stderr(stderr_stdio)
        .status()
        .unwrap();

    #[cfg(windows)]
    let status = Command::new("cmd")
        .args(["/C", "echo out_line & echo err_line 1>&2"])
        .stdin(Stdio::null())
        .stdout(stdout_stdio)
        .stderr(stderr_stdio)
        .status()
        .unwrap();

    assert!(status.success());
    let content = fs::read_to_string(&log_path).unwrap();
    assert!(content.contains("out_line"));
    assert!(content.contains("err_line"));
}
