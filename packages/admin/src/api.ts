export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const api = async <T>(
  path: string,
  { method = "GET", body }: { method?: string; body?: unknown } = {},
): Promise<T> => {
  const response = await fetch(`/api/${path}`, {
    method,
    headers: {
      // So that Cloudflare Access answers with a 401 once the session has ended. Otherwise it
      // redirects to its sign-in page, which `fetch` can't follow.
      "X-Requested-With": "XMLHttpRequest",
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (response.status === 401) {
    // Access asks to sign in again and comes back to this same page
    window.location.reload();
    return new Promise(() => {});
  }
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      response.status,
      (result as { error?: string } | null)?.error ??
        `The server answered with ${response.status}`,
    );
  }
  return result as T;
};
