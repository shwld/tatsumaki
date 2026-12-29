import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProjectPage } from "./project-page";

describe("ProjectPage", () => {
  it("keeps the heading for assistive technology only", () => {
    render(
      <ProjectPage title="Sample">
        <p>body</p>
      </ProjectPage>,
    );

    expect(screen.getByRole("heading", { name: "Sample" })).toHaveClass(
      "sr-only",
    );
    expect(screen.getByText("body")).toBeInTheDocument();
    const main = screen.getByRole("main");
    expect(main).toHaveClass("px-2", "py-2");
    expect(main.className).not.toMatch(/max-w-/);
  });

  it("centers the heading, actions and body in one readable column", () => {
    render(
      <ProjectPage title="Sample" actions={<button type="button">Act</button>}>
        <p>body</p>
      </ProjectPage>,
    );

    const column = screen.getByRole("main").firstElementChild;
    expect(column).toHaveClass("mx-auto", "w-full", "max-w-3xl");
    expect(column).toContainElement(screen.getByRole("heading"));
    expect(column).toContainElement(screen.getByRole("button"));
    expect(column).toContainElement(screen.getByText("body"));
  });

  it("does not limit the column when full is requested", () => {
    render(
      <ProjectPage title="Sample" width="full">
        <p>body</p>
      </ProjectPage>,
    );

    const column = screen.getByRole("main").firstElementChild;
    expect(column?.className).toBe("");
  });

  it("renders the actions area when provided", () => {
    render(
      <ProjectPage title="Sample" actions={<button type="button">Act</button>}>
        <p>body</p>
      </ProjectPage>,
    );

    expect(screen.getByRole("button", { name: "Act" })).toBeInTheDocument();
  });
});
