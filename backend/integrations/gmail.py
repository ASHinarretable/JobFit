"""
integrations/gmail.py
Create a Gmail draft on the user's behalf — the last mile of the outreach flow.

No google SDK. We build an RFC-2822 message with the stdlib `email` package,
base64url-encode it, and POST to the Gmail REST API with the user's OAuth
access token (scope: gmail.compose). The token comes from the Google login the
user already did through Supabase — the frontend requests the gmail.compose
scope and passes the resulting provider token to us per request.

We create DRAFTS, never send. The user reviews and sends from Gmail. This is a
deliberate trust decision: JobFit writes the message, the human presses send.

The token is used and discarded — we don't persist it. (Storing the refresh
token for scheduled/automated sending is a separate, deliberate step.)
"""
import base64
import logging
from email.message import EmailMessage
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

_DRAFTS_URL = "https://gmail.googleapis.com/gmail/v1/users/me/drafts"
_TIMEOUT = 15


class GmailError(Exception):
    """Raised when Gmail rejects the request (bad/expired token, missing scope)."""


def _build_raw(to: str, subject: str, body: str, from_email: Optional[str]) -> str:
    """RFC-2822 message, base64url-encoded as Gmail's `raw` field expects."""
    msg = EmailMessage()
    msg["To"] = to
    msg["Subject"] = subject
    if from_email:
        msg["From"] = from_email
    msg.set_content(body)
    return base64.urlsafe_b64encode(msg.as_bytes()).decode()


async def create_draft(
    access_token: str,
    to: str,
    subject: str,
    body: str,
    from_email: Optional[str] = None,
) -> dict:
    """
    Create a Gmail draft in the token owner's mailbox.

    Returns {draft_id, message_id, open_url}. Raises GmailError on failure.
    """
    if not access_token:
        raise GmailError("No Google access token provided.")
    if not to or not body:
        raise GmailError("Both a recipient and a body are required.")

    payload = {"message": {"raw": _build_raw(to, subject, body, from_email)}}
    async with httpx.AsyncClient() as c:
        r = await c.post(
            _DRAFTS_URL,
            headers={"Authorization": f"Bearer {access_token}"},
            json=payload,
            timeout=_TIMEOUT,
        )

    if r.status_code == 401:
        raise GmailError("Google session expired or missing the gmail.compose scope. "
                         "Reconnect Gmail and try again.")
    if r.status_code == 403:
        raise GmailError("Gmail permission denied — the gmail.compose scope wasn't granted.")
    if r.status_code >= 400:
        logger.warning("[gmail] draft create failed %s: %s", r.status_code, r.text[:300])
        raise GmailError(f"Gmail returned {r.status_code}. Please try again.")

    data = r.json()
    draft_id = data.get("id", "")
    message_id = (data.get("message") or {}).get("id", "")
    return {
        "draft_id": draft_id,
        "message_id": message_id,
        # Deep link that opens the drafts folder for the user to review + send.
        "open_url": "https://mail.google.com/mail/u/0/#drafts",
    }
