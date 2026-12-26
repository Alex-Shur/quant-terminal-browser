"""Local Sign in with ChatGPT. Credential format and file lock shared with scripts/chatgpt.js."""
import base64
import hashlib
import http.client
import json
import os
import secrets
import tempfile
import threading
import time
import uuid
from contextlib import closing, contextmanager
from pathlib import Path
from urllib.parse import urlencode

ISSUER = "https://auth.openai.com"
RESOURCE = "https://api.openai.com/v1"
PLAN = "chatgpt.tokens.use.direct"
DYNAMIC = "dynamic_agent_client"


class AuthError(Exception):
    def __init__(self, message, code=None):
        super().__init__(message)
        self.code = code


def check(ok, message="Invalid OpenAI sign-in response"):
    if not ok:
        raise AuthError(message)


def contact(endpoint, params=None):
    with closing(http.client.HTTPSConnection("auth.openai.com", timeout=20)) as conn:
        if params:
            conn.request("POST", endpoint, urlencode(params), {"Content-Type": "application/x-www-form-urlencoded"})
        else:
            conn.request("GET", endpoint)
        with conn.getresponse() as res:
            raw = res.read(1024 * 1024)
            try:
                data = json.loads(raw) if raw else {}
            except ValueError:
                data = {}
            if res.status != 200:
                error = data.get("error")
                raise AuthError(f"OpenAI OAuth HTTP {res.status}",
                                error.get("code") if isinstance(error, dict) else error)
            return data


def decode(part):
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def identity(jwt, keys, client, nonce, sub):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding, rsa
    from cryptography.exceptions import InvalidSignature
    header, payload, signature = jwt.split(".")
    head = json.loads(decode(header))
    check(head.get("alg") == "RS256" and head.get("kid"))
    key = next((k for k in keys if k.get("kid") == head["kid"] and k.get("kty") == "RSA"
                and k.get("use", "sig") == "sig"), None)
    check(key)
    public = rsa.RSAPublicNumbers(int.from_bytes(decode(key["e"]), "big"),
                                  int.from_bytes(decode(key["n"]), "big")).public_key()
    try:
        public.verify(decode(signature), (header + "." + payload).encode(), padding.PKCS1v15(), hashes.SHA256())
    except InvalidSignature:
        raise AuthError("Invalid OpenAI signature") from None
    data = json.loads(decode(payload))
    aud = data["aud"] if isinstance(data["aud"], list) else [data["aud"]]
    check(data["iss"] == ISSUER and client in aud and data.get("azp", client) == client
          and (len(aud) == 1 or data.get("azp") == client) and data["exp"] > time.time()
          and data.get("nbf", 0) <= time.time() and (not nonce or data.get("nonce") == nonce)
          and isinstance(data["sub"], str) and data["sub"] and (not sub or data["sub"] == sub))
    return data


class ChatGPT:
    def __init__(self, directory=None, remote=contact):
        self.dir = directory or Path.home() / ".config" / "quant-terminal"
        self.file = self.dir / "openai-oauth.json"
        self.remote = remote
        self.pending = None
        self.busy = False
        self.error = ""
        self.guard = threading.Lock()

    def read(self):
        try:
            return json.loads(self.file.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {}

    def save(self, data):
        fd, tmp = tempfile.mkstemp(dir=self.dir)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as out:
                json.dump(data, out)
            os.replace(tmp, self.file)
        finally:
            Path(tmp).unlink(missing_ok=True)

    @contextmanager
    def locked(self):
        self.dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        lock = self.dir / "openai-oauth.json.lock"
        for _ in range(250):
            try:
                lock.mkdir(mode=0o700)
                break
            except FileExistsError:
                time.sleep(.1)
        else:
            raise AuthError("ChatGPT credentials locked")
        try:
            yield self.read()
        finally:
            lock.rmdir()

    def status(self):
        data = self.read()
        p = self.pending
        accounts = data.get("accounts", [])
        return dict(connected=bool(data.get("tokens")), email=data.get("email", ""),
                    accounts=[f"{a.get('email') or 'ChatGPT'} · #{i+1}" for i, a in enumerate(accounts)],
                    active=next((i for i, a in enumerate(accounts) if a["client"] == data.get("client")), -1),
                    registered=bool(data.get("client")), busy=self.busy,
                    pending=bool(p and p["until"] > time.time()), error=self.error)

    def start(self, redirect, fresh=False, index=None):
        try:
            from cryptography.hazmat.primitives.asymmetric import rsa  # noqa: F401
        except ImportError:
            raise AuthError("ChatGPT OAuth requires cryptography. Restart the proxy with uv run --project proxy proxy/proxy.py to install it automatically.")
        with self.locked() as data:
            check(not data.get("tokens"), "Sign out before reconnecting")
            if not data.get("host"):
                data["host"] = uuid.uuid4().urn
                self.save(data)
            client = None if fresh else data.get("client")
            if index is not None:
                check(index.isdecimal() and int(index) < len(data.get("accounts", [])), "Unknown account")
                client = data["accounts"][int(index)]["client"]
            p = dict(state=secrets.token_urlsafe(32), nonce=secrets.token_urlsafe(32),
                     verifier=secrets.token_urlsafe(32), redirect=redirect, client=client,
                     until=time.time() + 600, host=data["host"])
            with self.guard:
                self.pending = p
                self.error = ""
            digest = hashlib.sha256(p["verifier"].encode()).digest()
            params = dict(client_id=client or DYNAMIC, ext_agent_host_id=data["host"],
                          response_type="code", redirect_uri=redirect, resource=RESOURCE,
                          scope="openid profile email offline_access resource.invoke " + PLAN,
                          state=p["state"], nonce=p["nonce"], code_challenge_method="S256",
                          code_challenge=base64.urlsafe_b64encode(digest).decode().rstrip("="))
            if not client:
                params["agent_name_hint"] = "Quant Terminal"
            return {"url": ISSUER + "/api/accounts/authorize?" + urlencode(params)}

    def tokens(self, data, result, nonce=None):
        prior = data.get("tokens", {})
        scopes = result["scope"].split() if "scope" in result else prior.get("scopes", [])
        check(PLAN in scopes, "ChatGPT plan permission required")
        check(result["access_token"] and result["refresh_token"] and int(result["expires_in"]) > 0
              and result["token_type"].lower() == "bearer")
        if nonce or result.get("id_token"):
            keys = self.remote("/.well-known/jwks.json")["keys"]
            claims = identity(result["id_token"], keys, data["client"], nonce, data.get("sub"))
            data["sub"] = claims["sub"]
            data["email"] = claims.get("email") or data.get("email") or claims["sub"]
            accounts = data.setdefault("accounts", [])
            record = next((a for a in accounts if a["client"] == data["client"]), None)
            if record is None:
                record = {"client": data["client"]}
                accounts.append(record)
            record.update(email=data["email"], sub=data["sub"])
        data["tokens"] = dict(access=result["access_token"], refresh=result["refresh_token"],
                              id=result.get("id_token") or prior.get("id"), scopes=scopes,
                              expires=int(time.time()) + int(result["expires_in"]),
                              earliest=int(result.get("earliest_refresh_at") or 0))
        self.save(data)

    def callback(self, query):
        with self.guard:
            p = self.pending
            check(p and p["until"] > time.time() and query.get("state") == p["state"], "Expired or invalid sign-in")
            self.pending = None
            self.busy = True
        try:
            check("error" not in query and query.get("code"), "Sign-in cancelled")
            check(query.get("iss", ISSUER) == ISSUER)
            client = query.get("client_id", p["client"])
            check(client and client != DYNAMIC and (not p["client"] or client == p["client"]))
            with self.locked() as saved:
                check(not saved.get("tokens") and saved["host"] == p["host"])
                accounts = saved.get("accounts", [])
                record = next((a for a in accounts if a["client"] == client), {})
                check(not p["client"] or record or p["client"] == saved.get("client"))
                data = dict(host=saved["host"], accounts=accounts, client=client,
                            sub=record.get("sub"), email=record.get("email"))
                if not p["client"] and not saved.get("client"):
                    self.save(data)
                result = self.remote("/api/accounts/oauth/token", dict(
                    client_id=client, grant_type="authorization_code", code=query["code"],
                    code_verifier=p["verifier"], redirect_uri=p["redirect"], resource=RESOURCE))
                self.tokens(data, result, p["nonce"])
        except Exception as exc:
            self.error = str(exc) if isinstance(exc, AuthError) else "ChatGPT sign-in failed"
            raise
        finally:
            self.busy = False

    def access(self):
        with self.locked() as data:
            token = data.get("tokens")
            check(token and PLAN in token["scopes"], "Sign in with ChatGPT")
            if time.time() >= max(token["expires"] - 120, token["earliest"]):
                try:
                    result = self.remote("/api/accounts/oauth/token", dict(
                        grant_type="refresh_token", client_id=data["client"],
                        refresh_token=token["refresh"], resource=RESOURCE))
                    self.tokens(data, result)
                except AuthError as exc:
                    if exc.code in ("invalid_grant", "invalid_refresh_token", "token_expired",
                                    "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"):
                        del data["tokens"]
                        self.save(data)
                        raise AuthError("Sign in with ChatGPT again") from None
                    raise
            return data["tokens"]["access"]

    def logout(self):
        with self.guard:
            self.pending = None
            self.error = ""
        with self.locked() as data:
            if not data.get("tokens"):
                return {"revoked": True}
            revoked = False
            for attempt in range(2):
                try:
                    self.remote("/api/accounts/oauth/revoke", dict(client_id=data["client"],
                                token=data["tokens"]["refresh"], token_type_hint="refresh_token"))
                    revoked = True
                    break
                except (AuthError, OSError, http.client.HTTPException):
                    if not attempt:
                        time.sleep(.5)
            del data["tokens"]
            self.save(data)
            return {"revoked": revoked}
