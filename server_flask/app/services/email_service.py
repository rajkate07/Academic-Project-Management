import smtplib
from email.message import EmailMessage
from flask import current_app


class EmailNotConfiguredError(Exception):
    def __init__(self, preview: str):
        super().__init__(
            "Email delivery service is not configured (SMTP credentials missing in .env). "
            "The generated security link / temporary password has been output to the server terminal log."
        )
        self.code = "EMAIL_NOT_CONFIGURED"
        self.preview = preview


def is_email_configured() -> bool:
    return bool(current_app.config.get("SMTP_HOST") and current_app.config.get("SMTP_USER"))


def send_email(to: str, subject: str, text: str, html: str = ""):
    if not is_email_configured():
        print(f'[EMAIL DISPATCH NOTICE] SMTP not configured. Intended recipient: {to}, Subject: "{subject}".')
        print(f"[EMAIL CONTENT]\n{text}\n-------------------")
        raise EmailNotConfiguredError(text)

    msg = EmailMessage()
    msg["From"] = current_app.config["SMTP_FROM"]
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(text)
    if html:
        msg.add_alternative(html, subtype="html")

    host = current_app.config["SMTP_HOST"]
    port = int(current_app.config["SMTP_PORT"])
    secure = bool(current_app.config["SMTP_SECURE"])
    user = current_app.config["SMTP_USER"]
    password = current_app.config["SMTP_PASS"]

    if secure:
        with smtplib.SMTP_SSL(host, port, timeout=15) as server:
            server.login(user, password)
            server.send_message(msg)
    else:
        with smtplib.SMTP(host, port, timeout=15) as server:
            server.ehlo()
            try:
                server.starttls()
                server.ehlo()
            except smtplib.SMTPException:
                pass
            server.login(user, password)
            server.send_message(msg)
