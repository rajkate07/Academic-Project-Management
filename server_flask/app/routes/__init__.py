from app.routes.auth import auth_bp
from app.routes.admin import admin_bp
from app.routes.teacher import teacher_bp
from app.routes.projects import projects_bp
from app.routes.student import student_bp
from app.routes.stages import stages_bp
from app.routes.uploads import uploads_bp

ALL_BLUEPRINTS = (
    auth_bp,
    admin_bp,
    teacher_bp,
    projects_bp,
    student_bp,
    stages_bp,
    uploads_bp,
)
