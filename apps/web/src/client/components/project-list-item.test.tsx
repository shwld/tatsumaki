import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { ProjectListItem } from "./project-list-item";

import type { Project } from "../types/project";

const project: Project = {
  id: "p1",
  name: "Test Project",
  description: "",
  isPublic: false,
  timezone: "Asia/Tokyo",
  sprintDurationDays: 14 as const,
  pointScaleType: "fibonacci" as const,
  customPointScale: null,
  estimateBugs: false,
  estimateChores: false,
  iterationStartDay: 1 as const,
  acceptancePolicy: "anyone",
  currentUserRole: "owner" as const,
};

describe("ProjectListItem", () => {
  it("renders project name and sprint duration", () => {
    render(
      <MemoryRouter>
        <ProjectListItem project={project} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Test Project")).toBeInTheDocument();
    expect(screen.getByText(/14日間/)).toBeInTheDocument();
  });

  it("opens the board from the project name", () => {
    render(
      <MemoryRouter>
        <ProjectListItem project={project} />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Test Project" })).toHaveAttribute(
      "href",
      "/projects/p1",
    );
  });

  it("groups the secondary actions with their destinations", () => {
    render(
      <MemoryRouter>
        <ProjectListItem project={project} />
      </MemoryRouter>,
    );

    const actions = within(
      screen.getByRole("group", { name: "Test Project の操作" }),
    ).getAllByRole("link");

    expect(
      actions.map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["メンバー管理", "/projects/p1/members"],
      ["設定", "/projects/p1/settings"],
      ["ベロシティ", "/projects/p1/velocity"],
      ["Artifacts", "/projects/p1/artifacts"],
    ]);
  });

  it.each([
    ["owner", "オーナー"],
    ["member", "メンバー"],
    ["viewer", "閲覧者"],
  ] as const)("shows the translated %s role", (role, label) => {
    render(
      <MemoryRouter>
        <ProjectListItem project={{ ...project, currentUserRole: role }} />
      </MemoryRouter>,
    );

    expect(screen.getByText(`あなたの役割: ${label}`)).toBeInTheDocument();
  });

  it("hides role when absent", () => {
    render(
      <MemoryRouter>
        <ProjectListItem project={{ ...project, currentUserRole: undefined }} />
      </MemoryRouter>,
    );

    expect(screen.queryByText(/あなたの役割/)).not.toBeInTheDocument();
  });
});
