import { Router } from "express";
import { z } from "zod";
import { entityDefinitionSchema } from "../entities/schema.js";
import {
  createEntityDefinition, getEntityDefinition, listEntityDefinitions,
  updateEntityDefinition, deleteEntityDefinition,
} from "../entities/repository.js";

const router = Router();
const id = z.string().min(1).max(128);
const name = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const create = z.object({ definition: entityDefinitionSchema }).strict();
const update = z.object({ definition: entityDefinitionSchema, revision }).strict();
const remove = z.object({ revision }).strict();

router.param("projectId", (req, res, next, value) => {
  if (!id.safeParse(value).success) return res.status(400).json({ error: "Invalid project" });
  next();
});
router.param("name", (req, res, next, value) => {
  if (!name.safeParse(value).success) return res.status(400).json({ error: "Invalid entity name" });
  next();
});

function handle(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res, String(req.user.id), req.params.projectId);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "Invalid entity definition or revision" });
      if (error.status) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  };
}

router.get("/:projectId", handle(async (_req, res, owner, project) => {
  res.json({ items: await listEntityDefinitions(owner, project) });
}));
router.post("/:projectId", handle(async (req, res, owner, project) => {
  const body = create.parse(req.body);
  res.status(201).json(await createEntityDefinition(owner, project, body.definition));
}));
router.get("/:projectId/:name", handle(async (req, res, owner, project) => {
  res.json(await getEntityDefinition(owner, project, req.params.name));
}));
router.put("/:projectId/:name", handle(async (req, res, owner, project) => {
  const body = update.parse(req.body);
  res.json(await updateEntityDefinition(owner, project, req.params.name, body.definition, body.revision));
}));
router.delete("/:projectId/:name", handle(async (req, res, owner, project) => {
  const body = remove.parse(req.body);
  await deleteEntityDefinition(owner, project, req.params.name, body.revision);
  res.json({ success: true });
}));

export default router;
