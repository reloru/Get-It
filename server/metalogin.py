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

import time

# A recent iPhone Safari string. The login pages serve a simpler flow to
# mobile, and it matches what a phone-only account normally signs in from.
MOBILE_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1"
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


def sign_in(site: str, username: str, password: str, code: str | None = None) -> list[dict]:
    """Sign in and return cookies in Playwright's dict shape."""
    from playwright.sync_api import sync_playwright

    if site.endswith("instagram.com"):
        return _run(_instagram, username, password, code)
    if site.endswith(("facebook.com", "fb.watch")):
        return _run(_facebook, username, password, code)
    raise LoginFailed(f"No browser sign-in for {site}. Use the cookies.txt page.")


def _run(flow, username: str, password: str, code: str | None) -> list[dict]:
    from playwright.sync_api import sync_playwright

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-blink-features=AutomationControlled"],
        )
        try:
            context = browser.new_context(
                user_agent=MOBILE_UA,
                viewport={"width": 430, "height": 932},
                device_scale_factor=3,
                is_mobile=True,
                has_touch=True,
                locale="en-US",
            )
            page = context.new_page()
            flow(page, username, password, code)
            cookies = context.cookies()
            if not cookies:
                raise LoginFailed("Signed in but the browser returned no cookies.")
            return cookies
        finally:
            browser.close()


def _instagram(page, username: str, password: str, code: str | None) -> None:
    page.goto("https://www.instagram.com/accounts/login/", wait_until="domcontentloaded", timeout=60000)
    _dismiss_banners(page)

    user_box = _first(page, ["input[name='username']", "input[aria-label*='username' i]"], 15000)
    pass_box = _first(page, ["input[name='password']", "input[type='password']"], 8000)
    if not user_box or not pass_box:
        raise LoginFailed("Instagram's login form did not load. Try again, or paste cookies instead.")

    user_box.fill(username)
    pass_box.fill(password)

    submit = _first(page, ["button[type='submit']", "div[role='button']:has-text('Log in')"], 5000)
    if submit:
        submit.click()
    else:
        pass_box.press("Enter")

    page.wait_for_timeout(6000)

    # Two-factor
    code_box = _first(page, ["input[name='verificationCode']", "input[name='security_code']",
                             "input[autocomplete='one-time-code']"], 6000)
    if code_box:
        if not code:
            raise ChallengeRequired("Instagram asked for a two-factor code.")
        code_box.fill(code)
        confirm = _first(page, ["button[type='button']:has-text('Confirm')",
                                "button[type='submit']", "div[role='button']:has-text('Confirm')"], 5000)
        if confirm:
            confirm.click()
        else:
            code_box.press("Enter")
        page.wait_for_timeout(6000)

    _check_instagram(page)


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
    raise LoginFailed("Instagram did not issue a session. It may be blocking sign-in from this server.")


def _facebook(page, username: str, password: str, code: str | None) -> None:
    page.goto("https://www.facebook.com/login/", wait_until="domcontentloaded", timeout=60000)
    _dismiss_banners(page)

    user_box = _first(page, ["input#email", "input[name='email']", "input[type='email']"], 15000)
    pass_box = _first(page, ["input#pass", "input[name='pass']", "input[type='password']"], 8000)
    if not user_box or not pass_box:
        raise LoginFailed("Facebook's login form did not load. Try again, or paste cookies instead.")

    user_box.fill(username)
    pass_box.fill(password)

    submit = _first(page, ["button[name='login']", "button[type='submit']", "#loginbutton"], 5000)
    if submit:
        submit.click()
    else:
        pass_box.press("Enter")

    page.wait_for_timeout(7000)

    code_box = _first(page, ["input[name='approvals_code']", "input[autocomplete='one-time-code']",
                             "input#approvals_code"], 6000)
    if code_box:
        if not code:
            raise ChallengeRequired("Facebook asked for a two-factor code.")
        code_box.fill(code)
        confirm = _first(page, ["button#checkpointSubmitButton", "button[type='submit']"], 5000)
        if confirm:
            confirm.click()
        else:
            code_box.press("Enter")
        page.wait_for_timeout(7000)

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
    raise LoginFailed("Facebook did not issue a session. It may be blocking sign-in from this server.")
