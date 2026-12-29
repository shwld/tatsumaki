use std::{
    io::Read,
    time::{Duration, Instant},
};

use clap::{Args, Subcommand, ValueEnum};
use serde_json::{Value, json};

use crate::{
    CliError, EXIT_CONFLICT, EXIT_GENERAL, EXIT_INVALID_ARGUMENT,
    application::artifact_flow::{FlowError, TokenProvider},
    epic_cli::{EpicClient, print_json},
    infrastructure::project_file::require_project,
};

const POLL_INTERVAL: Duration = Duration::from_secs(15);

#[derive(Args, Debug)]
pub struct DecisionCommand {
    #[command(subcommand)]
    pub command: DecisionSubcommand,
}

#[derive(Debug, Clone, Copy, ValueEnum)]
pub enum StatusArg {
    Open,
    Answered,
    Acknowledged,
    Cancelled,
}

impl StatusArg {
    fn as_str(self) -> &'static str {
        match self {
            Self::Open => "open",
            Self::Answered => "answered",
            Self::Acknowledged => "acknowledged",
            Self::Cancelled => "cancelled",
        }
    }
}

/// Decisions an agent asks a person to make. Every command prints JSON.
#[derive(Subcommand, Debug)]
pub enum DecisionSubcommand {
    /// Ask a person to decide something about a story
    Request {
        #[arg(long)]
        project: Option<String>,
        story_number: u64,
        #[arg(long)]
        question: String,
        /// Markdown the person needs to answer
        #[arg(long)]
        context: Option<String>,
        /// The form, as a JSON array of choice and text components
        #[arg(
            long,
            required_unless_present = "components_file",
            conflicts_with = "components_file"
        )]
        components: Option<String>,
        /// A file holding the form ("-" reads stdin)
        #[arg(long)]
        components_file: Option<String>,
    },
    /// List the decisions of a project, oldest first
    List {
        #[arg(long)]
        project: Option<String>,
        #[arg(long)]
        status: Option<StatusArg>,
        /// Show the decisions after this number
        #[arg(long)]
        after: Option<u64>,
        #[arg(long)]
        limit: Option<u64>,
    },
    /// Show one decision with its form and answer
    Get {
        #[arg(long)]
        project: Option<String>,
        number: u64,
    },
    /// Mark an answered decision as received
    Ack {
        #[arg(long)]
        project: Option<String>,
        number: u64,
        /// answer.revision of the answer you read; needed once it was replaced
        #[arg(long)]
        revision: Option<u64>,
    },
    /// Withdraw a decision that no longer needs an answer
    Cancel {
        #[arg(long)]
        project: Option<String>,
        number: u64,
    },
    /// Wait until a decision (or, without a number, any decision) is answered
    Wait {
        #[arg(long)]
        project: Option<String>,
        number: Option<u64>,
        /// How long to wait, such as 90s, 10m or 1h
        #[arg(long, default_value = "10m", value_parser = parse_duration)]
        timeout: Duration,
    },
}

impl DecisionSubcommand {
    pub fn project_slot(&mut self) -> &mut Option<String> {
        match self {
            Self::Request { project, .. }
            | Self::List { project, .. }
            | Self::Get { project, .. }
            | Self::Ack { project, .. }
            | Self::Cancel { project, .. }
            | Self::Wait { project, .. } => project,
        }
    }
}

fn parse_duration(value: &str) -> Result<Duration, String> {
    let invalid = || format!("\"{value}\" is not a duration such as 90s, 10m or 1h");
    let unit = match value.chars().last() {
        Some('s') => 1,
        Some('m') => 60,
        Some('h') => 3600,
        _ => return Err(invalid()),
    };
    value[..value.len() - 1]
        .parse::<u64>()
        .ok()
        .and_then(|amount| amount.checked_mul(unit))
        .filter(|seconds| *seconds <= 7 * 24 * 3600)
        .map(Duration::from_secs)
        .ok_or_else(invalid)
}

fn read_components(inline: Option<String>, file: Option<String>) -> Result<Value, FlowError> {
    let invalid = |message: String| (CliError::Message(message), EXIT_INVALID_ARGUMENT);
    let text = match (inline, file.as_deref()) {
        (Some(text), _) => text,
        (None, Some("-")) => {
            let mut text = String::new();
            std::io::stdin()
                .read_to_string(&mut text)
                .map_err(|e| invalid(format!("cannot read stdin: {e}")))?;
            text
        }
        (None, Some(path)) => std::fs::read_to_string(path)
            .map_err(|e| invalid(format!("cannot read {path}: {e}")))?,
        (None, None) => {
            return Err(invalid(
                "pass --components or --components-file".to_string(),
            ));
        }
    };
    serde_json::from_str(&text).map_err(|e| invalid(format!("components is not valid JSON: {e}")))
}

/// What `wait` returns for a single decision, or `None` while it is still open.
fn settled(body: Value) -> Option<Result<Value, String>> {
    match body["decision"]["status"].as_str() {
        Some("open") => None,
        Some("cancelled") => Some(Err("the decision was cancelled".to_string())),
        _ => Some(Ok(body)),
    }
}

async fn wait<T: TokenProvider + Sync>(
    client: &EpicClient<'_, T>,
    number: Option<u64>,
    timeout: Duration,
) -> Result<(), FlowError> {
    let url = match number {
        Some(number) => client.url(&format!("/decisions/{number}")),
        None => client.url("/decisions?status=answered"),
    };
    let deadline = Instant::now() + timeout;
    let timed_out = || {
        (
            CliError::Message("timed out waiting for an answer".to_string()),
            EXIT_GENERAL,
        )
    };
    loop {
        if Instant::now() >= deadline {
            return Err(timed_out());
        }
        let response = client
            .send_within::<Value>(reqwest::Method::GET, url.clone(), None, Some(deadline))
            .await;
        // An answer that arrives late, or not at all, is a timeout.
        if Instant::now() >= deadline {
            return Err(timed_out());
        }
        let body = response?;
        if number.is_some() {
            match settled(body) {
                Some(Ok(body)) => return print_json(&body),
                Some(Err(message)) => {
                    return Err((CliError::Message(message), EXIT_CONFLICT));
                }
                None => {}
            }
        } else if body["decisions"]
            .as_array()
            .is_some_and(|decisions| !decisions.is_empty())
        {
            return print_json(&body);
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        tokio::time::sleep(remaining.min(POLL_INTERVAL)).await;
    }
}

pub async fn run_decision<T: TokenProvider + Sync>(
    command: DecisionCommand,
    base_url: &str,
    tokens: &T,
) -> Result<(), FlowError> {
    let mut command = command.command;
    let client = EpicClient {
        base_url,
        project: require_project(command.project_slot().take())?,
        tokens,
        client: crate::infrastructure::user_agent::client(),
    };
    let (method, url, body) = match command {
        DecisionSubcommand::Request {
            story_number,
            question,
            context,
            components,
            components_file,
            ..
        } => (
            reqwest::Method::POST,
            client.url(&format!("/stories/{story_number}/decisions")),
            Some(json!({
                "question": question,
                "context": context.unwrap_or_default(),
                "components": read_components(components, components_file)?,
            })),
        ),
        DecisionSubcommand::List {
            status,
            after,
            limit,
            ..
        } => {
            let query: Vec<String> = [
                status.map(|s| format!("status={}", s.as_str())),
                after.map(|n| format!("after={n}")),
                limit.map(|n| format!("limit={n}")),
            ]
            .into_iter()
            .flatten()
            .collect();
            let query = if query.is_empty() {
                String::new()
            } else {
                format!("?{}", query.join("&"))
            };
            (
                reqwest::Method::GET,
                client.url(&format!("/decisions{query}")),
                None,
            )
        }
        DecisionSubcommand::Get { number, .. } => (
            reqwest::Method::GET,
            client.url(&format!("/decisions/{number}")),
            None,
        ),
        DecisionSubcommand::Ack {
            number, revision, ..
        } => (
            reqwest::Method::POST,
            client.url(&format!("/decisions/{number}/ack")),
            revision.map(|revision| json!({ "revision": revision })),
        ),
        DecisionSubcommand::Cancel { number, .. } => (
            reqwest::Method::POST,
            client.url(&format!("/decisions/{number}/cancel")),
            None,
        ),
        DecisionSubcommand::Wait {
            number, timeout, ..
        } => return wait(&client, number, timeout).await,
    };
    let response: Value = client.send(method, url, body.as_ref()).await?;
    print_json(&response)
}

#[cfg(test)]
mod tests {
    use std::{
        io::Write,
        net::TcpListener,
        sync::{
            Arc,
            atomic::{AtomicUsize, Ordering},
        },
    };

    use super::*;

    #[test]
    fn durations_take_seconds_minutes_and_hours() {
        assert_eq!(parse_duration("90s"), Ok(Duration::from_secs(90)));
        assert_eq!(parse_duration("10m"), Ok(Duration::from_secs(600)));
        assert_eq!(parse_duration("1h"), Ok(Duration::from_secs(3600)));
        for invalid in ["", "10", "m", "-1m", "1d", "10分", "999999999999999999h"] {
            assert!(parse_duration(invalid).is_err(), "{invalid}");
        }
    }

    #[test]
    fn wait_settles_on_an_answer_and_fails_on_a_cancel() {
        let body = |status: &str| json!({ "decision": { "status": status } });
        assert!(settled(body("open")).is_none());
        assert!(matches!(settled(body("answered")), Some(Ok(_))));
        assert!(matches!(settled(body("acknowledged")), Some(Ok(_))));
        assert!(matches!(settled(body("cancelled")), Some(Err(_))));
    }

    /// A token whose refresh takes `refresh`.
    struct SlowRefresh {
        refresh: Duration,
    }

    #[async_trait::async_trait]
    impl TokenProvider for SlowRefresh {
        async fn access_token(&self, _: &str) -> Result<String, FlowError> {
            Ok("token".to_string())
        }
        async fn refresh_access_token(&self, _: &str) -> Result<String, FlowError> {
            tokio::time::sleep(self.refresh).await;
            Ok("token".to_string())
        }
    }

    /// Waits on a server that gives the listed answers, each after its delay.
    /// Returns the result and how many requests arrived.
    async fn wait_for_server(
        answers: &[(u16, Duration)],
        refresh: Duration,
        timeout: Duration,
    ) -> (Result<(), FlowError>, usize) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let base_url = format!("http://{}", listener.local_addr().expect("address"));
        let requests = Arc::new(AtomicUsize::new(0));
        let (answers, count) = (answers.to_vec(), Arc::clone(&requests));
        std::thread::spawn(move || {
            for (status, delay) in answers {
                let (mut stream, _) = listener.accept().expect("accept");
                count.fetch_add(1, Ordering::SeqCst);
                let mut buffer = [0; 4096];
                let _ = stream.read(&mut buffer);
                std::thread::sleep(delay);
                let body = r#"{"decision":{"status":"answered"}}"#;
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status} Status\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        let client = EpicClient {
            base_url: &base_url,
            project: "p".to_string(),
            tokens: &SlowRefresh { refresh },
            client: crate::infrastructure::user_agent::client(),
        };
        let result = wait(&client, Some(1), timeout).await;
        (result, requests.load(Ordering::SeqCst))
    }

    fn assert_timed_out(result: Result<(), FlowError>) {
        let (error, code) = result.expect_err("the deadline passed");
        assert_eq!(code, EXIT_GENERAL);
        assert!(error.to_string().contains("timed out"), "{error}");
    }

    const NOW: Duration = Duration::ZERO;

    #[tokio::test]
    async fn wait_succeeds_when_the_answer_arrives_in_time() {
        let (result, _) = wait_for_server(&[(200, NOW)], NOW, Duration::from_secs(10)).await;
        assert!(result.is_ok());
    }

    #[tokio::test]
    async fn wait_gives_up_while_the_server_is_still_answering() {
        let started = Instant::now();
        let answers = [(200, Duration::from_secs(3))];
        let (result, _) = wait_for_server(&answers, NOW, Duration::from_millis(200)).await;
        assert_timed_out(result);
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[tokio::test]
    async fn wait_retries_after_a_refresh_only_until_the_same_deadline() {
        let started = Instant::now();
        let answers = [(401, NOW), (200, Duration::from_secs(10))];
        let (result, requests) = wait_for_server(
            &answers,
            Duration::from_millis(1500),
            Duration::from_secs(2),
        )
        .await;
        assert_timed_out(result);
        assert_eq!(requests, 2);
        assert!(started.elapsed() < Duration::from_secs(3));
    }

    #[tokio::test]
    async fn wait_does_not_retry_when_the_refresh_used_up_the_time() {
        let answers = [(401, NOW), (200, NOW)];
        let (result, requests) = wait_for_server(
            &answers,
            Duration::from_millis(600),
            Duration::from_millis(300),
        )
        .await;
        assert_timed_out(result);
        assert_eq!(requests, 1);
    }

    #[test]
    fn components_must_be_json() {
        let parsed = read_components(Some(r#"[{"type":"text"}]"#.to_string()), None);
        assert!(parsed.is_ok_and(|value| value.is_array()));
        assert!(read_components(Some("nope".to_string()), None).is_err());
    }
}
