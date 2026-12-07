const API = "https://api.mail.tm";

type Json = Record<string, any>;

async function api(pathname: string, signal: AbortSignal, body?: Json, token?: string): Promise<any> {
  signal.throwIfAborted();
  const res = await fetch(API + pathname, {
    method: body ? "POST" : "GET",
    headers: {
      Accept: "application/json",
      ...(body && { "Content-Type": "application/json" }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
    signal,
  });
  signal.throwIfAborted();
  if (!res.ok) throw new Error(`mail.tm ${pathname} failed (${res.status})`);
  const data = await res.json();
  signal.throwIfAborted();
  return data;
}

const list = (data: any): Json[] => (Array.isArray(data) ? data : (data?.["hydra:member"] ?? []));

const htmlToText = (html: string) =>
  html
    .replace(/<a[^>]*href="([^"]*)"[^>]*>/gi, " $1 ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

/** Disposable mailbox on mail.tm, used to complete email-verified sign-ups. */
export class Inbox {
  private constructor(
    readonly address: string,
    private token: string,
    private signal: AbortSignal,
  ) {}

  static async create(signal: AbortSignal) {
    const domain = list(await api("/domains", signal))[0]?.domain;
    if (!domain) throw new Error("mail.tm has no available domains");
    const address = `qa${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@${domain}`;
    const password = crypto.randomUUID();
    await api("/accounts", signal, { address, password });
    const { token } = await api("/token", signal, { address, password });
    return new Inbox(address, token, signal);
  }

  async read() {
    const messages = list(await api("/messages", this.signal, undefined, this.token)).slice(0, 5);
    if (!messages.length) return "The inbox is empty. Wait a few seconds and check again.";
    const full: Json[] = await Promise.all(
      messages.map((m) => api(`/messages/${m.id}`, this.signal, undefined, this.token)),
    );
    return full
      .map((m) => {
        const body = m.text || htmlToText((m.html ?? []).join(" "));
        return `From: ${m.from?.address}\nSubject: ${m.subject}\n${String(body).slice(0, 3000)}`;
      })
      .join("\n\n---\n\n");
  }
}
