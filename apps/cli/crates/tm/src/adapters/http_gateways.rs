use progenitor::generate_api;
use reqwest::StatusCode;

use crate::{application::ports::{AuthGateway, CliVersionResponse, OAuthTokenResponse, ProjectGateway, ProjectGetBody, StoryBlockerAction, StoryBlockerInput, StoryCommentInput, StoryCommentListInput, StoryCreateInput, StoryGateway, StoryGetBody, StoryListBody, StoryListFilter, ReleaseDateUpdate, StoryPointUpdate, StoryReorderInput, StoryUpdateInput, UserGateway, VersionGateway, WhoamiResponse}, CliError};
use crate::infrastructure::http_client;
use self::types::{CliVersionCompatibilityResponse, GetProjectProjectId, GetStoryByNumberProjectId, GetStoryByNumberStoryNumber, ListStoriesIterationDateScope, StoryStatus};

generate_api!("../../../../packages/contracts/cli-openapi.json");

pub struct HttpAuthGateway {
  pub base_url: String,
  pub client: reqwest::Client,
}

#[derive(serde::Deserialize)]
struct RegisterClientResponse { client_id: String }

#[async_trait::async_trait]
impl AuthGateway for HttpAuthGateway {
  async fn register_client(&self, redirect_uri: &str) -> Result<String, CliError> {
    let payload = serde_json::json!({
      "client_name": "tatsumaki-cli",
      "redirect_uris": [redirect_uri],
      "grant_types": ["authorization_code", "refresh_token"],
      "response_types": ["code"],
      "token_endpoint_auth_method": "none",
      "scope": "mcp"
    });
    let response = http_client::post_json(&self.client, format!("{}/oauth/register", self.base_url), payload).await?;
    if !response.status().is_success() {
      return Err(CliError::Message(format!("OAuth client registration failed: {}", response.status())));
    }
    Ok(response.json::<RegisterClientResponse>().await?.client_id)
  }

  async fn exchange_code(&self, client_id: &str, code: &str, redirect_uri: &str, verifier: &str) -> Result<OAuthTokenResponse, CliError> {
    let params = [
      ("grant_type", "authorization_code"),
      ("client_id", client_id),
      ("code", code),
      ("redirect_uri", redirect_uri),
      ("code_verifier", verifier),
    ];
    let response = http_client::post_form(&self.client, format!("{}/oauth/token", self.base_url), &params).await?;
    if !response.status().is_success() {
      return Err(CliError::Message(format!("Token exchange failed: {}", response.status())));
    }
    response.json().await.map_err(CliError::Request)
  }

  async fn refresh_token(&self, client_id: &str, refresh_token: &str) -> Result<OAuthTokenResponse, CliError> {
    let params = [
      ("grant_type", "refresh_token"),
      ("client_id", client_id),
      ("refresh_token", refresh_token),
    ];
    let response = http_client::post_form(&self.client, format!("{}/oauth/token", self.base_url), &params).await?;
    if !response.status().is_success() {
      return Err(CliError::Message(format!("Token refresh failed: {}", response.status())));
    }
    response.json().await.map_err(CliError::Request)
  }
}

pub struct HttpStoryGateway {
  pub base_url: String,
  pub client: reqwest::Client,
}

fn build_authed_client(base_url: &str, bearer_token: &str) -> Result<Client, CliError> {
  let mut headers = reqwest::header::HeaderMap::new();
  let auth = format!("Bearer {bearer_token}");
  headers.insert(
    reqwest::header::AUTHORIZATION,
    reqwest::header::HeaderValue::from_str(&auth).map_err(|e| CliError::Message(e.to_string()))?,
  );
  Ok(Client::new_with_client(
    base_url,
    crate::infrastructure::user_agent::client_builder().default_headers(headers).build()?,
  ))
}

#[async_trait::async_trait]
impl StoryGateway for HttpStoryGateway {
  async fn get_story(&self, project: &str, story_number: i64, bearer_token: &str) -> Result<StoryGetBody, CliError> {
    let client = build_authed_client(&self.base_url, bearer_token)?;
    let p = project.parse::<GetStoryByNumberProjectId>().map_err(|e| CliError::Message(e.to_string()))?;
    let s = story_number
      .to_string()
      .parse::<GetStoryByNumberStoryNumber>()
      .map_err(|e| CliError::Message(e.to_string()))?;
    match client.get_story_by_number(&p, &s).await {
      Ok(v) => Ok(StoryGetBody {
        story: serde_json::to_value(v.into_inner().story).map_err(CliError::Json)?,
      }),
      Err(e) => {
        if let Some(status) = e.status() {
          if status == StatusCode::NOT_FOUND { return Err(CliError::Message("Story not found".to_string())); }
          if http_client::is_unauthorized(status) {
            return Err(rejected(status, generated_error_message(e).await));
          }
          return Err(CliError::Message(format!("Request failed with status {status}")));
        }
        Err(CliError::Message(e.to_string()))
      }
    }
  }

  async fn list_stories(
    &self,
    project: &str,
    filter: &StoryListFilter,
    bearer_token: &str,
  ) -> Result<StoryListBody, CliError> {
    let mut query: Vec<(&str, String)> = Vec::new();
    if let Some(status_raw) = filter.status.as_deref() {
      let status: StoryStatus = serde_json::from_value(serde_json::Value::String(status_raw.to_string()))
        .map_err(|e| CliError::Message(format!("Invalid status: {e}")))?;
      query.push(("status", status.to_string()));
    }
    if let Some(scope_raw) = filter.iteration_date_scope.as_deref() {
      let scope: ListStoriesIterationDateScope = serde_json::from_value(serde_json::Value::String(scope_raw.to_string()))
        .map_err(|e| CliError::Message(format!("Invalid iterationDateScope: {e}")))?;
      query.push(("iterationDateScope", scope.to_string()));
    }
    if filter.icebox {
      query.push(("icebox", "true".to_string()));
    }
    if filter.archived {
      query.push(("archived", "only".to_string()));
    }
    if !filter.label_ids.is_empty() {
      query.push(("labelIds", filter.label_ids.join(",")));
    }
    if let Some(limit) = filter.limit {
      query.push(("limit", limit.to_string()));
    }

    let url = format!("{}/programmatic-api/v1/projects/{project}/stories", self.base_url);
    let response = self
      .client
      .get(url)
      .bearer_auth(bearer_token)
      .query(&query)
      .send()
      .await?;
    if response.status().is_success() {
      let body: serde_json::Value = response.json().await?;
      return Ok(StoryListBody {
        stories: body.get("stories").and_then(|v| v.as_array()).cloned().unwrap_or_default(),
      });
    }
    if response.status() == StatusCode::NOT_FOUND {
      return Err(CliError::Message("Project not found".to_string()));
    }
    Err(Self::error_from_response(response).await)
  }

  async fn create_story(&self, project: &str, input: &StoryCreateInput, bearer_token: &str) -> Result<StoryGetBody, CliError> {
    let url = format!("{}/programmatic-api/v1/projects/{project}/stories", self.base_url);
    let response = self
      .client
      .post(url)
      .bearer_auth(bearer_token)
      .json(&story_create_payload(input))
      .send()
      .await?;
    self.parse_story_response(response).await
  }

  async fn update_story(&self, project: &str, story_number: i64, input: &StoryUpdateInput, bearer_token: &str) -> Result<StoryGetBody, CliError> {
    let url = format!("{}/programmatic-api/v1/projects/{project}/stories/{story_number}", self.base_url);
    let response = self
      .client
      .patch(url)
      .bearer_auth(bearer_token)
      .json(&story_update_payload(input))
      .send()
      .await?;
    self.parse_story_response(response).await
  }

  async fn set_story_archived(&self, project: &str, story_number: i64, archived: bool, bearer_token: &str) -> Result<StoryGetBody, CliError> {
    let action = if archived { "archive" } else { "unarchive" };
    let url = format!("{}/programmatic-api/v1/projects/{project}/stories/{story_number}/{action}", self.base_url);
    let response = self.client.post(url).bearer_auth(bearer_token).send().await?;
    self.parse_story_response(response).await
  }

  async fn reorder_stories(&self, project: &str, input: &StoryReorderInput, bearer_token: &str) -> Result<StoryListBody, CliError> {
    let url = format!("{}/programmatic-api/v1/projects/{project}/stories/reorder", self.base_url);
    let response = self
      .client
      .post(url)
      .bearer_auth(bearer_token)
      .json(&story_reorder_payload(input))
      .send()
      .await?;
    if response.status().is_success() {
      let body: serde_json::Value = response.json().await?;
      return Ok(StoryListBody {
        stories: body.get("stories").and_then(|v| v.as_array()).cloned().unwrap_or_default(),
      });
    }
    Err(Self::error_from_response(response).await)
  }

  async fn list_story_comments(&self, project: &str, story_number: i64, input: &StoryCommentListInput, bearer_token: &str) -> Result<serde_json::Value, CliError> {
    let url = format!("{}/programmatic-api/v1/projects/{project}/stories/{story_number}/comments", self.base_url);
    let response = self
      .client
      .get(url)
      .bearer_auth(bearer_token)
      .query(&story_comment_list_query(input))
      .send()
      .await?;
    if response.status().is_success() {
      return Ok(response.json().await?);
    }
    Err(Self::error_from_response(response).await)
  }

  async fn create_story_comment(&self, project: &str, story_number: i64, input: &StoryCommentInput, bearer_token: &str) -> Result<serde_json::Value, CliError> {
    let url = format!("{}/programmatic-api/v1/projects/{project}/stories/{story_number}/comments", self.base_url);
    let response = self
      .client
      .post(url)
      .bearer_auth(bearer_token)
      .json(&serde_json::json!({ "body": input.body }))
      .send()
      .await?;
    if response.status().is_success() {
      let body: serde_json::Value = response.json().await?;
      return Ok(body.get("comment").cloned().unwrap_or(body));
    }
    Err(Self::error_from_response(response).await)
  }

  async fn change_story_blocker(&self, project: &str, story_number: i64, input: &StoryBlockerInput, bearer_token: &str) -> Result<serde_json::Value, CliError> {
    let url = format!("{}/programmatic-api/v1/projects/{project}/stories/{story_number}/blockers", self.base_url);
    let request = match input.action {
      StoryBlockerAction::Add => self.client.post(url),
      StoryBlockerAction::Remove => self.client.delete(url),
    };
    let response = request
      .bearer_auth(bearer_token)
      .json(&serde_json::json!({
        "relation": input.relation.as_api_str(),
        "targetStoryId": input.target_story_number.to_string(),
      }))
      .send()
      .await?;
    if response.status().is_success() {
      return Ok(response.json().await?);
    }
    Err(Self::error_from_response(response).await)
  }

  async fn unassign_story_iteration(&self, project: &str, story_number: i64, bearer_token: &str) -> Result<serde_json::Value, CliError> {
    let url = format!("{}/programmatic-api/v1/projects/{project}/stories/{story_number}/iteration", self.base_url);
    let response = self.client.delete(url).bearer_auth(bearer_token).send().await?;
    if response.status().is_success() {
      return Ok(response.json().await?);
    }
    Err(Self::error_from_response(response).await)
  }
}

fn rejected(status: StatusCode, server_message: Option<String>) -> CliError {
  CliError::Rejected { status: status.as_u16(), server_message }
}

/// The `error` of a non-success `{ error }` body, when there is one.
async fn server_error_message(response: reqwest::Response) -> Option<String> {
  let body = response.json::<serde_json::Value>().await.ok()?;
  body.get("error")?.as_str().map(str::to_string)
}

/// Same as `server_error_message`, for an error of the generated client, which
/// has already read the body of a response the contract declares.
async fn generated_error_message<E: serde::Serialize>(error: progenitor::progenitor_client::Error<E>) -> Option<String> {
  use progenitor::progenitor_client::Error;
  match error {
    Error::ErrorResponse(response) => {
      let body = serde_json::to_value(response.into_inner()).ok()?;
      body.get("error")?.as_str().map(str::to_string)
    }
    Error::UnexpectedResponse(response) => server_error_message(response).await,
    _ => None,
  }
}

fn story_create_payload(input: &StoryCreateInput) -> serde_json::Value {
  let mut payload = serde_json::json!({
    "title": input.title,
    "type": input.r#type,
    "description": input.description,
    "isIcebox": input.is_icebox,
    "labelIds": input.label_ids
  });
  if !input.review_urls.is_empty() {
    payload["reviewUrls"] = serde_json::json!(input.review_urls);
  }
  if let Some(story_point) = input.story_point {
    payload["storyPoint"] = story_point.into();
  }
  if let Some(placement) = input.placement {
    payload["placement"] = placement.to_json();
  }
  if let Some(release_date) = &input.release_date {
    payload["releaseDate"] = release_date.clone().into();
  }
  payload
}

fn story_comment_list_query(input: &StoryCommentListInput) -> Vec<(&'static str, String)> {
  [
    ("order", input.order.clone()),
    ("limit", input.limit.map(|limit| limit.to_string())),
    ("cursor", input.cursor.clone()),
  ]
  .into_iter()
  .filter_map(|(key, value)| value.map(|value| (key, value)))
  .collect()
}

fn story_reorder_payload(input: &StoryReorderInput) -> serde_json::Value {
  match input {
    StoryReorderInput::OrderedIds(ids) => serde_json::json!({ "orderedIds": ids }),
    StoryReorderInput::Place { story_number, placement } => {
      serde_json::json!({ "storyNumber": story_number, "placement": placement.to_json() })
    }
  }
}

fn story_update_payload(input: &StoryUpdateInput) -> serde_json::Value {
  let mut payload = serde_json::Map::new();
  if let Some(title) = &input.title {
    payload.insert("title".to_string(), title.clone().into());
  }
  if let Some(description) = &input.description {
    payload.insert("description".to_string(), description.clone().into());
  }
  if let Some(story_type) = &input.r#type {
    payload.insert("type".to_string(), story_type.clone().into());
  }
  if let Some(story_point) = &input.story_point {
    payload.insert(
      "storyPoint".to_string(),
      match story_point {
        StoryPointUpdate::Set(point) => (*point).into(),
        StoryPointUpdate::Clear => serde_json::Value::Null,
      },
    );
  }
  if let Some(status) = &input.status {
    payload.insert("status".to_string(), status.clone().into());
  }
  if let Some(is_icebox) = input.is_icebox {
    payload.insert("isIcebox".to_string(), is_icebox.into());
  }
  if let Some(placement) = input.placement {
    payload.insert("placement".to_string(), placement.to_json());
  }
  if let Some(owner_ids) = &input.owner_ids {
    payload.insert("ownerIds".to_string(), owner_ids.clone().into());
  }
  if let Some(label_ids) = &input.label_ids {
    payload.insert("labelIds".to_string(), label_ids.clone().into());
  }
  if !input.add_label_ids.is_empty() {
    payload.insert("addLabelIds".to_string(), input.add_label_ids.clone().into());
  }
  if !input.remove_label_ids.is_empty() {
    payload.insert("removeLabelIds".to_string(), input.remove_label_ids.clone().into());
  }
  if !input.add_review_urls.is_empty() {
    payload.insert("addReviewUrls".to_string(), serde_json::json!(input.add_review_urls));
  }
  if !input.remove_review_urls.is_empty() {
    payload.insert("removeReviewUrls".to_string(), input.remove_review_urls.clone().into());
  }
  if let Some(release_date) = &input.release_date {
    payload.insert(
      "releaseDate".to_string(),
      match release_date {
        ReleaseDateUpdate::Set(date) => date.clone().into(),
        ReleaseDateUpdate::Clear => serde_json::Value::Null,
      },
    );
  }
  payload.into()
}

impl HttpStoryGateway {
  async fn parse_story_response(&self, response: reqwest::Response) -> Result<StoryGetBody, CliError> {
    if response.status().is_success() {
      let body: serde_json::Value = response.json().await?;
      return Ok(StoryGetBody {
        story: body.get("story").cloned().unwrap_or(body),
      });
    }
    Err(Self::error_from_response(response).await)
  }

  async fn error_from_response(response: reqwest::Response) -> CliError {
    let status = response.status();
    let server_message = server_error_message(response).await;
    Self::map_error(status, server_message)
  }

  fn map_error(status: StatusCode, server_message: Option<String>) -> CliError {
    if status == StatusCode::NOT_FOUND {
      return CliError::Message("Story not found".to_string());
    }
    if http_client::is_unauthorized(status) {
      return rejected(status, server_message);
    }
    match server_message {
      Some(message) => CliError::Message(format!("{message} (status {status})")),
      None => CliError::Message(format!("Request failed with status {status}")),
    }
  }
}

#[cfg(test)]
mod tests {
  use super::{story_comment_list_query, story_create_payload, story_reorder_payload, story_update_payload};
  use crate::application::ports::{ReleaseDateUpdate, StoryCreateInput, StoryGateway, StoryPlacement, StoryPointUpdate, StoryReorderInput, StoryReviewUrl, StoryUpdateInput};

  #[tokio::test]
  async fn archive_and_unarchive_use_the_authenticated_api() {
    use std::io::{Read, Write};
    let _ = rustls::crypto::ring::default_provider().install_default();
    for (archived, action) in [(true, "archive"), (false, "unarchive")] {
      let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
      let base_url = format!("http://{}", listener.local_addr().unwrap());
      let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut buffer = [0u8; 4096];
        let length = stream.read(&mut buffer).unwrap();
        let request = String::from_utf8_lossy(&buffer[..length]).to_string();
        let body = r#"{"story":{"id":"s"}}"#;
        write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
        request
      });
      let gateway = super::HttpStoryGateway { base_url, client: reqwest::Client::new() };
      let result = gateway.set_story_archived("project", 42, archived, "token").await.unwrap();
      assert_eq!(result.story["id"], "s");
      let request = server.join().unwrap();
      assert!(request.starts_with(&format!("POST /programmatic-api/v1/projects/project/stories/42/{action} ")));
      assert!(request.to_lowercase().contains("authorization: bearer token"));
    }
  }

  #[tokio::test]
  async fn project_get_reads_servers_with_and_without_the_acceptance_policy() {
    use crate::application::ports::ProjectGateway;
    use std::io::{Read, Write};
    let _ = rustls::crypto::ring::default_provider().install_default();
    for (body, expected) in [
      (r#"{"project":{"id":"p","name":"Old"}}"#, serde_json::json!({ "id": "p", "name": "Old" })),
      (
        r#"{"project":{"id":"p","name":"New","acceptancePolicy":"humans_only"}}"#,
        serde_json::json!({ "id": "p", "name": "New", "acceptancePolicy": "humans_only" }),
      ),
    ] {
      let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
      let base_url = format!("http://{}", listener.local_addr().unwrap());
      let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut buffer = [0u8; 4096];
        let _ = stream.read(&mut buffer).unwrap();
        write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).unwrap();
      });
      let gateway = super::HttpProjectGateway { base_url };
      let result = gateway.get_project("p", "token").await.unwrap();
      assert_eq!(result.project, expected);
      server.join().unwrap();
    }
  }

  fn empty_update() -> StoryUpdateInput {
    StoryUpdateInput {
      title: None,
      description: None,
      r#type: None,
      story_point: None,
      status: None,
      is_icebox: None,
      placement: None,
      owner_ids: None,
      label_ids: None,
      add_label_ids: Vec::new(),
      remove_label_ids: Vec::new(),
      add_review_urls: Vec::new(),
      remove_review_urls: Vec::new(),
      release_date: None,
    }
  }

  #[test]
  fn story_update_payload_only_includes_specified_fields() {
    let payload = story_update_payload(&StoryUpdateInput {
      title: Some("Updated title".to_string()),
      ..empty_update()
    });

    assert_eq!(payload, serde_json::json!({ "title": "Updated title" }));
  }

  #[test]
  fn story_payloads_send_review_urls_only_when_given() {
    let pull = StoryReviewUrl {
      r#type: "github".to_string(),
      url: "https://github.com/a/b/pull/1".to_string(),
    };
    let payload = story_update_payload(&StoryUpdateInput {
      add_review_urls: vec![pull.clone()],
      remove_review_urls: vec!["https://github.com/a/b/pull/2".to_string()],
      ..empty_update()
    });
    assert_eq!(
      payload,
      serde_json::json!({
        "addReviewUrls": [{ "type": "github", "url": "https://github.com/a/b/pull/1" }],
        "removeReviewUrls": ["https://github.com/a/b/pull/2"],
      })
    );

    let mut input = StoryCreateInput {
      title: "t".to_string(),
      r#type: "feature".to_string(),
      description: "d".to_string(),
      is_icebox: false,
      story_point: None,
      placement: None,
      label_ids: vec![],
      review_urls: vec![],
      release_date: None,
    };
    assert!(story_create_payload(&input).get("reviewUrls").is_none());
    input.review_urls = vec![pull];
    assert_eq!(story_create_payload(&input)["reviewUrls"][0]["url"], "https://github.com/a/b/pull/1");
  }

  #[test]
  fn story_update_payload_sends_label_ids_only() {
    let payload = story_update_payload(&StoryUpdateInput {
      label_ids: Some(vec!["l1".to_string()]),
      add_label_ids: vec!["l2".to_string()],
      remove_label_ids: vec!["l3".to_string()],
      ..empty_update()
    });

    assert_eq!(
      payload,
      serde_json::json!({ "labelIds": ["l1"], "addLabelIds": ["l2"], "removeLabelIds": ["l3"] })
    );
    assert!(payload.get("labels").is_none());
  }

  #[test]
  fn story_update_payload_clears_labels_with_empty_label_ids() {
    let payload = story_update_payload(&StoryUpdateInput {
      label_ids: Some(Vec::new()),
      ..empty_update()
    });

    assert_eq!(payload, serde_json::json!({ "labelIds": [] }));
  }

  #[test]
  fn story_update_payload_sets_story_point() {
    let payload = story_update_payload(&StoryUpdateInput {
      story_point: Some(StoryPointUpdate::Set(5)),
      ..empty_update()
    });

    assert_eq!(payload, serde_json::json!({ "storyPoint": 5 }));
  }

  #[test]
  fn story_update_payload_clears_story_point() {
    let payload = story_update_payload(&StoryUpdateInput {
      story_point: Some(StoryPointUpdate::Clear),
      ..empty_update()
    });

    assert_eq!(payload, serde_json::json!({ "storyPoint": null }));
  }

  #[test]
  fn story_update_payload_sets_owner_ids() {
    let payload = story_update_payload(&StoryUpdateInput {
      owner_ids: Some(vec!["user-1".to_string(), "user-2".to_string()]),
      ..empty_update()
    });

    assert_eq!(payload, serde_json::json!({ "ownerIds": ["user-1", "user-2"] }));
  }

  #[test]
  fn story_update_payload_clears_owner_ids() {
    let payload = story_update_payload(&StoryUpdateInput {
      owner_ids: Some(vec![]),
      ..empty_update()
    });

    assert_eq!(payload, serde_json::json!({ "ownerIds": [] }));
  }

  #[test]
  fn map_error_includes_the_server_message() {
    let error = super::HttpStoryGateway::map_error(
      reqwest::StatusCode::BAD_REQUEST,
      Some("Only an Unstarted story can be in the Icebox".to_string()),
    );

    assert_eq!(
      error.to_string(),
      "Only an Unstarted story can be in the Icebox (status 400 Bad Request)"
    );
  }

  #[test]
  fn story_update_payload_sends_placement() {
    let payload = story_update_payload(&StoryUpdateInput {
      is_icebox: Some(false),
      placement: Some(StoryPlacement::After(12)),
      ..empty_update()
    });

    assert_eq!(
      payload,
      serde_json::json!({
        "isIcebox": false,
        "placement": { "position": "after", "relativeToStoryNumber": 12 }
      })
    );
  }

  #[test]
  fn story_create_payload_sends_point_and_placement_only_when_given() {
    let mut input = StoryCreateInput {
      title: "t".to_string(),
      r#type: "feature".to_string(),
      description: "d".to_string(),
      is_icebox: false,
      story_point: None,
      placement: None,
      label_ids: vec![],
      review_urls: vec![],
      release_date: None,
    };
    let payload = story_create_payload(&input);
    assert!(payload.get("storyPoint").is_none());
    assert!(payload.get("placement").is_none());
    assert!(payload.get("releaseDate").is_none());

    input.story_point = Some(3);
    input.placement = Some(StoryPlacement::End);
    let payload = story_create_payload(&input);
    assert_eq!(payload["storyPoint"], 3);
    assert_eq!(payload["placement"], serde_json::json!({ "position": "end" }));

    input.release_date = Some("2026-12-01".to_string());
    assert_eq!(story_create_payload(&input)["releaseDate"], "2026-12-01");
  }

  #[test]
  fn story_update_payload_sets_clears_and_omits_release_date() {
    assert!(story_update_payload(&empty_update()).get("releaseDate").is_none());
    let set = story_update_payload(&StoryUpdateInput {
      release_date: Some(ReleaseDateUpdate::Set("2026-12-01".to_string())),
      ..empty_update()
    });
    assert_eq!(set, serde_json::json!({ "releaseDate": "2026-12-01" }));
    let clear = story_update_payload(&StoryUpdateInput {
      release_date: Some(ReleaseDateUpdate::Clear),
      ..empty_update()
    });
    assert_eq!(clear, serde_json::json!({ "releaseDate": null }));
  }

  #[test]
  fn story_comment_list_query_sends_only_given_options() {
    assert!(story_comment_list_query(&Default::default()).is_empty());
    assert_eq!(
      story_comment_list_query(&crate::application::ports::StoryCommentListInput {
        order: Some("newest".to_string()),
        limit: Some(2),
        cursor: Some("abc".to_string()),
      }),
      vec![("order", "newest".to_string()), ("limit", "2".to_string()), ("cursor", "abc".to_string())]
    );
  }

  #[test]
  fn story_reorder_payload_supports_ids_and_number_placement() {
    assert_eq!(
      story_reorder_payload(&StoryReorderInput::OrderedIds(vec!["a".to_string()])),
      serde_json::json!({ "orderedIds": ["a"] })
    );
    assert_eq!(
      story_reorder_payload(&StoryReorderInput::Place {
        story_number: 7,
        placement: StoryPlacement::Before(3)
      }),
      serde_json::json!({
        "storyNumber": 7,
        "placement": { "position": "before", "relativeToStoryNumber": 3 }
      })
    );
  }

  #[test]
  fn story_update_payload_sets_icebox_both_ways() {
    for is_icebox in [true, false] {
      let payload = story_update_payload(&StoryUpdateInput {
        is_icebox: Some(is_icebox),
        ..empty_update()
      });

      assert_eq!(payload, serde_json::json!({ "isIcebox": is_icebox }));
    }
  }
}

pub struct HttpProjectGateway {
  pub base_url: String,
}

#[async_trait::async_trait]
impl ProjectGateway for HttpProjectGateway {
  async fn get_project(&self, project: &str, bearer_token: &str) -> Result<ProjectGetBody, CliError> {
    let p = project
      .parse::<GetProjectProjectId>()
      .map_err(|e| CliError::Message(e.to_string()))?;
    // Not the generated client: it drops the body of a declared 403, which
    // says why the request was refused.
    let response = crate::infrastructure::user_agent::client_builder()
      .build()?
      .get(format!(
        "{}/programmatic-api/v1/projects/{}",
        self.base_url,
        urlencoding::encode(&p)
      ))
      .bearer_auth(bearer_token)
      .send()
      .await?;
    let status = response.status();
    if status == StatusCode::NOT_FOUND {
      return Err(CliError::Message("Project not found".to_string()));
    }
    if http_client::is_unauthorized(status) {
      return Err(rejected(status, server_error_message(response).await));
    }
    if !status.is_success() {
      return Err(CliError::Message(format!("Request failed with status {status}")));
    }
    let body: types::ProjectGetResponse = response.json().await?;
    Ok(ProjectGetBody {
      project: serde_json::to_value(body.project).map_err(CliError::Json)?,
    })
  }
}

pub struct HttpUserGateway {
  pub base_url: String,
  pub client: reqwest::Client,
}

#[async_trait::async_trait]
impl UserGateway for HttpUserGateway {
  async fn whoami(&self, bearer_token: &str) -> Result<WhoamiResponse, CliError> {
    let response = http_client::get_with_bearer(
      &self.client,
      format!("{}/programmatic-api/v1/whoami", self.base_url),
      bearer_token,
    )
    .await?;
    let status = response.status();
    if http_client::is_unauthorized(status) {
      return Err(rejected(status, server_error_message(response).await));
    }
    if !response.status().is_success() {
      return Err(CliError::Message(format!("Request failed with status {}", response.status())));
    }
    response.json().await.map_err(CliError::Request)
  }
}

pub struct HttpVersionGateway {
  pub base_url: String,
}

#[async_trait::async_trait]
impl VersionGateway for HttpVersionGateway {
  async fn get_version(&self, bearer_token: &str) -> Result<CliVersionResponse, CliError> {
    let mut headers = reqwest::header::HeaderMap::new();
    let auth = format!("Bearer {bearer_token}");
    headers.insert(reqwest::header::AUTHORIZATION, reqwest::header::HeaderValue::from_str(&auth).map_err(|e| CliError::Message(e.to_string()))?);
    let client = Client::new_with_client(&self.base_url, crate::infrastructure::user_agent::client_builder().default_headers(headers).build()?);
    match client.get_cli_version_compatibility().await {
      Ok(v) => {
        let body: CliVersionCompatibilityResponse = v.into_inner();
        Ok(CliVersionResponse {
          api_version: body.api_version,
          min_client_version: body.min_client_version,
        })
      }
      Err(e) => {
        if let Some(status) = e.status() {
          return Err(CliError::Message(format!("Request failed with status {status}")));
        }
        Err(CliError::Message(e.to_string()))
      }
    }
  }
}
