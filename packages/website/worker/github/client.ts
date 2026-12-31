const API = "https://api.github.com";

/** GitHub didn't do it */
export class GitHubError extends Error {
  constructor(
    readonly status: number,
    what: string,
  ) {
    super(`GitHub answered with ${status} for ${what}`);
  }
}

const encoder = new TextEncoder();

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

const toBytes = (base64: string) =>
  Uint8Array.from(atob(base64), character => character.charCodeAt(0));

/** What's in front of the content of an ASN.1 value */
const withLength = (tag: number, content: Uint8Array) => {
  const { length } = content;
  const size =
    length < 0x80
      ? [length]
      : length < 0x100
        ? [0x81, length]
        : [0x82, length >> 8, length & 0xff];
  return Uint8Array.from([tag, ...size, ...content]);
};

/** A version of 0, and that it's for RSA */
const RSA = [
  0x02, 0x01, 0x00, 0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d,
  0x01, 0x01, 0x01, 0x05, 0x00,
];

/** GitHub gives out PKCS #1, and Workers only read PKCS #8, which is the same in a box that says what it is */
export const importKey = (pem: string) => {
  const isBare = pem.includes("BEGIN RSA PRIVATE KEY");
  const key = toBytes(pem.replaceAll(/-----[^-]+-----|\\n|\s/g, ""));
  return crypto.subtle.importKey(
    "pkcs8",
    isBare
      ? withLength(0x30, Uint8Array.from([...RSA, ...withLength(0x04, key)]))
      : key,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
};

const toJson = (value: unknown) =>
  toBase64Url(encoder.encode(JSON.stringify(value)));

/** Says that this is the app. It's only good for getting a token for one repository. */
export const createJwt = async (
  clientId: string,
  pem: string,
  now = Date.now(),
) => {
  const seconds = Math.floor(now / 1000);
  const content = `${toJson({ alg: "RS256", typ: "JWT" })}.${toJson({
    iss: clientId,
    // GitHub's clock can be a bit behind
    iat: seconds - 60,
    exp: seconds + 5 * 60,
  })}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    await importKey(pem),
    encoder.encode(content),
  );
  return `${content}.${toBase64Url(new Uint8Array(signature))}`;
};

/** Whether GitHub sent this. `verify` takes the same time no matter how much of it is right. */
export const isFromGitHub = async (
  body: Uint8Array<ArrayBuffer>,
  signature: string | null,
  secret: string,
) => {
  const hex = signature?.match(/^sha256=([0-9a-f]{64})$/)?.[1];
  if (!hex) {
    return false;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = Uint8Array.from(hex.match(/../g) ?? [], byte =>
    Number.parseInt(byte, 16),
  );
  return crypto.subtle.verify("HMAC", key, bytes, body);
};

const send = async (
  token: string,
  method: string,
  path: string,
  body?: unknown,
) =>
  fetch(`${API}${path}`, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "user-agent": "typeslayer",
      "x-github-api-version": "2022-11-28",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    // the address of an artifact is somewhere else, and that shouldn't get the token
    redirect: "manual",
  });

/** Stops at the limit, because what GitHub says about the size isn't always about what's in there */
const readText = async (response: Response, max: number) => {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
};

/** One repository, with what the app is allowed to do there */
export class Repository {
  private constructor(
    /** With its owner */
    readonly name: string,
    private readonly token: string,
  ) {}

  static async open(
    app: { clientId: string; key: string },
    installation: number,
    { id, full_name: name }: { id: number; full_name: string },
  ) {
    const response = await send(
      await createJwt(app.clientId, app.key),
      "POST",
      `/app/installations/${installation}/access_tokens`,
      { repository_ids: [id] },
    );
    if (!response.ok) {
      throw new GitHubError(response.status, "a token");
    }
    const { token } = await response.json<{ token: string }>();
    return new Repository(name, token);
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await send(
      this.token,
      method,
      `/repos/${this.name}${path}`,
      body,
    );
    if (!response.ok) {
      throw new GitHubError(response.status, `${method} ${path}`);
    }
    return (response.status === 204 ? undefined : await response.json()) as T;
  }

  /** `undefined` if it's too large */
  async download(artifact: number, max: number) {
    const path = `/actions/artifacts/${artifact}/zip`;
    const response = await send(
      this.token,
      "GET",
      `/repos/${this.name}${path}`,
    );
    const location = response.headers.get("location");
    if (response.status !== 302 || !location) {
      throw new GitHubError(response.status, `GET ${path}`);
    }
    const file = await fetch(location);
    if (!file.ok) {
      throw new GitHubError(file.status, "the content of an artifact");
    }
    return readText(file, max);
  }
}
