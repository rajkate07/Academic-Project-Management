from app.extensions import db
from app.models.stage import ProjectStage

DEFAULT_ACADEMIC_STAGES = [
    {
        "stage_name": "Project Selection",
        "description": "Selection and approval of the academic project topic.",
        "stage_order": 1,
    },
    {
        "stage_name": "Synopsis",
        "description": "Preparation of project introduction, objectives, problem statement and scope.",
        "stage_order": 2,
    },
    {
        "stage_name": "Requirement Analysis",
        "description": "Identification of functional and non-functional requirements.",
        "stage_order": 3,
    },
    {
        "stage_name": "DFD",
        "description": "Preparation of context diagram and Data Flow Diagrams.",
        "stage_order": 4,
    },
    {
        "stage_name": "System Design",
        "description": "Preparation of UML diagrams, ER diagrams, database design and system architecture.",
        "stage_order": 5,
    },
    {
        "stage_name": "Documentation",
        "description": "Preparation and updating of project documentation.",
        "stage_order": 6,
    },
    {
        "stage_name": "Implementation",
        "description": "Actual coding and development of the project.",
        "stage_order": 7,
    },
    {
        "stage_name": "Testing",
        "description": "Testing the application, preparing test cases and fixing errors.",
        "stage_order": 8,
    },
    {
        "stage_name": "Final Submission",
        "description": "Final project report, source code and presentation submission.",
        "stage_order": 9,
    },
]


def apply_default_stages_for_project(project_id: int, commit: bool = True) -> dict:
    existing = ProjectStage.query.filter_by(project_id=project_id).first()
    if existing is not None:
        return {"created": 0, "already_existed": True}

    for st in DEFAULT_ACADEMIC_STAGES:
        db.session.add(
            ProjectStage(
                project_id=project_id,
                stage_name=st["stage_name"],
                description=st["description"],
                stage_order=st["stage_order"],
                is_active=True,
            )
        )
    if commit:
        db.session.commit()
    else:
        db.session.flush()
    return {"created": len(DEFAULT_ACADEMIC_STAGES), "already_existed": False}
