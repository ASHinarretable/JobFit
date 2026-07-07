// Outreach delivery — Tier 0 (default, zero-OAuth).
//
// Instead of programmatically inserting a draft via the Gmail API (which needs
// a restricted scope + Google verification + token refresh), we open the user's
// own mail client pre-filled with the message. They review and send. This works
// for everyone instantly, with no permissions and no cost.
//
// Tier 1 (programmatic Gmail drafts via the backend /gmail/draft endpoint) stays
// available as an optional "Connect Gmail" upgrade — see lib/api.createGmailDraft.

// Gmail compose window, pre-filled, in the user's logged-in Gmail session.
// `acct` is the Gmail account index (0 = first signed-in account).
export function gmailComposeUrl({ to = "", subject = "", body = "", acct = 0 }) {
  const base = `https://mail.google.com/mail/u/${acct}/`;
  const params = new URLSearchParams({ view: "cm", fs: "1", to, su: subject, body });
  return `${base}?${params.toString()}`;
}

// mailto: — opens the OS default mail client (Outlook desktop, Apple Mail, etc.)
// for users who don't use Gmail in the browser.
export function mailtoUrl({ to = "", subject = "", body = "" }) {
  const params = new URLSearchParams({ subject, body });
  return `mailto:${encodeURIComponent(to)}?${params.toString()}`;
}

// Open a URL in a new tab without leaking referrer.
export function openInNewTab(url) {
  window.open(url, "_blank", "noopener,noreferrer");
}

// Clipboard fallback — always works, even offline. Returns a success boolean.
export async function copyMessage({ to, subject, body }) {
  const text = [to && `To: ${to}`, subject && `Subject: ${subject}`, "", body]
    .filter((l) => l !== undefined && l !== null)
    .join("\n");
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
