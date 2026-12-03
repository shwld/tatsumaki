//! `User-Agent` sent to the Programmatic API. Detection follows GitHub CLI:
//! <https://github.com/cli/cli/blob/trunk/internal/agents/detect.go>

use std::sync::OnceLock;

const MAX_AGENT_NAME_LENGTH: usize = 64;
const KNOWN_AGENTS: [&str; 4] = ["codex", "claude-code", "cursor", "copilot-cli"];

/// A `reqwest` builder that identifies this CLI and the agent driving it.
pub fn client_builder() -> reqwest::ClientBuilder {
    builder_with(current())
}

fn builder_with(user_agent: &str) -> reqwest::ClientBuilder {
    reqwest::Client::builder().user_agent(user_agent)
}

pub fn client() -> reqwest::Client {
    client_builder()
        .build()
        .expect("static User-Agent and TLS configuration are valid")
}

fn current() -> &'static str {
    static USER_AGENT: OnceLock<String> = OnceLock::new();
    USER_AGENT.get_or_init(|| user_agent(|key| std::env::var(key).ok()))
}

fn user_agent(lookup: impl Fn(&str) -> Option<String>) -> String {
    let base = concat!("tm/", env!("CARGO_PKG_VERSION"));
    match detect_agent(lookup) {
        Some(agent) => format!("{base} Agent/{agent}"),
        None => base.to_string(),
    }
}

fn detect_agent(lookup: impl Fn(&str) -> Option<String>) -> Option<String> {
    let value = |key: &str| lookup(key).filter(|value| !value.is_empty());
    let is_set = |key: &str| value(key).is_some();

    if let Some(name) = value("AI_AGENT").and_then(|raw| parse_agent_name(&raw)) {
        return Some(name);
    }
    // Amp also sets CLAUDECODE, so it has to win over the Claude Code signal.
    let name = if value("AGENT").as_deref() == Some("amp") {
        "amp"
    } else if ["CODEX_SANDBOX", "CODEX_CI", "CODEX_THREAD_ID"]
        .into_iter()
        .any(is_set)
    {
        "codex"
    } else if is_set("COPILOT_CLI") {
        "copilot-cli"
    } else if is_set("CLAUDECODE") || is_set("CLAUDE_CODE") {
        "claude-code"
    // CURSOR_TRACE_ID is left out on purpose: Cursor also sets it in terminals
    // a person types into.
    } else if is_set("CURSOR_AGENT")
        || value("CURSOR_EXTENSION_HOST_ROLE").as_deref() == Some("agent-exec")
    {
        "cursor"
    } else {
        return None;
    };
    Some(name.to_string())
}

/// `AI_AGENT` may carry a version, as in `claude-code_2-1-0_agent`; only the
/// agent name of a known agent is sent.
fn parse_agent_name(raw: &str) -> Option<String> {
    let valid = raw.len() <= MAX_AGENT_NAME_LENGTH
        && raw
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_');
    if !valid || raw.is_empty() {
        return None;
    }
    let known = KNOWN_AGENTS.into_iter().find(|known| {
        raw.strip_prefix(known)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('_'))
    });
    Some(known.unwrap_or(raw).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn detect(env: &[(&str, &str)]) -> Option<String> {
        detect_agent(|key| {
            env.iter()
                .find(|(name, _)| *name == key)
                .map(|(_, value)| value.to_string())
        })
    }

    #[test]
    fn detects_each_agent_from_its_own_signal() {
        for (key, value, expected) in [
            ("CODEX_SANDBOX", "seatbelt", "codex"),
            ("CODEX_CI", "1", "codex"),
            ("CODEX_THREAD_ID", "thread", "codex"),
            ("COPILOT_CLI", "1", "copilot-cli"),
            ("CLAUDECODE", "1", "claude-code"),
            ("CLAUDE_CODE", "1", "claude-code"),
            ("CURSOR_AGENT", "1", "cursor"),
            ("CURSOR_EXTENSION_HOST_ROLE", "agent-exec", "cursor"),
        ] {
            assert_eq!(detect(&[(key, value)]).as_deref(), Some(expected), "{key}");
        }
    }

    #[test]
    fn valid_explicit_name_wins_over_tool_signals() {
        let env = [("AI_AGENT", "my-agent_1"), ("CLAUDECODE", "1")];
        assert_eq!(detect(&env).as_deref(), Some("my-agent_1"));
    }

    #[test]
    fn versioned_explicit_name_of_a_known_agent_is_reduced_to_the_name() {
        let env = [("AI_AGENT", "claude-code_2-1-334_agent")];
        assert_eq!(detect(&env).as_deref(), Some("claude-code"));
        assert_eq!(
            detect(&[("AI_AGENT", "codexish")]).as_deref(),
            Some("codexish")
        );
    }

    #[test]
    fn empty_or_invalid_explicit_name_falls_back_to_tool_signals() {
        let too_long = "a".repeat(65);
        for invalid in ["", "bad name", "bad/name", "日本語", too_long.as_str()] {
            let env = [("AI_AGENT", invalid), ("CODEX_CI", "1")];
            assert_eq!(detect(&env).as_deref(), Some("codex"), "{invalid}");
            assert_eq!(detect(&[("AI_AGENT", invalid)]), None, "{invalid}");
        }
    }

    #[test]
    fn amp_is_not_reported_as_claude_code() {
        let env = [("AGENT", "amp"), ("CLAUDECODE", "1")];
        assert_eq!(detect(&env).as_deref(), Some("amp"));
    }

    #[test]
    fn plain_terminals_and_ci_are_not_agents() {
        let env = [
            ("CI", "true"),
            ("GITHUB_ACTIONS", "true"),
            ("CURSOR_TRACE_ID", "trace"),
            ("CLAUDECODE", ""),
        ];
        assert_eq!(detect(&env), None);
    }

    #[test]
    fn user_agent_names_the_agent_only_when_detected() {
        let version = env!("CARGO_PKG_VERSION");
        assert_eq!(user_agent(|_| None), format!("tm/{version}"));
        assert_eq!(
            user_agent(|key| (key == "CODEX_CI").then(|| "1".to_string())),
            format!("tm/{version} Agent/codex")
        );
    }

    #[tokio::test]
    async fn requests_carry_the_detected_agent() {
        use std::io::{Read, Write};

        let _ = rustls::crypto::ring::default_provider().install_default();
        let version = env!("CARGO_PKG_VERSION");
        for (agent_env, expected) in [
            (None, format!("user-agent: tm/{version}\r\n")),
            (
                Some("CLAUDECODE"),
                format!("user-agent: tm/{version} agent/claude-code\r\n"),
            ),
        ] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}", listener.local_addr().unwrap());
            let server = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request = Vec::new();
                let mut buffer = [0u8; 1024];
                while !request.windows(4).any(|window| window == b"\r\n\r\n") {
                    let length = stream.read(&mut buffer).unwrap();
                    assert!(length > 0, "request ended before its headers");
                    request.extend_from_slice(&buffer[..length]);
                }
                stream
                    .write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
                    .unwrap();
                String::from_utf8_lossy(&request).to_lowercase()
            });
            let sent = user_agent(|key| (Some(key) == agent_env).then(|| "1".to_string()));
            builder_with(&sent)
                .no_proxy()
                .build()
                .unwrap()
                .get(url)
                .send()
                .await
                .unwrap();
            let request = server.join().unwrap();
            assert!(request.contains(&expected), "{request}");
        }
    }
}
