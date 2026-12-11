import click
from getpass import getpass
from sqlalchemy import func
from app.extensions import db
from app.models.user import User
from app.services.audit_service import log_audit
from app.utils.security import hash_password, normalize_mobile_number, validate_email_address


def register_cli_commands(app):
    @app.cli.command("create-admin")
    def create_admin_cmd():
        """One-time secure administrator setup."""
        existing = User.query.filter_by(role="admin").first()
        if existing is not None:
            click.echo(
                f"[SECURE SETUP] An Administrator account already exists ({existing.email}). Initial setup is disabled."
            )
            return

        click.echo("=== Academic Project Management - Initial Admin Setup ===")
        full_name = click.prompt("Admin Full Name").strip()
        raw_email = click.prompt("Admin Email").strip()
        raw_mobile = click.prompt("Admin Mobile Number (e.g. +919876543210)").strip()
        password = getpass("Admin Password (min 8 chars): ")

        if len(full_name) < 2:
            raise click.ClickException("Admin name must be at least 2 characters.")
        if len(password) < 8:
            raise click.ClickException("Admin password must be at least 8 characters.")

        email = validate_email_address(raw_email)
        mobile = normalize_mobile_number(raw_mobile)
        if User.query.filter((func.lower(User.email) == email) | (User.mobile_number == mobile)).first():
            raise click.ClickException("An account with this email or mobile number already exists.")

        admin_user = User(
            full_name=full_name,
            email=email,
            mobile_number=mobile,
            password_hash=hash_password(password),
            role="admin",
            account_status="approved",
            phone_verified=True,
            is_active=True,
        )
        db.session.add(admin_user)
        db.session.commit()

        log_audit(
            actor_id=admin_user.id,
            action="initial_admin_setup",
            target_type="user",
            target_id=admin_user.id,
            details={"email": email},
        )
        click.echo(f"Administrator account successfully created for {full_name} ({email})!")

    @app.cli.command("create-teacher")
    def create_teacher_cmd():
        """Create an approved teacher/faculty account via CLI."""
        full_name = click.prompt("Teacher full name").strip()
        raw_email = click.prompt("Teacher email").strip()
        raw_mobile = click.prompt("Mobile number (e.g. +919876543210)").strip()
        password = getpass("Password (min 6 chars): ")

        if len(full_name) < 2:
            raise click.ClickException("Teacher name must be at least 2 characters.")
        if len(password) < 6:
            raise click.ClickException("Password must be at least 6 characters.")

        email = validate_email_address(raw_email)
        mobile = normalize_mobile_number(raw_mobile)
        if User.query.filter((func.lower(User.email) == email) | (User.mobile_number == mobile)).first():
            raise click.ClickException("A user with this email or mobile number already exists.")

        teacher = User(
            full_name=full_name,
            email=email,
            mobile_number=mobile,
            password_hash=hash_password(password),
            role="teacher",
            account_status="approved",
            phone_verified=True,
            is_active=True,
        )
        db.session.add(teacher)
        db.session.commit()
        click.echo(f"Teacher account created: {full_name} ({email})")
