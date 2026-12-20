#!/usr/bin/env python3
"""Attach ops-secerca.work to the secerca-ops Pages project.

Token is read from CLOUDFLARE_API_TOKEN or ~/.cloudflare-token. Never printed.

Steps:
  python3 scripts/setup-domain.py whoami    # verify token + list permissions effect
  python3 scripts/setup-domain.py zone      # create/find zone, print NS to set at Namecheap
  python3 scripts/setup-domain.py wait      # poll until zone is active
  python3 scripts/setup-domain.py attach    # attach custom domain to Pages project
  python3 scripts/setup-domain.py status    # zone status + nameservers + pages domains
"""
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.request

API = "https://api.cloudflare.com/client/v4"
DOMAIN = "ops-secerca.work"
PROJECT = "secerca-ops"
ACCOUNT_ID = "2119974bdc3fadc6001bd17a733e0200"
TOKEN_FILE = pathlib.Path.home() / ".cloudflare-token"


def token():
    tok = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    if not tok and TOKEN_FILE.exists():
        tok = TOKEN_FILE.read_text().strip()
    if not tok:
        sys.exit("No token: set CLOUDFLARE_API_TOKEN or write it to ~/.cloudflare-token")
    return tok


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method)
    req.add_header("Authorization", "Bearer " + token())
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=45) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        try:
            payload = json.loads(raw)
        except Exception:
            payload = {"raw": raw[:400]}
        return {"success": False, "http": e.code, "errors": payload.get("errors"), "result": payload.get("result")}
    except Exception as e:  # noqa: BLE001
        return {"success": False, "errors": [{"message": str(e)}]}


def show_errors(res):
    errs = res.get("errors") or []
    print("HTTP", res.get("http", ""), "ERRORS:", json.dumps(errs, indent=2)[:800])


def find_zone():
    res = call("GET", f"/zones?name={DOMAIN}&account.id={ACCOUNT_ID}")
    if not res.get("success"):
        show_errors(res)
        return None
    zones = res.get("result") or []
    return zones[0] if zones else None


def cmd_whoami():
    v = call("GET", "/user/tokens/verify")
    print("token verify:", "OK" if v.get("success") else "FAILED", v.get("result", {}).get("status", ""))
    if not v.get("success"):
        show_errors(v)
        return
    a = call("GET", f"/accounts/{ACCOUNT_ID}")
    print("account:", (a.get("result") or {}).get("name") if a.get("success") else "unreadable (Account Settings: Read?)")
    z = call("GET", "/zones?per_page=50")
    if z.get("success"):
        print(f"zones visible: {len(z.get('result') or [])}")
    else:
        print("zones list: DENIED", (z.get("errors") or [{}])[0].get("message", "")[:120])


def cmd_zone():
    z = find_zone()
    if z:
        print("zone exists:", z.get("name"), "| status:", z.get("status"), "| id:", z.get("id"))
    else:
        res = call("POST", "/zones", {"name": DOMAIN, "account": {"id": ACCOUNT_ID}, "type": "full", "jump_start": False})
        if not res.get("success"):
            print("zone create FAILED")
            show_errors(res)
            print("Hint: token needs Zone:Edit over 'All zones from account'.")
            return
        z = res.get("result")
        print("zone created:", z.get("name"), "| status:", z.get("status"))
    ns = z.get("name_servers") or []
    print("\nNAME SERVERS to set at Namecheap (Custom DNS):")
    for n in ns:
        print("   ", n)
    if not ns:
        print("    (not returned yet — run `status` in a minute)")


def cmd_status():
    z = find_zone()
    if not z:
        print("zone not found in account", ACCOUNT_ID)
        return
    print("zone:", z.get("name"), "| status:", z.get("status"), "| id:", z.get("id"))
    print("nameservers:", z.get("name_servers"))
    print("original NS:", z.get("original_name_servers"))
    d = call("GET", f"/accounts/{ACCOUNT_ID}/pages/projects/{PROJECT}/domains")
    if d.get("success"):
        rows = d.get("result") or []
        print("pages domains:", [(r.get("name"), r.get("status"), r.get("certificate_status")) for r in rows])
    else:
        print("pages domains: DENIED", (d.get("errors") or [{}])[0].get("message", "")[:160])


def cmd_wait():
    for i in range(120):
        z = find_zone()
        st = (z or {}).get("status")
        print(f"[{i}] zone status: {st}  ns={ (z or {}).get('name_servers') }", flush=True)
        if st == "active":
            print("ZONE ACTIVE")
            return
        time.sleep(15)
    print("timed out waiting for active zone")


def cmd_attach():
    d = call("GET", f"/accounts/{ACCOUNT_ID}/pages/projects/{PROJECT}/domains")
    existing = [r.get("name") for r in (d.get("result") or [])] if d.get("success") else []
    if DOMAIN in existing:
        print("already attached:", DOMAIN)
    else:
        res = call("POST", f"/accounts/{ACCOUNT_ID}/pages/projects/{PROJECT}/domains", {"name": DOMAIN})
        if res.get("success"):
            print("attached:", (res.get("result") or {}).get("name"), "| status:", (res.get("result") or {}).get("status"))
        else:
            print("attach FAILED")
            show_errors(res)
    for i in range(40):
        d = call("GET", f"/accounts/{ACCOUNT_ID}/pages/projects/{PROJECT}/domains")
        rows = [(r.get("name"), r.get("status"), r.get("certificate_status")) for r in (d.get("result") or [])]
        print(i, rows, flush=True)
        if any(n == DOMAIN and s == "active" for n, s, _ in rows):
            print("CUSTOM DOMAIN ACTIVE")
            return
        time.sleep(15)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    globals().get("cmd_" + cmd, lambda: sys.exit(f"unknown cmd {cmd}"))()
