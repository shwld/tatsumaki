import {
  createEnsureProjectCurrentIteration,
  type EnsureProjectCurrentIteration,
} from "../../application/usecases/manage-iterations";
import { D1IterationRepository } from "../../infrastructure/db/repositories/d1-iteration-repository";
import { D1ProjectRepository } from "../../infrastructure/db/repositories/d1-project-repository";

export function d1EnsureCurrentIteration(
  db: D1Database,
): EnsureProjectCurrentIteration {
  return createEnsureProjectCurrentIteration(
    new D1ProjectRepository(db),
    new D1IterationRepository(db),
  );
}
