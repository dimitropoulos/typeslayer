//! Puts the report on the pull request or merge request, and keeps it up to date

use crate::ci::{github_event, variable};
use reqwest::{Client, Method, RequestBuilder, Response};
use serde::Deserialize;
use serde_json::json;
use std::time::Duration;

/// Not secret and not random, only the same every time
pub fn fingerprint(text: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in text.bytes() {
        hash = (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

#[derive(Debug, PartialEq)]
enum Host {
    GitHub,
    GitLab,
}

/// The comments of a pull request
#[derive(Debug)]
pub struct Conversation {
    host: Host,
    token: String,
    /// Where they all are
    comments: String,
    /// Where one of them is
    comment: String,
}

#[derive(Debug, PartialEq)]
pub enum Outcome {
    Added,
    Updated,
    /// There isn't one, and there's nothing to say
    NotNeeded,
}

#[derive(Deserialize)]
struct Comment {
    id: u64,
    body: Option<String>,
}

impl Conversation {
    /// `None` if this isn't about a pull request, and an error if it is but there's no way to comment on it
    pub fn from_environment() -> Result<Option<Self>, String> {
        if let Some(repository) = variable("GITHUB_REPOSITORY") {
            let number = github_event().and_then(|event| event["pull_request"]["number"].as_u64());
            let Some(number) = number else {
                return Ok(None);
            };
            let api = variable("GITHUB_API_URL").unwrap_or("https://api.github.com".to_string());
            let issues = format!("{api}/repos/{repository}/issues");
            return Ok(Some(Self {
                host: Host::GitHub,
                token: variable("GITHUB_TOKEN").ok_or("To comment on the pull request, set GITHUB_TOKEN to `${{ github.token }}`, and give the job the permission `pull-requests: write`.")?,
                comments: format!("{issues}/{number}/comments"),
                comment: format!("{issues}/comments"),
            }));
        }
        if let (Some(api), Some(project), Some(request)) = (
            variable("CI_API_V4_URL"),
            variable("CI_PROJECT_ID"),
            variable("CI_MERGE_REQUEST_IID"),
        ) {
            let notes = format!("{api}/projects/{project}/merge_requests/{request}/notes");
            return Ok(Some(Self {
                host: Host::GitLab,
                token: variable("TYPESLAYER_GITLAB_TOKEN").ok_or("To comment on the merge request, set the CI/CD variable TYPESLAYER_GITLAB_TOKEN to an access token with the scope `api`. The token of the job can't do that.")?,
                comments: notes.clone(),
                comment: notes,
            }));
        }
        Ok(None)
    }

    fn request(&self, method: Method, url: &str) -> RequestBuilder {
        let request = Client::new()
            .request(method, url)
            .timeout(Duration::from_secs(30))
            .header("User-Agent", "typeslayer-cli");
        match self.host {
            Host::GitHub => request
                .bearer_auth(&self.token)
                .header("Accept", "application/vnd.github+json"),
            Host::GitLab => request.header("PRIVATE-TOKEN", &self.token),
        }
    }

    async fn send(&self, request: RequestBuilder) -> Result<Response, String> {
        let response = request.send().await.map_err(|e| {
            let reason = if e.is_timeout() {
                "it took too long"
            } else {
                "there's no connection"
            };
            format!("Could not comment, because {reason}.")
        })?;
        let status = response.status().as_u16();
        match (status, &self.host) {
            (200..300, _) => Ok(response),
            (401 | 403 | 404, Host::GitHub) => Err(format!(
                "GitHub didn't allow the comment ({status}). The job needs the permission `pull-requests: write`, and a pull request from a fork never has it."
            )),
            (401 | 403 | 404, Host::GitLab) => Err(format!(
                "GitLab didn't allow the comment ({status}). TYPESLAYER_GITLAB_TOKEN needs the scope `api` and at least the role Reporter. If it's a protected variable, then it's only there on protected branches."
            )),
            _ => Err(format!(
                "Could not comment, the server answered with {status}."
            )),
        }
    }

    async fn find(&self, marker: &str) -> Result<Option<u64>, String> {
        const PER_PAGE: usize = 100;
        const MAX_PAGES: usize = 30;
        for page in 1..=MAX_PAGES {
            let url = format!("{}?per_page={PER_PAGE}&page={page}", self.comments);
            let response = self.send(self.request(Method::GET, &url)).await?;
            let comments: Vec<Comment> = response
                .json()
                .await
                .map_err(|_| "Could not read the comments.".to_string())?;
            let is_last = comments.len() < PER_PAGE;
            let ours = |comment: &Comment| {
                let body = comment.body.as_deref();
                body.is_some_and(|body| body.starts_with(marker))
            };
            if let Some(comment) = comments.into_iter().find(ours) {
                return Ok(Some(comment.id));
            }
            if is_last {
                break;
            }
        }
        Ok(None)
    }

    /// `about` is what tells it apart from the reports of other jobs. A new comment is only made if it's `worth_it`, but one
    /// that's there already has to be right.
    pub async fn put(&self, about: &str, report: &str, worth_it: bool) -> Result<Outcome, String> {
        let marker = format!("<!-- typeslayer {} -->", fingerprint(about));
        let body = json!({ "body": format!("{marker}\n{report}") });
        if let Some(id) = self.find(&marker).await? {
            let method = match self.host {
                Host::GitHub => Method::PATCH,
                Host::GitLab => Method::PUT,
            };
            let url = format!("{}/{id}", self.comment);
            self.send(self.request(method, &url).json(&body)).await?;
            return Ok(Outcome::Updated);
        }
        if !worth_it {
            return Ok(Outcome::NotNeeded);
        }
        self.send(self.request(Method::POST, &self.comments).json(&body))
            .await?;
        Ok(Outcome::Added)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        Json, Router,
        extract::{Path, Query, State},
        http::{HeaderMap, StatusCode},
        routing::{get, patch},
    };
    use serde_json::Value;
    use std::{
        collections::HashMap,
        sync::{Arc, Mutex},
    };

    type Comments = Arc<Mutex<Vec<String>>>;

    /// Pretends to be both of them. The id of a comment is its position.
    async fn server(comments: Comments) -> String {
        async fn list(
            State(comments): State<Comments>,
            Query(query): Query<HashMap<String, String>>,
        ) -> Json<Value> {
            let page: usize = query["page"].parse().unwrap();
            let size: usize = query["per_page"].parse().unwrap();
            let comments = comments.lock().unwrap();
            let page: Vec<Value> = comments
                .iter()
                .enumerate()
                .skip((page - 1) * size)
                .take(size)
                .map(|(id, body)| json!({ "id": id, "body": body }))
                .collect();
            Json(json!(page))
        }
        async fn add(
            State(comments): State<Comments>,
            headers: HeaderMap,
            Json(comment): Json<Value>,
        ) -> StatusCode {
            let is_allowed = headers
                .get("authorization")
                .is_some_and(|token| token == "Bearer good")
                || headers
                    .get("private-token")
                    .is_some_and(|token| token == "good");
            if !is_allowed {
                return StatusCode::FORBIDDEN;
            }
            let body = comment["body"].as_str().unwrap().to_string();
            comments.lock().unwrap().push(body);
            StatusCode::CREATED
        }
        async fn edit(
            State(comments): State<Comments>,
            Path(id): Path<usize>,
            Json(comment): Json<Value>,
        ) {
            comments.lock().unwrap()[id] = comment["body"].as_str().unwrap().to_string();
        }
        let app = Router::new()
            .route("/issues/7/comments", get(list).post(add))
            .route("/issues/comments/{id}", patch(edit).put(edit))
            .with_state(comments);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await });
        format!("http://{address}/issues")
    }

    fn conversation(host: Host, address: &str, token: &str) -> Conversation {
        Conversation {
            host,
            token: token.to_string(),
            comments: format!("{address}/7/comments"),
            comment: format!("{address}/comments"),
        }
    }

    #[tokio::test]
    async fn keeps_one_comment_up_to_date() {
        for host in [Host::GitHub, Host::GitLab] {
            // on the second page
            let others: Vec<String> = (0..120).map(|n| format!("comment {n}")).collect();
            let comments = Arc::new(Mutex::new(others));
            let address = server(comments.clone()).await;
            let conversation = conversation(host, &address, "good");
            let put = |about, report, worth_it| conversation.put(about, report, worth_it);

            assert_eq!(put("a", "fine", false).await, Ok(Outcome::NotNeeded));
            assert_eq!(comments.lock().unwrap().len(), 120);
            assert_eq!(put("a", "slow", true).await, Ok(Outcome::Added));
            assert_eq!(put("b", "slow", true).await, Ok(Outcome::Added));
            assert_eq!(put("a", "fine again", false).await, Ok(Outcome::Updated));
            let comments = comments.lock().unwrap();
            assert_eq!(comments.len(), 122);
            assert!(comments[120].ends_with("-->\nfine again"));
            assert!(comments[121].ends_with("-->\nslow"));
        }
    }

    #[tokio::test]
    async fn says_what_is_needed() {
        let address = server(Comments::default()).await;
        let error = conversation(Host::GitHub, &address, "bad")
            .put("a", "slow", true)
            .await
            .unwrap_err();
        assert!(error.contains("pull-requests: write"), "{error}");
        let error = conversation(Host::GitLab, &address, "bad")
            .put("a", "slow", true)
            .await
            .unwrap_err();
        assert!(error.contains("scope `api`"), "{error}");
    }

    #[test]
    fn the_fingerprint_stays_the_same() {
        // it finds comments that are there already, so it can't change
        assert_eq!(fingerprint(""), "cbf29ce484222325");
        assert_eq!(fingerprint("a"), "af63dc4c8601ec8c");
    }
}
