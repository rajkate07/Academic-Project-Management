import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config/env.js";
import authRoutes from "./routes/authRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import projectRoutes from "./routes/projectRoutes.js";
import stageRoutes from "./routes/stageRoutes.js";
import studentRoutes from "./routes/studentRoutes.js";
import teacherRoutes from "./routes/teacherRoutes.js";
import uploadRoutes from "./routes/uploadRoutes.js";
import { AppError } from "./utils/security.js";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: config.clientOrigin,
      credentials: true,
    })
  );
  app.use(express.json());
  app.use(cookieParser());

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "apm-api" });
  });

  app.use("/api/auth", authRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/teacher", teacherRoutes);
  app.use("/api/projects", projectRoutes);
  app.use("/api/stages", stageRoutes);
  app.use("/api/student", studentRoutes);
  app.use("/api", uploadRoutes);

  app.use((_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    if (config.nodeEnv === "development") {
      console.error(err);
    }
    return res.status(500).json({ error: "An internal server error occurred." });
  });

  return app;
}
