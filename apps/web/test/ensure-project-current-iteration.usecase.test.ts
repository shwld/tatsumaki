import { err, ok } from "neverthrow";
import { describe, expect, it, vi } from "vitest";
import { createEnsureProjectCurrentIteration } from "../src/application/usecases/manage-iterations";

const current = {
  id: "iter-1",
  startDate: "2000-01-01",
  endDate: "2999-01-01",
};
const project = { sprintDurationDays: 14, iterationStartDay: 1 };

describe("createEnsureProjectCurrentIteration", () => {
  it("uses the iteration another writer created when its own insert fails", async () => {
    const projectRepository = {
      findById: vi.fn().mockResolvedValue(ok(project)),
    };
    const iterationRepository = {
      list: vi
        .fn()
        .mockResolvedValueOnce(ok([]))
        .mockResolvedValue(ok([current])),
      findLatest: vi.fn().mockResolvedValue(ok(null)),
      create: vi.fn().mockResolvedValue(err("ITERATION_REPOSITORY_ERROR")),
    };

    const result = await createEnsureProjectCurrentIteration(
      projectRepository as never,
      iterationRepository as never,
    )("project-1");

    expect(result._unsafeUnwrap()).toEqual(current);
  });

  it("does not touch future iterations while a current one exists", async () => {
    const iterationRepository = {
      list: vi.fn().mockResolvedValue(ok([current])),
      findLatest: vi.fn(),
      create: vi.fn(),
    };

    await createEnsureProjectCurrentIteration(
      { findById: vi.fn() } as never,
      iterationRepository as never,
    )("project-1");

    expect(iterationRepository.findLatest).not.toHaveBeenCalled();
    expect(iterationRepository.create).not.toHaveBeenCalled();
  });
});
