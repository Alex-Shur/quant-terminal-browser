// Sign in with ChatGPT for the local, open-source terminal. The browser never receives credentials.
// https://developers.openai.com/siwc/token-sharing-open-source/sign-in
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { localRequest } from "./local-model.js";

const issuer = "https://auth.openai.com";
const resource = "https://api.openai.com/v1";
const plan = "chatgpt.tokens.use.direct";
const dynamic = "dynamic_agent_client";
const random = () => randomBytes(32).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);

class AuthError extends Error {}
function requireAuth(ok, message = "Invalid OpenAI sign-in response") {
  if (!ok) throw new AuthError(message);
}
async function contact(endpoint, params) {
  const res = await fetch(issuer + endpoint, {
    method: params ? "POST" : "GET",
    body: params && new URLSearchParams(params),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = result?.error?.code ?? result?.error;
    throw Object.assign(new AuthError("OpenAI OAuth HTTP " + res.status), { code });
  }
  return result;
}

function identity(jwt, keys, client, nonce, sub) {
  const parts = jwt.split(".");
  requireAuth(parts.length === 3);
  const parse = (part) => JSON.parse(Buffer.from(part, "base64url"));
  const head = parse(parts[0]);
  const key = keys.find((k) => k.kid === head.kid && k.kty === "RSA" && (!k.use || k.use === "sig"));
  requireAuth(
    head.alg === "RS256" &&
      head.kid &&
      key &&
      verify(
        "RSA-SHA256",
        Buffer.from(parts[0] + "." + parts[1]),
        createPublicKey({ key, format: "jwk" }),
        Buffer.from(parts[2], "base64url"),
      ),
  );
  const data = parse(parts[1]);
  const aud = Array.isArray(data.aud) ? data.aud : [data.aud];
  requireAuth(
    data.iss === issuer &&
      aud.includes(client) &&
      (!data.azp || data.azp === client) &&
      (aud.length === 1 || data.azp === client) &&
      Number.isFinite(data.exp) &&
      data.exp > now() &&
      (!data.nbf || data.nbf <= now()) &&
      (!nonce || data.nonce === nonce) &&
      typeof data.sub === "string" &&
      data.sub &&
      (!sub || data.sub === sub),
  );
  return data;
}

export class ChatGPT {
  constructor(dir = path.join(os.homedir(), ".config", "quant-terminal"), remote = contact) {
    this.dir = dir;
    this.file = path.join(dir, "openai-oauth.json");
    this.remote = remote;
  }
  async read() {
    try {
      return JSON.parse(await fs.readFile(this.file, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      return {};
    }
  }
  async save(data) {
    const tmp = this.file + "." + randomUUID() + ".tmp";
    try {
      await fs.writeFile(tmp, JSON.stringify(data), { flag: "wx", mode: 0o600 });
      await fs.rename(tmp, this.file);
    } finally {
      await fs.rm(tmp, { force: true });
    }
  }
  // Serialize token rotation across both proxies and concurrent browser tabs.
  async locked(fn) {
    await fs.mkdir(this.dir, { mode: 0o700, recursive: true });
    const lock = this.file + ".lock";
    for (let i = 0; ; i++) {
      try {
        await fs.mkdir(lock, { mode: 0o700 });
        break;
      } catch (e) {
        if (e.code !== "EEXIST" || i >= 250) throw new AuthError("ChatGPT credentials locked");
        await sleep(100);
      }
    }
    try {
      return await fn(await this.read());
    } finally {
      await fs.rmdir(lock);
    }
  }
  async status() {
    const data = await this.read();
    const accounts = data.accounts || [];
    return {
      connected: !!data.tokens,
      email: data.email || "",
      registered: !!data.client,
      accounts: accounts.map((a, i) => (a.email || "ChatGPT") + " · #" + (i + 1)),
      active: accounts.findIndex((a) => a.client === data.client),
      pending: !!this.pending && this.pending.until > now(),
      error: this.error || "",
    };
  }
  start(redirect, fresh = false, index = null) {
    return this.locked(async (data) => {
      requireAuth(!data.tokens, "Sign out before reconnecting");
      if (!data.host) {
        data.host = "urn:uuid:" + randomUUID();
        await this.save(data);
      }
      const selected = index === null ? data : data.accounts?.[index];
      requireAuth(index === null || (/^\d+$/.test(index) && selected?.client), "Unknown account");
      const client = fresh ? null : selected.client;
      const p = (this.pending = {
        state: random(),
        nonce: random(),
        verifier: random(),
        redirect,
        client,
        until: now() + 600,
        host: data.host,
      });
      this.error = "";
      const params = new URLSearchParams({
        client_id: client || dynamic,
        ext_agent_host_id: data.host,
        ...(!client && { agent_name_hint: "Quant Terminal" }),
        response_type: "code",
        redirect_uri: redirect,
        resource,
        scope: "openid profile email offline_access resource.invoke " + plan,
        state: p.state,
        nonce: p.nonce,
        code_challenge_method: "S256",
        code_challenge: createHash("sha256").update(p.verifier).digest("base64url"),
      });
      return { url: issuer + "/api/accounts/authorize?" + params };
    });
  }
  async tokens(data, result, nonce) {
    const prior = data.tokens;
    const scopes = result.scope?.split(/\s+/) ?? prior?.scopes ?? [];
    requireAuth(scopes.includes(plan), "ChatGPT plan permission required");
    requireAuth(
      result.access_token &&
        result.refresh_token &&
        result.expires_in > 0 &&
        result.token_type?.toLowerCase() === "bearer",
    );
    if (nonce || result.id_token) {
      const { keys } = await this.remote("/.well-known/jwks.json");
      const claims = identity(result.id_token, keys, data.client, nonce, data.sub);
      data.sub = claims.sub;
      data.email = claims.email || data.email || claims.sub;
      const accounts = (data.accounts ??= []);
      const record = accounts.find((a) => a.client === data.client);
      if (record) Object.assign(record, { email: data.email, sub: data.sub });
      else accounts.push({ client: data.client, email: data.email, sub: data.sub });
    }
    data.tokens = {
      access: result.access_token,
      refresh: result.refresh_token,
      id: result.id_token || prior?.id,
      scopes,
      expires: now() + Number(result.expires_in),
      earliest: Number(result.earliest_refresh_at) || 0,
    };
    await this.save(data);
  }
  async callback(query) {
    const p = this.pending;
    requireAuth(
      p &&
        p.until > now() &&
        query.get("state") === p.state &&
        new Set(query.keys()).size === [...query].length,
      "Expired or invalid sign-in",
    );
    this.pending = null;
    this.busy = true;
    try {
      requireAuth(!query.has("error") && query.get("code"), "Sign-in cancelled");
      requireAuth(!query.has("iss") || query.get("iss") === issuer);
      const client = query.get("client_id") ?? p.client;
      requireAuth(client && client !== dynamic && (!p.client || p.client === client));
      await this.locked(async (saved) => {
        requireAuth(!saved.tokens && saved.host === p.host);
        const accounts = saved.accounts || [];
        const record = accounts.find((a) => a.client === client);
        requireAuth(!p.client || record || p.client === saved.client);
        const data = { host: saved.host, accounts, client, sub: record?.sub, email: record?.email };
        if (!p.client && !saved.client) await this.save(data);
        const result = await this.remote("/api/accounts/oauth/token", {
          client_id: client,
          grant_type: "authorization_code",
          code: query.get("code"),
          code_verifier: p.verifier,
          redirect_uri: p.redirect,
          resource,
        });
        await this.tokens(data, result, p.nonce);
      });
    } catch (e) {
      this.error = e instanceof AuthError ? e.message : "ChatGPT sign-in failed";
      throw e;
    } finally {
      this.busy = false;
    }
  }
  access() {
    return this.locked(async (data) => {
      const token = data.tokens;
      requireAuth(token?.scopes.includes(plan), "Sign in with ChatGPT");
      if (now() >= Math.max(token.expires - 120, token.earliest)) {
        try {
          const result = await this.remote("/api/accounts/oauth/token", {
            grant_type: "refresh_token",
            client_id: data.client,
            refresh_token: token.refresh,
            resource,
          });
          await this.tokens(data, result);
        } catch (e) {
          if (
            [
              "invalid_grant",
              "invalid_refresh_token",
              "token_expired",
              "refresh_token_expired",
              "refresh_token_invalidated",
              "refresh_token_reused",
            ].includes(e.code)
          ) {
            delete data.tokens;
            await this.save(data);
            throw new AuthError("Sign in with ChatGPT again");
          }
          throw e;
        }
      }
      return data.tokens.access;
    });
  }
  logout() {
    this.pending = null;
    this.error = "";
    return this.locked(async (data) => {
      if (!data.tokens) return { revoked: true };
      let revoked = false;
      for (let i = 0; i < 2; i++) {
        try {
          await this.remote("/api/accounts/oauth/revoke", {
            client_id: data.client,
            token: data.tokens.refresh,
            token_type_hint: "refresh_token",
          });
          revoked = true;
          break;
        } catch {
          if (!i) await sleep(500);
        }
      }
      delete data.tokens;
      await this.save(data);
      return { revoked };
    });
  }
}

export function authFailure(error) {
  return error instanceof AuthError ? error.message : "ChatGPT connection or credential storage error";
}

export async function chatGPTAuth(auth, req, res, url) {
  const send = (status, data) =>
    res
      .writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      })
      .end(JSON.stringify(data));
  if (url.pathname === "/auth/callback" && req.method === "GET") {
    let ok = true;
    try {
      await auth.callback(url.searchParams);
    } catch {
      ok = false;
    }
    const nonce = random();
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'none'; frame-ancestors 'none'; script-src 'nonce-" + nonce + "'",
    });
    return res.end(
      "<title>Quant Terminal</title><p>Quant Terminal · " +
        (ok ? "Signed in. Вход выполнен." : "Sign-in failed. Вход не выполнен.") +
        "</p><p>Return to the terminal. Вернитесь в терминал.</p>" +
        '<script nonce="' +
        nonce +
        '">history.replaceState(null,"",location.pathname);window.close()</script>',
    );
  }
  if (!localRequest(req)) return send(403, {});
  try {
    if (req.method === "GET" && url.pathname === "/__chatgpt/status")
      return send(200, { ...(await auth.status()), busy: !!auth.busy });
    if (req.method === "POST") {
      if (url.pathname === "/__chatgpt/cancel") {
        auth.pending = null;
        return send(200, {});
      }
      if (url.pathname === "/__chatgpt/start")
        return send(
          200,
          await auth.start(
            url.origin + "/auth/callback",
            url.search === "?new=1",
            url.searchParams.get("account"),
          ),
        );
      if (url.pathname === "/__chatgpt/logout") return send(200, await auth.logout());
    }
    return send(404, {});
  } catch (e) {
    return send(400, { error: authFailure(e) });
  }
}
