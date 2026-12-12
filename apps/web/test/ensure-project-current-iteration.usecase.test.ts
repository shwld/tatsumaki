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
      list: vi.fn().mockResolvedValue(ok([])),
      findLatest: vi
        .fn()
        .mockResolvedValueOnce(ok(null))
        .mockResolvedValue(ok(current)),
      create: vi.fn().mockResolvedValue(err("ITERATION_REPOSITORY_ERROR")),
    };

    const result = await createEnsureProjectCurrentIteration(
      projectRepository as never,
      iterationRepository as never,
    )("project-1");

    expect(result._unsafeUnwrap()).toEqual(current);
  });

  it("continues catching up after conflicting on an intermediate iteration", async () => {
    const behind = {
      id: "old",
      startDate: "2000-01-01",
      endDate: "2000-01-15",
    };
    const ahead = { id: "mid", startDate: "2000-01-15", endDate: "2000-01-29" };
    const iterationRepository = {
      list: vi.fn().mockResolvedValue(ok([behind])),
      findLatest: vi
        .fn()
        .mockResolvedValueOnce(ok(behind))
        .mockResolvedValueOnce(ok(ahead))
        .mockResolvedValue(ok(current)),
      create: vi.fn().mockResolvedValue(err("ITERATION_DATE_OVERLAP_ERROR")),
    };

    const result = await createEnsureProjectCurrentIteration(
      { findById: vi.fn().mockResolvedValue(ok(project)) } as never,
      iterationRepository as never,
    )("project-1");

    expect(result._unsafeUnwrap()).toEqual(current);
  });

  it("gives up when a failed insert leaves nothing further to continue from", async () => {
    const iterationRepository = {
      list: vi.fn().mockResolvedValue(ok([])),
      findLatest: vi.fn().mockResolvedValue(ok(null)),
      create: vi.fn().mockResolvedValue(err("ITERATION_REPOSITORY_ERROR")),
    };

    const result = await createEnsureProjectCurrentIteration(
      { findById: vi.fn().mockResolvedValue(ok(project)) } as never,
      iterationRepository as never,
    )("project-1");

    expect(result._unsafeUnwrapErr()).toBe("ITERATION_REPOSITORY_ERROR");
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
