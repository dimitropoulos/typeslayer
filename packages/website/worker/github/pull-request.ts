import type { Repository } from "./client";

interface Comment {
  id: number;
  body?: string;
  performed_via_github_app?: { id: number } | null;
}

/** Every comment starts with this, so that it can be found again. After it there's the workflow that it's about. */
const MARKER = "<!-- typeslayer-app ";
/** And this is in the ones that say that something is wrong. */
const PROBLEM = "<!-- problem -->";

const PER_PAGE = 100;
const MAX_PAGES = 30;

/** What the app wrote on a pull request. It never touches what anybody else did. */
export class PullRequest {
  constructor(
    private readonly repository: Repository,
    private readonly number: number,
    private readonly appId: number,
  ) {}

  private async comments() {
    const ours: { id: number; body: string }[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const comments = await this.repository.request<Comment[]>(
        "GET",
        `/issues/${this.number}/comments?per_page=${PER_PAGE}&page=${page}`,
      );
      for (const { id, body, performed_via_github_app: app } of comments) {
        if (app?.id === this.appId && body?.startsWith(MARKER)) {
          ours.push({ id, body });
        }
      }
      if (comments.length < PER_PAGE) {
        break;
      }
    }
    return ours;
  }

  private addThumbsUp() {
    return this.repository.request<{ id: number }>(
      "POST",
      `/issues/${this.number}/reactions`,
      { content: "+1" },
    );
  }

  private async hasAnyThumbsUp() {
    const reactions = await this.repository.request<unknown[]>(
      "GET",
      `/issues/${this.number}/reactions?content=%2B1&per_page=1`,
    );
    return reactions.length > 0;
  }

  async withdrawThumbsUp() {
    if (!(await this.hasAnyThumbsUp())) {
      return;
    }
    // it could be from somebody else. Adding ours again returns the one that's there, so this only removes ours
    const { id } = await this.addThumbsUp();
    await this.repository.request(
      "DELETE",
      `/issues/${this.number}/reactions/${id}`,
    );
  }

  /** There's a comment with what's wrong, or a thumbs-up. `workflow` is what tells it apart from other ones. */
  async settle(workflow: number, comment: string | undefined, isFine: boolean) {
    const marker = `${MARKER}${workflow} -->`;
    const mine = (await this.comments()).filter(({ body }) =>
      body.startsWith(marker),
    );
    const [first, ...others] = mine;
    if (comment !== undefined) {
      const body = `${marker}${isFine ? "" : PROBLEM}\n${comment}`;
      await (first
        ? this.repository.request("PATCH", `/issues/comments/${first.id}`, {
            body,
          })
        : this.repository.request("POST", `/issues/${this.number}/comments`, {
            body,
          }));
    }
    // two at the same time can both have made one
    for (const { id } of comment === undefined ? mine : others) {
      await this.repository.request("DELETE", `/issues/comments/${id}`);
    }
    if (!isFine) {
      await this.withdrawThumbsUp();
      return;
    }
    // Another workflow can be at the same point right now. It comments first and then looks for a thumbs-up, and this is the
    // other way around, so one of the two always notices.
    await this.addThumbsUp();
    const hasProblem = (await this.comments()).some(
      ({ body }) =>
        !body.startsWith(marker) && body.split("\n")[0].includes(PROBLEM),
    );
    if (hasProblem) {
      await this.withdrawThumbsUp();
    }
  }
}
