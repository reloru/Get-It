"""
Sign in to Instagram or Facebook on the box, and keep the cookies.

Why this exists: Instagram's `sessionid` and Facebook's `xs` are httpOnly.
Nothing running inside a page can read them — not a bookmarklet, and not
the Shortcuts "Run JavaScript on Web Page" action. On a phone-only setup
there is no browser profile to copy a cookies.txt out of either. So the
box runs the browser instead, signs in once, and stores what falls out.

The password is held in memory for the duration of one sign-in and is never
written anywhere. Only cookies are persisted.

Selectors on these two sites change without notice. Every lookup below
tries several and fails with a readable message rather than a stack trace,
because the recovery is always the same: use the cookies.txt page instead.
"""

from __future__ import annotations

import os
import time

# A recent iPhone Safari string. The login pages serve a simpler flow to
# mobile, and it matches what a phone-only account normally signs in from.
MOBILE_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1"
)

# Facebook gets a desktop identity. An iPhone UA is redirected to
# m.facebook.com, whose login page carries two submit buttons and a layout
# that shifts; the desktop form is a single stable #email / #pass /
# button[name=login]. Instagram is left on mobile, where it already works.
DESKTOP_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36"
)


class LoginFailed(Exception):
    pass


class ChallengeRequired(Exception):
    pass


def _first(page, selectors: list[str], timeout: int = 8000):
    """Return the first selector that actually appears, or None."""
    deadline = time.time() + timeout / 1000
    while time.time() < deadline:
        for selector in selectors:
            try:
                element = page.locator(selector).first
                if element.count() > 0 and element.is_visible():
                    return element
            except Exception:  # noqa: BLE001 - locator errors are just "not yet"
                continue
        page.wait_for_timeout(250)
    return None


def _dismiss_banners(page) -> None:
    for text in ("Allow all cookies", "Accept all", "Only allow essential cookies",
                 "Decline optional cookies"):
        try:
            button = page.get_by_role("button", name=text)
            if button.count() > 0 and button.first.is_visible():
                button.first.click(timeout=3000)
                page.wait_for_timeout(700)
                return
        except Exception:  # noqa: BLE001
            continue


def sign_in(site: str, username: str, password: str, code: str | None = None,
            on_status=None, ask_for_code=None) -> list[dict]:
    """Sign in and return cookies in Playwright's dict shape.

    `on_status(text)` reports progress, so a caller can show "waiting for you
    to approve on your phone" rather than appearing hung.

    `ask_for_code(prompt)` blocks until a code is supplied, and is the whole
    reason this can handle SMS at all: a texted code is bound to the login
    attempt that asked for it. Collecting it in a later, separate attempt
    cannot work, so the browser has to stay on the challenge page and wait.
    """
    say = on_status or (lambda _text: None)
    ask = ask_for_code or (lambda _prompt: None)
    # The domain or a subdomain of it. Bare endswith would send
    # notinstagram.com through the Instagram flow.
    def under(*domains: str) -> bool:
        return any(site == d or site.endswith("." + d) for d in domains)

    if under("instagram.com"):
        return _run(_instagram, username, password, code, say, ask)
    if under("facebook.com", "fb.watch"):
        return _run(_facebook, username, password, code, say, ask, mobile=False)
    raise LoginFailed(f"No browser sign-in for {site}. Use the cookies.txt page.")


# Meta's device-approval checkpoint. The password was accepted; it now wants
# a tap in the app on a phone that is already signed in. The page sits on
# "waiting for approval" and swaps in a session the moment you tap, so the
# only correct behaviour is to keep the browser open and watch for it.
APPROVAL_MARKERS = (
    "check your notifications",
    "waiting for approval",
    "approve the login",
    "approve from the other device",
    "we sent a notification",
)

APPROVAL_WAIT_SECONDS = 300


def _trigger_code_send(page, say) -> None:
    """Get the challenge to actually dispatch a code.

    A texted or emailed code is only sent once something on the page asks for
    it. Nothing arrives while the page merely sits there, which is why an
    earlier attempt produced no SMS at all.
    """
    for selector in (
        "input[value*='Text' i]",
        "div[role='button']:has-text('Text message')",
        "div[role='button']:has-text('Send code')",
        "button:has-text('Send code')",
        "button:has-text('Continue')",
        "div[role='button']:has-text('Continue')",
        "button[name='submit[Continue]']",
        "button[type='submit']",
    ):
        try:
            element = page.locator(selector).first
            if element.count() > 0 and element.is_visible():
                element.click(timeout=4000)
                say("Asked Facebook to send the code.")
                page.wait_for_timeout(4000)
                return
        except Exception:  # noqa: BLE001
            continue


def _collect_code(page, code: str | None, ask, say, prompt: str) -> str | None:
    """The supplied code, or one asked for while the page stays open."""
    if code:
        return code
    say(prompt)
    supplied = ask(prompt)
    if not supplied:
        raise ChallengeRequired(
            "No code was entered in time. Start the sign-in again when you have it."
        )
    return supplied


def _session_cookie(page, name: str) -> bool:
    try:
        return any(c["name"] == name and c.get("value") for c in page.context.cookies())
    except Exception:  # noqa: BLE001
        return False


def _body_text(page) -> str:
    try:
        return (page.locator("body").inner_text(timeout=4000) or "").lower()
    except Exception:  # noqa: BLE001
        return ""


def _await_approval(page, cookie_name: str, say) -> bool:
    """Sit on the checkpoint until the tap happens. True if a session appeared."""
    body = _body_text(page)
    if not any(marker in body for marker in APPROVAL_MARKERS):
        return False

    say(
        "Instagram sent a login request to your phone. Open the Instagram app and approve it "
        "— this page keeps waiting. If no notification arrived, look under "
        "Settings → Accounts Centre → Password and security → Where you're logged in, "
        "or just open the app and watch for the prompt."
    )

    deadline = time.time() + APPROVAL_WAIT_SECONDS
    while time.time() < deadline:
        if _session_cookie(page, cookie_name):
            say("Approved. Saving the session.")
            return True
        page.wait_for_timeout(3000)
        try:
            # The page swaps itself out on approval; nudge it if it stalls.
            if "approve" not in _body_text(page) and _session_cookie(page, cookie_name):
                return True
        except Exception:  # noqa: BLE001
            pass

    raise ChallengeRequired(
        f"Waited {APPROVAL_WAIT_SECONDS // 60} minutes and the login was never approved. "
        "Open the Instagram app, approve the login request, then sign in here again."
    )


def system_chromium() -> str | None:
    """A Chromium already on the box, for when the bundled one is absent."""
    import shutil

    for name in ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable"):
        found = shutil.which(name)
        if found:
            return found
    for path in ("/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"):
        if os.path.exists(path):
            return path
    return None


def _bundled_chromium() -> str | None:
    """Look for Playwright's downloaded Chromium on disk.

    Deliberately a filesystem probe rather than asking Playwright: querying
    `executable_path` starts the driver subprocess, and this runs on every
    /health request. The exact path is decided at install time by
    PLAYWRIGHT_BROWSERS_PATH, which the service unit sets to a shared
    directory — under sudo the default would be the invoking user's cache,
    which the service user cannot read.
    """
    import glob

    root = os.environ.get("PLAYWRIGHT_BROWSERS_PATH") or os.path.expanduser("~/.cache/ms-playwright")
    for pattern in (
        "chromium-*/chrome-linux*/chrome",
        "chromium-*/chrome-linux*/headless_shell",
        "chromium_headless_shell-*/chrome-linux*/headless_shell",
    ):
        for path in sorted(glob.glob(os.path.join(root, pattern)), reverse=True):
            if os.access(path, os.X_OK):
                return path
    return None


_status_cache: tuple[bool, str] | None = None


def browser_available(refresh: bool = False) -> tuple[bool, str]:
    """(usable, description), cached — it cannot change while we run.

    Importing playwright proves nothing on its own: the browser binary is a
    separate download, and a version bump can leave the installed build
    orphaned while the module still imports fine.
    """
    global _status_cache
    if _status_cache is not None and not refresh:
        return _status_cache

    try:
        import playwright  # noqa: F401
    except ImportError:
        _status_cache = (False, "")
        return _status_cache

    bundled = _bundled_chromium()
    if bundled:
        _status_cache = (True, "bundled chromium")
    else:
        found = system_chromium()
        _status_cache = (True, f"system chromium ({found})") if found else (False, "")
    return _status_cache


def _run(flow, username: str, password: str, code: str | None, say, ask, mobile: bool = True) -> list[dict]:
    from playwright.sync_api import sync_playwright

    with sync_playwright() as playwright:
        launch: dict = {
            "headless": True,
            # Chromium's sandbox needs privileges the hardened service unit
            # deliberately withholds; the browser is disposable and only ever
            # visits one login page.
            "args": ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
        }
        # Authoritative here, unlike the cheap probe used for /health: this
        # is the path Playwright will actually use, version-matched.
        bundled = playwright.chromium.executable_path
        if not (bundled and os.path.exists(bundled)):
            found = _bundled_chromium() or system_chromium()
            if not found:
                raise LoginFailed(
                    "No Chromium is available to the service. Re-run the installer "
                    "with --with-login, or install chromium with apt."
                )
            launch["executable_path"] = found

        browser = playwright.chromium.launch(**launch)
        try:
            context = browser.new_context(
                user_agent=MOBILE_UA if mobile else DESKTOP_UA,
                viewport={"width": 430, "height": 932} if mobile else {"width": 1280, "height": 900},
                device_scale_factor=3 if mobile else 1,
                is_mobile=mobile,
                has_touch=mobile,
                locale="en-US",
            )
            page = context.new_page()
            flow(page, username, password, code, say, ask)
            cookies = context.cookies()
            if not cookies:
                raise LoginFailed("Signed in but the browser returned no cookies.")
            return cookies
        finally:
            browser.close()


def _instagram(page, username: str, password: str, code: str | None, say, ask) -> None:
    say("Opening Instagram...")
    page.goto("https://www.instagram.com/accounts/login/", wait_until="domcontentloaded", timeout=60000)
    _dismiss_banners(page)

    user_box = _first(page, ["input[name='username']", "input[aria-label*='username' i]"], 15000)
    pass_box = _first(page, ["input[name='password']", "input[type='password']"], 8000)
    if not user_box or not pass_box:
        raise LoginFailed(
            "Instagram's login form did not load. What the browser saw: " + _snapshot(page)
        )

    user_box.fill(username)
    pass_box.fill(password)

    submit = _first(page, ["button[type='submit']", "div[role='button']:has-text('Log in')"], 5000)
    if submit:
        submit.click()
    else:
        pass_box.press("Enter")

    say("Submitted credentials...")
    page.wait_for_timeout(6000)

    # Two-factor
    code_box = _first(page, ["input[name='verificationCode']", "input[name='security_code']",
                             "input[autocomplete='one-time-code']"], 6000)
    if code_box:
        code = _collect_code(
            page, code, ask, say,
            "Instagram sent a login code. Enter it below — this page is holding the session "
            "open, so the code stays valid.",
        )
        code_box.fill(code)
        confirm = _first(page, ["button[type='button']:has-text('Confirm')",
                                "button[type='submit']", "div[role='button']:has-text('Confirm')"], 5000)
        if confirm:
            confirm.click()
        else:
            code_box.press("Enter")
        page.wait_for_timeout(6000)

    if _await_approval(page, 'sessionid', say):
        return
    _check_instagram(page)


def _snapshot(page) -> str:
    """What the browser is actually looking at.

    Without this a failed sign-in says only "no session", which is
    indistinguishable between a wrong password, a checkpoint, and a login
    form whose selectors moved. Those need completely different fixes.
    """
    bits = []
    try:
        bits.append(f"url={page.url}")
    except Exception:  # noqa: BLE001
        pass
    try:
        bits.append(f"title={page.title()!r}")
    except Exception:  # noqa: BLE001
        pass
    for selector in ("input[name='username']", "input[name='password']", "input[name='email']",
                     "input[name='pass']", "button[type='submit']"):
        try:
            bits.append(f"{selector}={page.locator(selector).count()}")
        except Exception:  # noqa: BLE001
            continue
    try:
        names = sorted(c["name"] for c in page.context.cookies())
        bits.append(f"cookies={names}")
    except Exception:  # noqa: BLE001
        pass
    try:
        text = (page.locator("body").inner_text(timeout=4000) or "").strip()
        bits.append(f"body={' '.join(text.split())[:400]!r}")
    except Exception:  # noqa: BLE001
        bits.append("body=<unreadable>")
    return " | ".join(bits)


def _check_instagram(page) -> None:
    if any(c["name"] == "sessionid" and c.get("value") for c in page.context.cookies()):
        return

    body = ""
    try:
        body = (page.locator("body").inner_text(timeout=4000) or "")[:2000].lower()
    except Exception:  # noqa: BLE001
        pass

    if "incorrect" in body or "wasn't right" in body or "try again" in body:
        raise LoginFailed("Instagram rejected that username or password.")
    if "suspicious" in body or "unusual" in body or "help us confirm" in body or "challenge" in body:
        raise ChallengeRequired(
            "Instagram wants to verify this login. Approve it in the Instagram app on your "
            "phone, then sign in here again."
        )
    if "save your login" in body or "turn on notifications" in body:
        return  # signed in, just an interstitial
    raise LoginFailed(
        "Instagram did not issue a session. What the browser saw: " + _snapshot(page)
    )


def _facebook(page, username: str, password: str, code: str | None, say, ask) -> None:
    say("Opening Facebook...")
    page.goto("https://www.facebook.com/login/", wait_until="domcontentloaded", timeout=60000)
    _dismiss_banners(page)

    user_box = _first(page, ["input#email", "input[name='email']", "input[type='email']"], 15000)
    pass_box = _first(page, ["input#pass", "input[name='pass']", "input[type='password']"], 8000)
    if not user_box or not pass_box:
        raise LoginFailed(
            "Facebook's login form did not load. What the browser saw: " + _snapshot(page)
        )

    user_box.fill(username)
    pass_box.fill(password)

    # m.facebook.com carries two submit buttons ("Log in" and "Create new
    # account"), so clicking the first submit found is a coin flip that lands
    # you back on the login form with no error — which is exactly what a real
    # run produced. Name the button, and confirm the click actually did
    # something before believing it.
    before = page.url
    say("Submitting credentials...")
    submit = _first(page, [
        "button[name='login']",
        "#loginbutton",
        "button[data-testid='royal_login_button']",
        "button:has-text('Log in')",
        "button:has-text('Log In')",
        "input[type='submit'][value*='Log' i]",
    ], 6000)
    if submit:
        try:
            submit.click()
        except Exception:  # noqa: BLE001
            pass_box.press("Enter")
    else:
        pass_box.press("Enter")

    page.wait_for_timeout(7000)

    # Still on the same login form and no session: the click missed. Submitting
    # the form directly does not depend on finding the right button at all.
    if page.url == before and not _session_cookie(page, "c_user"):
        say("Retrying the submit...")
        try:
            pass_box.press("Enter")
            page.wait_for_timeout(5000)
        except Exception:  # noqa: BLE001
            pass
        if page.url == before and not _session_cookie(page, "c_user"):
            try:
                page.evaluate(
                    "() => { const f = document.querySelector('form[action*=\"login\"]')"
                    " || document.querySelector('input[name=pass]')?.closest('form');"
                    " if (f) f.submit(); }"
                )
                page.wait_for_timeout(7000)
            except Exception:  # noqa: BLE001
                pass

    # Landing here means the password was accepted. The two-step page is
    # rendered client-side and arrives well after the navigation does, so a
    # short probe finds an empty body and no inputs — which read as a failure
    # when it is actually a normal challenge.
    if any(marker in page.url for marker in ("two_step_verification", "two_factor", "checkpoint")):
        say("Facebook accepted the password. Working through its two-step check...")
        try:
            page.wait_for_load_state("networkidle", timeout=20000)
        except Exception:  # noqa: BLE001
            pass
        _trigger_code_send(page, say)

    code_box = _first(page, [
        "input[name='approvals_code']",
        "input#approvals_code",
        "input[autocomplete='one-time-code']",
        "input[inputmode='numeric']",
        "input[type='text'][maxlength='6']",
        "input[type='tel']",
        "input[aria-label*='code' i]",
        "input[placeholder*='code' i]",
    ], 20000)
    if code_box:
        code = _collect_code(
            page, code, ask, say,
            "Facebook accepted your password and sent a login code. Enter it below — this "
            "page is holding the session open, so the code stays valid.",
        )
        say("Submitting the two-factor code...")
        code_box.fill(code)
        confirm = _first(page, [
            "button#checkpointSubmitButton",
            "button[name='submit[Continue]']",
            "div[role='button']:has-text('Continue')",
            "button:has-text('Continue')",
            "button[type='submit']",
        ], 6000)
        if confirm:
            try:
                confirm.click()
            except Exception:  # noqa: BLE001
                code_box.press("Enter")
        else:
            code_box.press("Enter")
        page.wait_for_timeout(9000)

    if _await_approval(page, 'xs', say):
        return
    _check_facebook(page)


def _check_facebook(page) -> None:
    names = {c["name"] for c in page.context.cookies()}
    if "c_user" in names and "xs" in names:
        return

    body = ""
    try:
        body = (page.locator("body").inner_text(timeout=4000) or "")[:2000].lower()
    except Exception:  # noqa: BLE001
        pass

    if "password you entered is incorrect" in body or "incorrect" in body:
        raise LoginFailed("Facebook rejected that email or password.")
    if "checkpoint" in page.url or "two-factor" in body or "confirm" in body:
        raise ChallengeRequired(
            "Facebook wants to verify this login. Approve it in the Facebook app, then sign in here again."
        )
    raise LoginFailed(
        "Facebook did not issue a session. What the browser saw: " + _snapshot(page)
    )
