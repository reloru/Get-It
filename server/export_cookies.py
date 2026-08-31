#!/usr/bin/env python3
"""
Take the cookies out of a Firefox profile and hand them to Get It.

The point of the remote browser is that you sign in as yourself, in a real
browser, and the session that produces is a genuine one. This is the part
that moves it: Firefox keeps its cookies in a plain SQLite file, including
the httpOnly ones no page script can read — which is the whole reason a
browser had to be involved at all.

    export-cookies --site facebook.com --to https://box.ts.net --token TOK
    export-cookies --site facebook.com --print      # just show them

Chromium is deliberately not supported: it encrypts its cookie store against
the OS keyring, so reading it off a headless box is a fight for no gain.
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import shutil
import sqlite3
import sys
import tempfile
import time
import urllib.error
import urllib.request

# Spelled out rather than relying on "~": this normally runs under sudo, so
# expanduser gives /root while the browser's profile is in the login user's
# home. Snap keeps its own tree under ~/snap, which is where Ubuntu's Firefox
# actually writes.
DEFAULT_PROFILE_GLOBS = (
    "/home/*/snap/firefox/common/.mozilla/firefox/*.default*",
    "/home/*/.mozilla/firefox/*.default*",
    "/root/snap/firefox/common/.mozilla/firefox/*.default*",
    "/root/.mozilla/firefox/*.default*",
    # Earlier layouts, so an install made before this still exports.
    "/home/*/.remote-browser",
    "/home/*/.remote-browser/*.default*",
    "/var/lib/remote-browser/profile",
    "/var/lib/remote-browser/profile/*.default*",
    os.path.expanduser("~/.mozilla/firefox/*.default*"),
    os.path.expanduser("~/snap/firefox/common/.mozilla/firefox/*.default*"),
)

# Which cookie domains matter for a given site. Meta splits its session
# across more than one host, and a cookies.txt missing any of them is a
# cookies.txt that does not authenticate.
SITE_DOMAINS = {
    "facebook.com": (".facebook.com", "facebook.com", ".fb.watch", ".fbcdn.net"),
    "instagram.com": (".instagram.com", "instagram.com", ".cdninstagram.com"),
    "youtube.com": (".youtube.com", "youtube.com", ".google.com", ".googlevideo.com"),
    "reddit.com": (".reddit.com", "reddit.com"),
}


def find_cookie_db(explicit: str | None) -> str:
    if explicit:
        if os.path.isdir(explicit):
            candidate = os.path.join(explicit, "cookies.sqlite")
            if os.path.exists(candidate):
                return candidate
        elif os.path.exists(explicit):
            return explicit
        raise SystemExit(f"No cookies.sqlite at {explicit}")

    for pattern in DEFAULT_PROFILE_GLOBS:
        for path in sorted(glob.glob(pattern)):
            candidate = os.path.join(path, "cookies.sqlite") if os.path.isdir(path) else path
            if os.path.exists(candidate):
                return candidate
    raise SystemExit(
        "Could not find a Firefox cookies.sqlite. Pass --profile with the profile directory."
    )


def read_cookies(db_path: str, domains: tuple[str, ...] | None) -> list[tuple]:
    # Firefox holds the database open with WAL; copying it avoids "database is
    # locked" without asking anyone to quit the browser mid-login.
    with tempfile.TemporaryDirectory() as tmp:
        copy = os.path.join(tmp, "cookies.sqlite")
        shutil.copy2(db_path, copy)
        for suffix in ("-wal", "-shm"):
            side = db_path + suffix
            if os.path.exists(side):
                shutil.copy2(side, copy + suffix)

        connection = sqlite3.connect(copy)
        try:
            rows = connection.execute(
                "SELECT host, path, isSecure, expiry, name, value, isHttpOnly FROM moz_cookies"
            ).fetchall()
        finally:
            connection.close()

    if not domains:
        return rows
    keep = []
    for row in rows:
        host = (row[0] or "").lower()
        if any(host == d or host.endswith(d) or ("." + host).endswith(d) for d in domains):
            keep.append(row)
    return keep


def to_netscape(rows: list[tuple]) -> str:
    lines = ["# Netscape HTTP Cookie File"]
    fallback = int(time.time()) + 60 * 60 * 24 * 365
    for host, path, secure, expiry, name, value, _http_only in rows:
        host = host or ""
        lines.append(
            "\t".join([
                host,
                "TRUE" if host.startswith(".") else "FALSE",
                path or "/",
                "TRUE" if secure else "FALSE",
                # A session cookie has no expiry; 0 would read as long expired.
                str(int(expiry) if expiry and int(expiry) > 0 else fallback),
                name or "",
                value or "",
            ])
        )
    return "\n".join(lines) + "\n"


def send(base: str, token: str, site: str, body: str) -> None:
    request = urllib.request.Request(
        base.rstrip("/") + "/api/cookies",
        data=json.dumps({"site": site, "cookies": body}).encode("utf-8"),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            answer = json.load(response)
    except urllib.error.HTTPError as err:
        raise SystemExit(f"Get It rejected the cookies: HTTP {err.code} {err.read()[:300]!r}")
    except urllib.error.URLError as err:
        raise SystemExit(f"Could not reach Get It at {base}: {err.reason}")
    if not answer.get("ok"):
        raise SystemExit(f"Get It rejected the cookies: {answer}")
    print(f"Sent {answer.get('cookies')} cookies for {answer.get('site')}.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Export Firefox cookies into Get It.")
    parser.add_argument("--site", default="generic",
                        help="Which site these are for (facebook.com, instagram.com, generic...)")
    parser.add_argument("--profile", help="Firefox profile directory or cookies.sqlite path")
    parser.add_argument("--to", help="Get It base URL, e.g. https://getit.tailXXXX.ts.net")
    parser.add_argument("--token", help="Get It access token")
    parser.add_argument("--print", dest="show", action="store_true",
                        help="Print the cookies.txt instead of sending it")
    parser.add_argument("--all-domains", action="store_true",
                        help="Export every cookie, not just the ones for --site")
    args = parser.parse_args()

    db_path = find_cookie_db(args.profile)
    domains = None if args.all_domains else SITE_DOMAINS.get(args.site)
    rows = read_cookies(db_path, domains)

    if not rows:
        raise SystemExit(
            f"No cookies for {args.site} in {db_path}. Sign in to it in the remote browser first."
        )

    body = to_netscape(rows)
    if args.show or not args.to:
        sys.stdout.write(body)
        if not args.to:
            print(f"\n# {len(rows)} cookies from {db_path}", file=sys.stderr)
            print("# Add --to and --token to send them straight to Get It.", file=sys.stderr)
        return

    if not args.token:
        raise SystemExit("--to needs --token as well.")
    send(args.to, args.token, args.site, body)


if __name__ == "__main__":
    main()
