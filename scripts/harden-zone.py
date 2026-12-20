#!/usr/bin/env python3
"""Apply the security profile for ops-secerca.work on the Cloudflare Free plan.

Every step reports its own result, so an unavailable- on-this-plan feature is
visible rather than assumed. Nothing is claimed as applied unless the API said so.

  python3 scripts/harden-zone.py plan        # print the target profile, no token needed
  python3 scripts/harden-zone.py apply       # apply everything, print a report
  python3 scripts/harden-zone.py verify      # read back current settings

Token from CLOUDFLARE_API_TOKEN or ~/.cloudflare-token. Never printed.
"""
import json
import os
import pathlib
import sys
import urllib.error
import urllib.request

API = "https://api.cloudflare.com/client/v4"
DOMAIN = "ops-secerca.work"
ACCOUNT_ID = "2119974bdc3fadc6001bd17a733e0200"
TOKEN_FILE = pathlib.Path.home() / ".cloudflare-token"

# setting -> (target value, why)
SETTINGS = {
    "always_use_https": ("on", "HTTP ditolak, semua ke HTTPS"),
    "automatic_https_rewrites": ("on", "subresource http:// dinaikkan ke https://"),
    "ssl": ("strict", "Full (Strict): sertifikat origin Pages divalidasi"),
    "min_tls_version": ("1.2", "tolak TLS 1.0/1.1 yang usang"),
    "tls_1_3": ("on", "TLS 1.3"),
    "security_level": ("medium", "challenge trafik yang jelas mencurigakan"),
    "browser_check": ("on", "blokir request tanpa ciri browser"),
    "brotli": ("on", "kompresi"),
    "http3": ("on", "QUIC"),
    "0rtt": ("off", "0-RTT rentan replay untuk request non-idempoten"),
    "rocket_loader": ("off", "jangan suntik JS ke aplikasi yang punya CSP ketat"),
    "email_obfuscation": ("off", "jangan ubah HTML halaman"),
}


def token():
    tok = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    if not tok and TOKEN_FILE.exists():
        tok = TOKEN_FILE.read_text().strip()
    if not tok:
        sys.exit("No token: set CLOUDFLARE_API_TOKEN or ~/.cloudflare-token")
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
            p = json.loads(raw)
        except Exception:  # noqa: BLE001
            p = {"errors": [{"message": raw[:200]}]}
        return {"success": False, "http": e.code, "errors": p.get("errors"), "result": p.get("result")}
    except Exception as e:  # noqa: BLE001
        return {"success": False, "errors": [{"message": str(e)}]}


def zone_id():
    res = call("GET", f"/zones?name={DOMAIN}&account.id={ACCOUNT_ID}")
    if not res.get("success"):
        sys.exit(f"zone lookup failed: {res.get('errors')}")
    zones = res.get("result") or []
    if not zones:
        sys.exit(f"zone {DOMAIN} not found in account — add the site first (setup-domain.py zone)")
    return zones[0]["id"]


def msg(res):
    errs = res.get("errors") or []
    if not errs:
        return ""
    e = errs[0]
    return str(e.get("message", ""))[:150]


def cmd_plan():
    print(f"Target profile for {DOMAIN} (Cloudflare Free)\n")
    for k, (v, why) in SETTINGS.items():
        print(f"  {k:26} = {v:8} {why}")
    print("\n  HSTS              = on (max-age 6 bulan, includeSubDomains, preload off)")
    print("  Bot Fight Mode    = on")
    print("  WAF managed rules = Cloudflare Free Managed Ruleset")
    print("  DNSSEC            = on, lalu DS dicatat di Namecheap")
    print("\nTidak diaktifkan:")
    print("  - HSTS preload    : mengunci permanen, butuh kepastian semua subdomain HTTPS")
    print("  - Under Attack    : terlalu agresif untuk operasional harian")
    print("  - Rocket Loader   : merusak app ber-CSP ketat")


def cmd_apply():
    zid = zone_id()
    print(f"zone id: {zid}\n")
    ok, fail = [], []

    for setting, (value, _why) in SETTINGS.items():
        res = call("PATCH", f"/zones/{zid}/settings/{setting}", {"value": value})
        line = f"{setting:26} -> {value}"
        if res.get("success"):
            ok.append(setting)
            print(f"  OK   {line}")
        else:
            fail.append((setting, msg(res)))
            print(f"  FAIL {line}  ({msg(res)})")

    # HSTS — only meaningful once HTTPS serves correctly
    hsts = {
        "strict_transport_security": {
            "enabled": True,
            "max_age": 15552000,
            "include_subdomains": True,
            "preload": False,
            "nosniff": True,
        }
    }
    res = call("PATCH", f"/zones/{zid}/settings/security_header", {"value": hsts})
    if res.get("success"):
        ok.append("security_header")
        print("  OK   HSTS                    -> 6 bulan, includeSubDomains, preload off")
    else:
        fail.append(("security_header", msg(res)))
        print(f"  FAIL HSTS                    ({msg(res)})")

    # Bot Fight Mode
    res = call("PATCH", f"/zones/{zid}/bot_management", {"fight_mode": True})
    if res.get("success"):
        ok.append("bot_fight_mode")
        print("  OK   Bot Fight Mode          -> on")
    else:
        fail.append(("bot_fight_mode", msg(res)))
        print(f"  FAIL Bot Fight Mode          ({msg(res)})")

    # Free managed ruleset
    res = call("GET", f"/zones/{zid}/rulesets/phases/http_request_firewall_managed/entrypoint")
    if res.get("success"):
        existing = res.get("result") or {}
        rules = existing.get("rules") or []
        has_free = any("cloudflareManagedRuleset" in json.dumps(r) or "free" in json.dumps(r).lower() for r in rules)
        if has_free:
            ok.append("waf_managed")
            print("  OK   WAF managed rules        -> sudah aktif")
        else:
            new_rule = {
                "action": "execute",
                "action_parameters": {"id": "efb7b8c949ac4650a09736fc376e9aee"},
                "expression": "true",
                "description": "Cloudflare Free Managed Ruleset",
                "enabled": True,
            }
            res2 = call(
                "PUT",
                f"/zones/{zid}/rulesets/phases/http_request_firewall_managed/entrypoint",
                {"rules": rules + [new_rule]},
            )
            if res2.get("success"):
                ok.append("waf_managed")
                print("  OK   WAF managed rules        -> Cloudflare Free Managed Ruleset dipasang")
            else:
                fail.append(("waf_managed", msg(res2)))
                print(f"  FAIL WAF managed rules        ({msg(res2)})")
    else:
        fail.append(("waf_managed", msg(res)))
        print(f"  FAIL WAF managed rules        ({msg(res)})")

    # DNSSEC
    res = call("POST", f"/zones/{zid}/dnssec", {"status": "active"})
    if res.get("success"):
        ok.append("dnssec")
        print("  OK   DNSSEC                  -> aktif")
        ds = (res.get("result") or {}).get("ds")
        if ds:
            print(f"       DS untuk Namecheap: {ds}")
    else:
        fail.append(("dnssec", msg(res)))
        print(f"  FAIL DNSSEC                  ({msg(res)})")

    print(f"\nringkas: {len(ok)} diterapkan, {len(fail)} tidak tersedia/gagal")
    for name, reason in fail:
        print(f"  - {name}: {reason}")
    return 1 if fail else 0


def cmd_verify():
    zid = zone_id()
    z = (call("GET", f"/zones/{zid}").get("result") or {})
    print("zone:", z.get("name"), "| status:", z.get("status"))
    print("nameservers:", z.get("name_servers"))
    for setting in SETTINGS:
        r = call("GET", f"/zones/{zid}/settings/{setting}")
        v = (r.get("result") or {}).get("value") if r.get("success") else f"ERR {msg(r)}"
        print(f"  {setting:26} = {v}")
    r = call("GET", f"/zones/{zid}/settings/security_header")
    print(f"  {'security_header':26} = {json.dumps((r.get('result') or {}).get('value'))[:160]}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "plan"
    sys.exit(globals().get("cmd_" + cmd, lambda: sys.exit(f"unknown cmd {cmd}"))() or 0)
