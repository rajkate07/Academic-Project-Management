import { query } from "../config/db.js";

export const DEFAULT_ACADEMIC_STAGES = [
  {
    stage_name: "Project Selection",
    description: "Selection and approval of the academic project topic.",
    stage_order: 1,
  },
  {
    stage_name: "Synopsis",
    description: "Preparation of project introduction, objectives, problem statement and scope.",
    stage_order: 2,
  },
  {
    stage_name: "Requirement Analysis",
    description: "Identification of functional and non-functional requirements.",
    stage_order: 3,
  },
  {
    stage_name: "DFD",
    description: "Preparation of context diagram and Data Flow Diagrams.",
    stage_order: 4,
  },
  {
    stage_name: "System Design",
    description: "Preparation of UML diagrams, ER diagrams, database design and system architecture.",
    stage_order: 5,
  },
  {
    stage_name: "Documentation",
    description: "Preparation and updating of project documentation.",
    stage_order: 6,
  },
  {
    stage_name: "Implementation",
    description: "Actual coding and development of the project.",
    stage_order: 7,
  },
  {
    stage_name: "Testing",
    description: "Testing the application, preparing test cases and fixing errors.",
    stage_order: 8,
  },
  {
    stage_name: "Final Submission",
    description: "Final project report, source code and presentation submission.",
    stage_order: 9,
  },
];

export async function applyDefaultStagesForProject(projectId, dbClient = null) {
  const exec = dbClient ? dbClient.query.bind(dbClient) : query;
  const { rows: existing } = await exec(
    "SELECT id FROM project_stages WHERE project_id = $1 LIMIT 1",
    [projectId]
  );
  if (existing.length > 0) {
    return { created: 0, alreadyExisted: true };
  }

  for (const st of DEFAULT_ACADEMIC_STAGES) {
    await exec(
      `INSERT INTO project_stages (project_id, stage_name, description, stage_order, is_active)
       VALUES ($1, $2, $3, $4, TRUE)`,
      [projectId, st.stage_name, st.description, st.stage_order]
    );
  }
  return { created: DEFAULT_ACADEMIC_STAGES.length, alreadyExisted: false };
}
