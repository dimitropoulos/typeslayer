//! Puts the report on the pull request or merge request, and keeps it up to date

use crate::ci::{github_event, variable};
use reqwest::{Client, Method, RequestBuilder, Response};
use serde::{Deserialize, de::DeserializeOwned};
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
    /// Where the thumbs-up is
    reactions: String,
    /// Who this is, for GitLab
    user: String,
}

#[derive(Debug, PartialEq)]
pub enum Outcome {
    ThumbsUp,
    Commented,
    /// This is fine, and something else about the same pull request isn't
    OthersFailed,
}

/// Every comment starts with this, so that it can be found again. After it there's what it's about.
const MARKER: &str = "<!-- typeslayer ";
/// And this is in the ones that say that something is wrong.
const PROBLEM: &str = "<!-- problem -->";

#[derive(Deserialize)]
struct Comment {
    id: u64,
    body: Option<String>,
}

/// GitLab calls it an award
#[derive(Deserialize)]
struct Reaction {
    id: u64,
    name: Option<String>,
    user: Option<User>,
}

#[derive(Deserialize)]
struct User {
    id: u64,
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
                reactions: format!("{issues}/{number}/reactions"),
                user: String::new(),
            }));
        }
        if let (Some(api), Some(project), Some(request)) = (
            variable("CI_API_V4_URL"),
            variable("CI_PROJECT_ID"),
            variable("CI_MERGE_REQUEST_IID"),
        ) {
            let request = format!("{api}/projects/{project}/merge_requests/{request}");
            let notes = format!("{request}/notes");
            return Ok(Some(Self {
                host: Host::GitLab,
                token: variable("TYPESLAYER_GITLAB_TOKEN").ok_or("To comment on the merge request, set the CI/CD variable TYPESLAYER_GITLAB_TOKEN to an access token with the scope `api`. The token of the job can't do that.")?,
                comments: notes.clone(),
                comment: notes,
                reactions: format!("{request}/award_emoji"),
                user: format!("{api}/user"),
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
                "GitHub didn't allow a comment or a thumbs-up ({status}). The job needs the permission `pull-requests: write`, and a pull request from a fork never has it."
            )),
            (401 | 403 | 404, Host::GitLab) => Err(format!(
                "GitLab didn't allow a comment or a thumbs-up ({status}). TYPESLAYER_GITLAB_TOKEN needs the scope `api` and at least the role Reporter. If it's a protected variable, then it's only there on protected branches."
            )),
            _ => Err(format!(
                "Could not comment, the server answered with {status}."
            )),
        }
    }

    async fn read<T: DeserializeOwned>(&self, url: &str) -> Result<T, String> {
        let response = self.send(self.request(Method::GET, url)).await?;
        response
            .json()
            .await
            .map_err(|_| "Could not read what's on the pull request.".to_string())
    }

    async fn delete(&self, url: &str) -> Result<(), String> {
        self.send(self.request(Method::DELETE, url)).await?;
        Ok(())
    }

    /// The ones that TypeSlayer made, for all jobs
    async fn ours(&self) -> Result<Vec<(u64, String)>, String> {
        const PER_PAGE: usize = 100;
        const MAX_PAGES: usize = 30;
        let mut ours = Vec::new();
        for page in 1..=MAX_PAGES {
            let url = format!("{}?per_page={PER_PAGE}&page={page}", self.comments);
            let comments: Vec<Comment> = self.read(&url).await?;
            let is_last = comments.len() < PER_PAGE;
            ours.extend(comments.into_iter().filter_map(|comment| {
                let body = comment.body.filter(|body| body.starts_with(MARKER))?;
                Some((comment.id, body))
            }));
            if is_last {
                break;
            }
        }
        Ok(ours)
    }

    /// Only our own one, and not those of people
    async fn thumbs_up(&self) -> Result<Option<u64>, String> {
        match self.host {
            Host::GitHub => {
                let url = format!("{}?content=%2B1&per_page=1", self.reactions);
                let reactions: Vec<Reaction> = self.read(&url).await?;
                if reactions.is_empty() {
                    return Ok(None);
                }
                // The token of a job can't find out who it is. But if it has one already, then adding it again returns that one
                Ok(Some(self.add_thumbs_up().await?))
            }
            Host::GitLab => {
                let me: User = self.read(&self.user).await?;
                let url = format!("{}?per_page=100", self.reactions);
                let reactions: Vec<Reaction> = self.read(&url).await?;
                let mine = reactions.into_iter().find(|reaction| {
                    reaction.name.as_deref() == Some("thumbsup")
                        && reaction.user.as_ref().is_some_and(|user| user.id == me.id)
                });
                Ok(mine.map(|reaction| reaction.id))
            }
        }
    }

    async fn add_thumbs_up(&self) -> Result<u64, String> {
        let body = match self.host {
            Host::GitHub => json!({ "content": "+1" }),
            Host::GitLab => json!({ "name": "thumbsup" }),
        };
        let request = self.request(Method::POST, &self.reactions).json(&body);
        let reaction: Reaction = self
            .send(request)
            .await?
            .json()
            .await
            .map_err(|_| "Could not give it a thumbs-up.".to_string())?;
        Ok(reaction.id)
    }

    pub async fn withdraw_thumbs_up(&self) -> Result<(), String> {
        match self.thumbs_up().await? {
            Some(id) => self.delete(&format!("{}/{id}", self.reactions)).await,
            None => Ok(()),
        }
    }

    /// Makes the pull request look like what was found: there's a thumbs-up, or a comment with what's wrong. `about` is what
    /// tells it apart from other jobs. If one of those has a problem, then there's no thumbs-up either.
    pub async fn settle(
        &self,
        about: &str,
        report: Option<&str>,
        is_fine: bool,
    ) -> Result<Outcome, String> {
        let marker = format!("{MARKER}{} -->", fingerprint(about));
        let comments = self.ours().await?;
        let mine = comments
            .iter()
            .find(|(_, body)| body.starts_with(&marker))
            .map(|(id, _)| format!("{}/{id}", self.comment));
        match (report, mine) {
            (Some(report), mine) => {
                let problem = if is_fine { "" } else { PROBLEM };
                let body = json!({ "body": format!("{marker}{problem}\n{report}") });
                let request = match (mine, &self.host) {
                    (None, _) => self.request(Method::POST, &self.comments),
                    (Some(url), Host::GitHub) => self.request(Method::PATCH, &url),
                    (Some(url), Host::GitLab) => self.request(Method::PUT, &url),
                };
                self.send(request.json(&body)).await?;
            }
            (None, Some(url)) => self.delete(&url).await?,
            (None, None) => {}
        }
        if !is_fine {
            self.withdraw_thumbs_up().await?;
            return Ok(Outcome::Commented);
        }
        // Another job can be at the same point right now. It comments first and then looks for a thumbs-up, and this is the
        // other way around, so one of the two always notices.
        if self.thumbs_up().await?.is_none() {
            self.add_thumbs_up().await?;
        }
        let others = self.ours().await?;
        if others.iter().any(|(_, body)| {
            let first = body.lines().next().unwrap_or_default();
            !body.starts_with(&marker) && first.contains(PROBLEM)
        }) {
            self.withdraw_thumbs_up().await?;
            return Ok(Outcome::OthersFailed);
        }
        Ok(Outcome::ThumbsUp)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        Json, Router,
        extract::{Path, Query, State},
        http::{HeaderMap, StatusCode},
        middleware::{self, Next},
        response::{IntoResponse, Response},
        routing::{get, patch},
    };
    use serde_json::Value;
    use std::{
        collections::HashMap,
        sync::{Arc, Mutex},
    };

    const ME: u64 = 1;
    const SOMEBODY: u64 = 2;

    /// The id of each is its position
    #[derive(Default)]
    struct PullRequest {
        comments: Vec<Option<String>>,
        /// Whose it is
        thumbs_up: Vec<Option<u64>>,
    }

    impl PullRequest {
        fn has_thumbs_up(&self, user: u64) -> bool {
            self.thumbs_up.contains(&Some(user))
        }

        fn comments(&self) -> Vec<&str> {
            let comments = self.comments.iter().flatten().map(String::as_str);
            comments.filter(|body| body.starts_with(MARKER)).collect()
        }
    }

    type Shared = Arc<Mutex<PullRequest>>;

    /// Pretends to be both of them
    async fn server(shared: Shared) -> String {
        async fn list(
            State(shared): State<Shared>,
            Query(query): Query<HashMap<String, usize>>,
        ) -> Json<Value> {
            let all = shared.lock().unwrap();
            let comments = all.comments.iter().enumerate();
            let page: Vec<Value> = comments
                .filter_map(|(id, body)| Some(json!({ "id": id, "body": body.as_ref()? })))
                .skip((query["page"] - 1) * query["per_page"])
                .take(query["per_page"])
                .collect();
            Json(json!(page))
        }
        async fn add(State(shared): State<Shared>, Json(comment): Json<Value>) -> StatusCode {
            let body = comment["body"].as_str().unwrap().to_string();
            shared.lock().unwrap().comments.push(Some(body));
            StatusCode::CREATED
        }
        async fn edit(
            State(shared): State<Shared>,
            Path(id): Path<usize>,
            Json(comment): Json<Value>,
        ) {
            let body = comment["body"].as_str().unwrap().to_string();
            shared.lock().unwrap().comments[id] = Some(body);
        }
        async fn remove(State(shared): State<Shared>, Path(id): Path<usize>) -> StatusCode {
            shared.lock().unwrap().comments[id] = None;
            StatusCode::NO_CONTENT
        }
        async fn list_thumbs(State(shared): State<Shared>) -> Json<Value> {
            let all = shared.lock().unwrap();
            let thumbs = all.thumbs_up.iter().enumerate();
            let thumbs: Vec<Value> = thumbs
                .filter_map(|(id, user)| {
                    Some(json!({ "id": id, "name": "thumbsup", "user": { "id": (*user)? } }))
                })
                .collect();
            Json(json!(thumbs))
        }
        async fn add_thumb(State(shared): State<Shared>, Json(body): Json<Value>) -> Response {
            let mut all = shared.lock().unwrap();
            let is_github = body["content"] == "+1";
            assert!(is_github || body["name"] == "thumbsup");
            if let Some(id) = all.thumbs_up.iter().position(|user| *user == Some(ME)) {
                return if is_github {
                    Json(json!({ "id": id })).into_response()
                } else {
                    StatusCode::NOT_FOUND.into_response()
                };
            }
            all.thumbs_up.push(Some(ME));
            let id = all.thumbs_up.len() - 1;
            (StatusCode::CREATED, Json(json!({ "id": id }))).into_response()
        }
        async fn remove_thumb(State(shared): State<Shared>, Path(id): Path<usize>) -> StatusCode {
            let removed = shared.lock().unwrap().thumbs_up[id].take();
            assert_eq!(removed, Some(ME));
            StatusCode::NO_CONTENT
        }
        async fn only_with_token(
            headers: HeaderMap,
            request: axum::extract::Request,
            next: Next,
        ) -> Response {
            let is = |name, token| headers.get(name).is_some_and(|value| value == token);
            if is("authorization", "Bearer good") || is("private-token", "good") {
                next.run(request).await
            } else {
                StatusCode::FORBIDDEN.into_response()
            }
        }
        let app = Router::new()
            .route("/issues/7/comments", get(list).post(add))
            .route(
                "/issues/comments/{id}",
                patch(edit).put(edit).delete(remove),
            )
            .route("/issues/7/reactions", get(list_thumbs).post(add_thumb))
            .route(
                "/issues/7/reactions/{id}",
                axum::routing::delete(remove_thumb),
            )
            .route("/issues/user", get(async || Json(json!({ "id": ME }))))
            .layer(middleware::from_fn(only_with_token))
            .with_state(shared);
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
            reactions: format!("{address}/7/reactions"),
            user: format!("{address}/user"),
        }
    }

    #[tokio::test]
    async fn has_a_thumbs_up_or_a_comment() {
        for host in [Host::GitHub, Host::GitLab] {
            let shared = Shared::new(Mutex::new(PullRequest {
                // so that ours are on the second page
                comments: (0..120).map(|n| Some(format!("comment {n}"))).collect(),
                thumbs_up: vec![Some(SOMEBODY)],
            }));
            let address = server(shared.clone()).await;
            let conversation = conversation(host, &address, "good");
            let settle = |about, report, is_fine| conversation.settle(about, report, is_fine);

            // twice, because it can't be added twice
            for _ in 0..2 {
                assert_eq!(settle("a", None, true).await, Ok(Outcome::ThumbsUp));
                assert!(shared.lock().unwrap().has_thumbs_up(ME));
                assert!(shared.lock().unwrap().comments().is_empty());
            }

            for report in ["slow", "slower"] {
                let outcome = settle("a", Some(report), false).await;
                assert_eq!(outcome, Ok(Outcome::Commented));
                let now = shared.lock().unwrap();
                assert!(!now.has_thumbs_up(ME));
                let [comment] = now.comments()[..] else {
                    panic!("{:?}", now.comments());
                };
                assert!(comment.ends_with(&format!("-->\n{report}")), "{comment}");
            }

            // the other one still has a problem
            let outcome = settle("b", Some("numbers"), true).await;
            assert_eq!(outcome, Ok(Outcome::OthersFailed));
            assert!(!shared.lock().unwrap().has_thumbs_up(ME));

            // and now it doesn't, and a comment that says that everything is fine doesn't matter
            assert_eq!(settle("a", None, true).await, Ok(Outcome::ThumbsUp));
            {
                let now = shared.lock().unwrap();
                assert!(now.has_thumbs_up(ME));
                assert_eq!(now.comments().len(), 1);
            }

            conversation.withdraw_thumbs_up().await.unwrap();
            conversation.withdraw_thumbs_up().await.unwrap();
            let now = shared.lock().unwrap();
            assert!(!now.has_thumbs_up(ME));
            assert!(now.has_thumbs_up(SOMEBODY));
            assert_eq!(now.comments.iter().flatten().count(), 121);
        }
    }

    #[tokio::test]
    async fn says_what_is_needed() {
        let address = server(Shared::default()).await;
        for (host, needed) in [
            (Host::GitHub, "pull-requests: write"),
            (Host::GitLab, "scope `api`"),
        ] {
            let conversation = conversation(host, &address, "bad");
            let error = conversation.settle("a", None, true).await.unwrap_err();
            assert!(error.contains(needed), "{error}");
        }
    }

    #[test]
    fn the_fingerprint_stays_the_same() {
        // it finds comments that are there already, so it can't change
        assert_eq!(fingerprint(""), "cbf29ce484222325");
        assert_eq!(fingerprint("a"), "af63dc4c8601ec8c");
    }
}
