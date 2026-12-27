//! A rejected `TATSUMAKI_TOKEN` is reported as such: no saved login is
//! consulted and the server's answer reaches the user.

use std::{
    io::{Read, Write},
    net::TcpListener,
    process::{Command, Output},
};

/// Answers every request with `status` and `body`.
fn serve(status: &'static str, body: &'static str) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut request = [0_u8; 8192];
            let _ = stream.read(&mut request);
            let response = format!(
                "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = stream.write_all(response.as_bytes());
        }
    });
    format!("http://{address}")
}

fn tm(base_url: &str, args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_tm"))
        .args(["--base-url", base_url])
        .args(args)
        .env("TATSUMAKI_TOKEN", "sk_rejected")
        .env_remove("TATSUMAKI_PROJECT_ID")
        .env("NO_PROXY", "127.0.0.1")
        .output()
        .unwrap()
}

/// One command per request path: generated client, hand-written client,
/// user API, and the clients that refresh through `TokenProvider`.
const COMMANDS: [&[&str]; 6] = [
    &["story", "get", "--project", "p1", "1"],
    &["story", "list", "--project", "p1"],
    &["project", "get", "p1"],
    &["whoami"],
    &["label", "list", "--project", "p1"],
    &["artifact", "list", "--project", "p1"],
];

#[test]
fn an_expired_key_is_reported_as_a_rejected_token() {
    let base_url = serve("401 Unauthorized", r#"{"error":"invalid_token"}"#);
    for args in COMMANDS {
        let output = tm(&base_url, args);
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert_eq!(output.status.code(), Some(3), "{args:?}: {stderr}");
        assert!(
            stderr.contains("TATSUMAKI_TOKEN was rejected by the server (401)"),
            "{args:?}: {stderr}"
        );
        assert!(!stderr.contains("tm login"), "{args:?}: {stderr}");
    }
}

#[test]
fn a_refused_request_shows_the_server_message() {
    let base_url = serve(
        "403 Forbidden",
        r#"{"error":"Forbidden: insufficient scope"}"#,
    );
    for args in COMMANDS {
        let output = tm(&base_url, args);
        let stderr = String::from_utf8_lossy(&output.stderr);
        assert_eq!(output.status.code(), Some(3), "{args:?}: {stderr}");
        assert!(
            stderr.contains("(403): Forbidden: insufficient scope"),
            "{args:?}: {stderr}"
        );
        assert!(!stderr.contains("tm login"), "{args:?}: {stderr}");
    }
}
