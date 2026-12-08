"""
DANER Email Automation - Gmail API (OAuth2) + IMAP/SMTP App Password Fallback
Supports per-user OAuth2 browser sign-in, per-user App Password configuration,
reading, searching, drafting, sending with attachments, downloading attachments,
and moving/labeling emails.
"""
import asyncio
import base64
import email as py_email
import imaplib
import json
import logging
import mimetypes
import os
import smtplib
from email import encoders
from email.header import decode_header
from email.mime.base import MIMEBase
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path

from daner.config import (
    DATA_DIR,
    GMAIL_ADDRESS,
    GMAIL_APP_PASSWORD,
    GMAIL_CREDENTIALS_PATH,
    GMAIL_SCOPES,
    GMAIL_TOKEN_PATH,
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
)
from daner.tools.desktop import _is_authorized_path, resolve_user_path

logger = logging.getLogger("daner.tools.email")

_gmail_services: dict[str, object] = {}
GMAIL_USERS_PATH = DATA_DIR / "gmail_users.json"


def _load_gmail_users() -> dict[str, dict]:
    if not GMAIL_USERS_PATH.is_file():
        return {}
    try:
        data = json.loads(GMAIL_USERS_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def save_user_gmail_app_password(user_id: str, address: str, app_password: str) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    users = _load_gmail_users()
    users[user_id] = {
        "address": address.strip(),
        "app_password": app_password.replace(" ", "").strip(),
    }
    GMAIL_USERS_PATH.write_text(json.dumps(users, indent=2), encoding="utf-8")


def _get_imap_creds(user_id: str = "default") -> tuple[str, str]:
    users = _load_gmail_users()
    entry = users.get(user_id) or users.get("default")
    if entry and entry.get("address") and entry.get("app_password"):
        return str(entry["address"]), str(entry["app_password"])
    return GMAIL_ADDRESS.strip(), GMAIL_APP_PASSWORD.replace(" ", "").strip()


def _has_imap_creds(user_id: str = "default") -> bool:
    addr, pwd = _get_imap_creds(user_id)
    return bool(addr and pwd)


def _token_path_for(user_id: str) -> Path:
    if user_id == "default":
        return Path(GMAIL_TOKEN_PATH)
    return DATA_DIR / f"gmail_token_{user_id}.json"


def _oauth_client_config() -> dict | None:
    if os.path.exists(GMAIL_CREDENTIALS_PATH):
        return None
    if GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET:
        return {
            "installed": {
                "client_id": GOOGLE_CLIENT_ID,
                "client_secret": GOOGLE_CLIENT_SECRET,
                "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                "token_uri": "https://oauth2.googleapis.com/token",
                "redirect_uris": ["http://localhost"],
            }
        }
    return None


def get_gmail_status(user_id: str = "default") -> dict:
    has_oauth_client = os.path.exists(GMAIL_CREDENTIALS_PATH) or bool(_oauth_client_config())
    token_exists = _token_path_for(user_id).exists()
    addr, pwd = _get_imap_creds(user_id)
    has_imap = bool(addr and pwd)
    return {
        "connected": token_exists or has_imap,
        "mode": "oauth2" if token_exists else ("imap_smtp" if has_imap else "unconfigured"),
        "address": addr if has_imap else "",
        "oauth_client_available": has_oauth_client,
    }


def _get_gmail_service(user_id: str = "default", interactive: bool = False):
    """Get or create Gmail API service with OAuth2."""
    if user_id in _gmail_services and not interactive:
        return _gmail_services[user_id]

    try:
        from google.oauth2.credentials import Credentials
        from google.auth.transport.requests import Request
        from google_auth_oauthlib.flow import InstalledAppFlow
        from googleapiclient.discovery import build

        token_file = _token_path_for(user_id)
        creds = None
        if token_file.exists():
            creds = Credentials.from_authorized_user_file(str(token_file), GMAIL_SCOPES)

        if not creds or not creds.valid:
            if creds and creds.expired and creds.refresh_token:
                creds.refresh(Request())
            else:
                if not interactive:
                    return None
                client_cfg = _oauth_client_config()
                if os.path.exists(GMAIL_CREDENTIALS_PATH):
                    flow = InstalledAppFlow.from_client_secrets_file(GMAIL_CREDENTIALS_PATH, GMAIL_SCOPES)
                elif client_cfg:
                    flow = InstalledAppFlow.from_client_config(client_cfg, GMAIL_SCOPES)
                else:
                    return None
                creds = flow.run_local_server(port=0, open_browser=True)
            token_file.parent.mkdir(parents=True, exist_ok=True)
            token_file.write_text(creds.to_json(), encoding="utf-8")

        service = build("gmail", "v1", credentials=creds)
        _gmail_services[user_id] = service
        return service
    except ImportError:
        logger.warning("Google API libraries not installed for Gmail.")
        return None
    except Exception as e:
        logger.error("Gmail service init failed: %s", e)
        return None


def _decode_hdr(val: str | None) -> str:
    if not val:
        return ""
    parts = decode_header(val)
    out = []
    for raw, enc in parts:
        if isinstance(raw, bytes):
            out.append(raw.decode(enc or "utf-8", errors="replace"))
        else:
            out.append(str(raw))
    return "".join(out)


def _imap_read_sync(count: int = 10, query: str | None = None, user_id: str = "default") -> dict:
    addr, pwd = _get_imap_creds(user_id)
    mail = imaplib.IMAP4_SSL("imap.gmail.com")
    try:
        mail.login(addr, pwd)
        mail.select("INBOX")
        if query:
            q_safe = query.replace('"', "")
            criteria = f'(OR SUBJECT "{q_safe}" FROM "{q_safe}")'
            status, data = mail.search(None, criteria)
        else:
            status, data = mail.search(None, "ALL")
        if status != "OK":
            return {"emails": [], "error": "IMAP search failed."}
        ids = data[0].split()[-count:][::-1]
        emails = []
        for eid in ids:
            _, msg_data = mail.fetch(eid, "(RFC822)")
            for part in msg_data:
                if isinstance(part, tuple):
                    msg = py_email.message_from_bytes(part[1])
                    snippet = ""
                    if msg.is_multipart():
                        for sub in msg.walk():
                            if sub.get_content_type() == "text/plain" and not sub.get("Content-Disposition"):
                                snippet = (sub.get_payload(decode=True) or b"").decode("utf-8", errors="replace")[:300]
                                break
                    else:
                        snippet = (msg.get_payload(decode=True) or b"").decode("utf-8", errors="replace")[:300]
                    emails.append({
                        "id": eid.decode(),
                        "subject": _decode_hdr(msg.get("Subject")) or "(no subject)",
                        "from": _decode_hdr(msg.get("From")),
                        "to": _decode_hdr(msg.get("To")),
                        "date": msg.get("Date", ""),
                        "snippet": snippet.strip(),
                    })
        return {"emails": emails, "provider": "imap"}
    finally:
        try:
            mail.logout()
        except Exception:
            pass


def _imap_download_attachments_sync(message_id: str, target_dir: Path, user_id: str = "default") -> dict:
    addr, pwd = _get_imap_creds(user_id)
    mail = imaplib.IMAP4_SSL("imap.gmail.com")
    try:
        mail.login(addr, pwd)
        mail.select("INBOX")
        status, msg_data = mail.fetch(message_id.encode(), "(RFC822)")
        if status != "OK":
            return {"success": False, "files": [], "error": f"Message {message_id} not found."}
        saved: list[str] = []
        for part in msg_data:
            if isinstance(part, tuple):
                msg = py_email.message_from_bytes(part[1])
                for sub in msg.walk():
                    fname = sub.get_filename()
                    if fname:
                        decoded = _decode_hdr(fname)
                        out_path = target_dir / Path(decoded).name
                        payload = sub.get_payload(decode=True)
                        if payload:
                            out_path.write_bytes(payload)
                            saved.append(str(out_path))
        return {"success": True, "files": saved, "provider": "imap"}
    finally:
        try:
            mail.logout()
        except Exception:
            pass


def _imap_organize_sync(message_id: str, add_labels: list[str] | None, user_id: str = "default") -> dict:
    addr, pwd = _get_imap_creds(user_id)
    mail = imaplib.IMAP4_SSL("imap.gmail.com")
    try:
        mail.login(addr, pwd)
        mail.select("INBOX")
        moved = []
        for lbl in (add_labels or []):
            mail.create(lbl)
            res, _ = mail.copy(message_id.encode(), lbl)
            if res == "OK":
                moved.append(lbl)
        return {"success": True, "message_id": message_id, "labels": moved, "provider": "imap"}
    finally:
        try:
            mail.logout()
        except Exception:
            pass


def _build_mime_message(to: str, subject: str, body: str, cc: str | None = None,
                        bcc: str | None = None, attachments: list[str] | None = None,
                        sender: str | None = None):
    if not attachments:
        msg = MIMEText(body)
    else:
        msg = MIMEMultipart()
        msg.attach(MIMEText(body, "plain"))
        for file_path in attachments:
            if not _is_authorized_path(file_path):
                raise ValueError(f"Attachment path not authorized: {file_path}")
            p = Path(file_path)
            if not p.is_file():
                raise FileNotFoundError(f"Attachment not found: {file_path}")
            ctype, _ = mimetypes.guess_type(str(p))
            maintype, subtype = (ctype or "application/octet-stream").split("/", 1)
            part = MIMEBase(maintype, subtype)
            part.set_payload(p.read_bytes())
            encoders.encode_base64(part)
            part.add_header("Content-Disposition", "attachment", filename=p.name)
            msg.attach(part)
    if sender:
        msg["from"] = sender
    msg["to"] = to
    msg["subject"] = subject
    if cc:
        msg["cc"] = cc
    if bcc:
        msg["bcc"] = bcc
    return msg


async def email_connect(user_id: str = "default", **kwargs) -> dict:
    """Connect the user's Gmail via browser OAuth2 consent flow or verify IMAP App Password."""
    if _has_imap_creds(user_id):
        try:
            res = await asyncio.to_thread(_imap_read_sync, 1, None, user_id)
            if "error" not in res:
                addr, _ = _get_imap_creds(user_id)
                return {"success": True, "mode": "imap_smtp", "message": f"Connected Gmail ({addr}) via IMAP/SMTP."}
        except Exception as e:
            return {"success": False, "error": f"IMAP login failed: {e}"}

    if os.path.exists(GMAIL_CREDENTIALS_PATH) or _oauth_client_config():
        service = await asyncio.to_thread(_get_gmail_service, user_id, True)
        if service:
            return {"success": True, "mode": "oauth2", "message": "Gmail connected via OAuth2! Ready to read and send emails."}
        return {"success": False, "error": "Google OAuth sign-in was cancelled or failed."}

    return {
        "success": False,
        "setup_required": True,
        "error": (
            "Click 'Connect Gmail' in the DANER panel to enter your Gmail address + App Password, "
            "or place daner/data/gmail_credentials.json for OAuth2 sign-in."
        ),
    }


async def email_read(count: int = 10, query: str | None = None, user_id: str = "default", **kwargs) -> dict:
    service = _get_gmail_service(user_id=user_id, interactive=False)
    if not service:
        if _has_imap_creds(user_id):
            try:
                return await asyncio.to_thread(_imap_read_sync, count, query, user_id)
            except Exception as e:
                return {"emails": [], "error": f"IMAP read failed: {e}"}
        return {"emails": [], "error": "Gmail is not connected yet. Click 'Connect Gmail' in the DANER panel or say 'Connect my Gmail'."}
    try:
        result = service.users().messages().list(userId="me", maxResults=count, q=query or "").execute()
        messages = result.get("messages", [])
        emails = []
        for msg in messages:
            msg_data = service.users().messages().get(userId="me", id=msg["id"]).execute()
            headers = {h["name"]: h["value"] for h in msg_data["payload"].get("headers", [])}
            emails.append({
                "id": msg["id"],
                "threadId": msg_data.get("threadId"),
                "subject": headers.get("Subject", "(no subject)"),
                "from": headers.get("From", ""),
                "to": headers.get("To", ""),
                "date": headers.get("Date", ""),
                "snippet": msg_data.get("snippet", ""),
                "labelIds": msg_data.get("labelIds", []),
            })
        return {"emails": emails}
    except Exception as e:
        logger.error("email_read failed: %s", e)
        return {"emails": [], "error": str(e)}


async def email_search(query: str, count: int = 10, user_id: str = "default", **kwargs) -> dict:
    return await email_read(count=count, query=query, user_id=user_id, **kwargs)


async def email_send(to: str, subject: str, body: str, cc: str | None = None,
                     bcc: str | None = None, attachments: list[str] | None = None,
                     confirmed: bool = False, user_id: str = "default", **kwargs) -> dict:
    if not confirmed:
        return {"success": False, "error": "Email sending requires confirmed=true after user approval."}
    service = _get_gmail_service(user_id=user_id, interactive=False)
    if not service:
        if _has_imap_creds(user_id):
            try:
                addr, pwd = _get_imap_creds(user_id)
                msg = _build_mime_message(to, subject, body, cc=cc, bcc=bcc, attachments=attachments, sender=addr)
                def _send_smtp():
                    with smtplib.SMTP_SSL("smtp.gmail.com", 465) as s:
                        s.login(addr, pwd)
                        s.send_message(msg)
                await asyncio.to_thread(_send_smtp)
                return {"success": True, "provider": "smtp"}
            except Exception as e:
                return {"success": False, "error": f"SMTP send failed: {e}"}
        return {"success": False, "error": "Gmail not connected. Connect Gmail in the DANER panel first."}
    try:
        message = _build_mime_message(to, subject, body, cc=cc, bcc=bcc, attachments=attachments)
        raw = base64.urlsafe_b64encode(message.as_bytes()).decode()
        result = service.users().messages().send(userId="me", body={"raw": raw}).execute()
        return {"success": True, "message_id": result.get("id")}
    except Exception as e:
        logger.error("email_send failed: %s", e)
        return {"success": False, "error": str(e)}


async def email_draft(to: str, subject: str, body: str,
                      attachments: list[str] | None = None, user_id: str = "default", **kwargs) -> dict:
    service = _get_gmail_service(user_id=user_id, interactive=False)
    if not service:
        return {"success": False, "error": "Gmail OAuth2 not connected. Configure OAuth2 credentials to save drafts."}
    try:
        message = _build_mime_message(to, subject, body, attachments=attachments)
        raw = base64.urlsafe_b64encode(message.as_bytes()).decode()
        result = service.users().drafts().create(userId="me", body={"message": {"raw": raw}}).execute()
        return {"success": True, "draft_id": result.get("id")}
    except Exception as e:
        logger.error("email_draft failed: %s", e)
        return {"success": False, "error": str(e)}


async def email_download_attachments(message_id: str, save_dir: str | None = None, user_id: str = "default", **kwargs) -> dict:
    service = _get_gmail_service(user_id=user_id, interactive=False)
    target_dir = resolve_user_path(save_dir) if save_dir else (Path.home() / "Downloads")
    if not _is_authorized_path(str(target_dir)):
        return {"success": False, "files": [], "error": f"Save directory not authorized: {target_dir}"}
    target_dir.mkdir(parents=True, exist_ok=True)
    if not service:
        if _has_imap_creds(user_id):
            try:
                return await asyncio.to_thread(_imap_download_attachments_sync, message_id, target_dir, user_id)
            except Exception as e:
                return {"success": False, "files": [], "error": f"IMAP download failed: {e}"}
        return {"success": False, "files": [], "error": "Gmail not connected."}
    try:
        msg = service.users().messages().get(userId="me", id=message_id).execute()
        saved: list[str] = []
        parts = list(msg.get("payload", {}).get("parts", []))
        while parts:
            part = parts.pop(0)
            if part.get("parts"):
                parts.extend(part["parts"])
            filename = part.get("filename")
            att_id = part.get("body", {}).get("attachmentId")
            if filename and att_id:
                att = service.users().messages().attachments().get(
                    userId="me", messageId=message_id, id=att_id
                ).execute()
                data = base64.urlsafe_b64decode(att["data"])
                out_path = target_dir / Path(filename).name
                out_path.write_bytes(data)
                saved.append(str(out_path))
        return {"success": True, "files": saved}
    except Exception as e:
        logger.error("email_download_attachments failed: %s", e)
        return {"success": False, "files": [], "error": str(e)}


async def email_organize(message_id: str, add_labels: list[str] | None = None,
                         remove_labels: list[str] | None = None, user_id: str = "default", **kwargs) -> dict:
    service = _get_gmail_service(user_id=user_id, interactive=False)
    if not service:
        if _has_imap_creds(user_id):
            try:
                return await asyncio.to_thread(_imap_organize_sync, message_id, add_labels, user_id)
            except Exception as e:
                return {"success": False, "error": f"IMAP organize failed: {e}"}
        return {"success": False, "error": "Gmail not connected."}
    try:
        body = {
            "addLabelIds": add_labels or [],
            "removeLabelIds": remove_labels or [],
        }
        res = service.users().messages().modify(userId="me", id=message_id, body=body).execute()
        return {"success": True, "message_id": res.get("id"), "labelIds": res.get("labelIds", [])}
    except Exception as e:
        logger.error("email_organize failed: %s", e)
        return {"success": False, "error": str(e)}


EMAIL_TOOLS = {
    "email.connect": email_connect,
    "email.read": email_read,
    "email.search": email_search,
    "email.send": email_send,
    "email.draft": email_draft,
    "email.download_attachments": email_download_attachments,
    "email.organize": email_organize,
}
