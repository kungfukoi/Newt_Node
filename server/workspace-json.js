import express from "express";

export function installJsonParsers(app) {
  const graphJson = express.json({ limit: "64mb" });
  const savePaths = ["/api/saved-workflows", "/api/saved-workflows/autosave", "/api/saved-workflows/register-package",
    "/api/system/save-workflow-file", "/api/node-projects"];
  app.post(savePaths, graphJson);
  app.put("/api/ui-state", graphJson);
  app.use(express.json({ limit: "16mb" }));
  app.use((error, _req, res, next) => {
    if (error.type !== "entity.too.large") return next(error);
    res.status(413).json({ error: `Request exceeds the ${error.limit / (1024 * 1024)} MiB size limit.` });
  });
}
