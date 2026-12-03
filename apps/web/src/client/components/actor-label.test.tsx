import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { i18n } from "../i18n/config";
import { ActorLabel } from "./actor-label";

const alice = {
  id: "u1",
  displayName: "Alice",
  profileResolved: true,
  avatarUrl: "https://example.com/a.png",
  gravatarUrl: null,
};

describe("ActorLabel", () => {
  it("renders the member avatar and name", () => {
    render(<ActorLabel member={alice} actorName="old-name" />);

    expect(screen.getByRole("img", { name: "Alice" })).toHaveAttribute(
      "src",
      "https://example.com/a.png",
    );
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("falls back to initials with the stored readable name when unresolved", () => {
    render(<ActorLabel member={undefined} actorName="Alice Bob" />);

    expect(screen.getByLabelText("Alice Bob")).toHaveTextContent("AB");
    expect(screen.getByText("Alice Bob")).toBeInTheDocument();
  });

  it("treats a member without a resolved profile as unresolved", () => {
    render(
      <ActorLabel
        member={{
          ...alice,
          displayName: null,
          avatarUrl: null,
        }}
        actorName={null}
      />,
    );

    expect(screen.getByLabelText("不明なユーザー")).toHaveTextContent("?");
  });

  it("keeps a resolved member whose chosen name equals the placeholder", () => {
    render(
      <ActorLabel
        member={{ ...alice, displayName: "不明なユーザー", avatarUrl: null }}
        actorName={null}
      />,
    );

    expect(screen.getByLabelText("不明なユーザー")).toHaveTextContent("不");
  });

  it.each([
    ["email", "alice@example.com"],
    ["uuid", "123e4567-e89b-12d3-a456-426614174000"],
    ["ulid", "01KN9P32R248P2PK1413DKQQG5"],
    ["provider id", "github|author"],
    ["empty", "  "],
    ["null", null],
  ])("shows the unknown-user label for %s actorName", (_, actorName) => {
    render(<ActorLabel member={undefined} actorName={actorName} />);

    expect(screen.getByText("不明なユーザー")).toBeInTheDocument();
    expect(screen.getByLabelText("不明なユーザー")).toHaveTextContent("?");
    expect(screen.queryByText("alice@example.com")).not.toBeInTheDocument();
  });
});

describe("ActorLabel with an AI agent", () => {
  it.each([
    ["claude-code", "Claude Code 経由", "claude-code"],
    ["codex", "Codex 経由", "codex"],
    ["copilot-cli", "GitHub Copilot CLI 経由", "copilot-cli"],
    ["cursor", "Cursor 経由", "cursor"],
    ["my-agent", "my-agent 経由", "unknown"],
    ["constructor", "constructor 経由", "unknown"],
  ])("marks %s on the unchanged actor", (agentName, label, icon) => {
    render(
      <ActorLabel member={alice} actorName={null} agentName={agentName} />,
    );

    expect(screen.getByRole("img", { name: "Alice" })).toHaveAttribute(
      "src",
      alice.avatarUrl,
    );
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: label })).toHaveAttribute(
      "data-agent",
      icon,
    );
  });

  it.each([null, undefined])("shows only the actor for %s", (agentName) => {
    render(
      <ActorLabel member={alice} actorName={null} agentName={agentName} />,
    );

    expect(screen.getAllByRole("img")).toHaveLength(1);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each([
    "{Enter}",
    "pointer",
  ])("shows the agent name as text on %s", async (input) => {
    const user = userEvent.setup();
    render(<ActorLabel member={alice} actorName={null} agentName="my-agent" />);
    expect(screen.queryByText("my-agent 経由")).not.toBeInTheDocument();

    if (input === "pointer") {
      await user.click(screen.getByRole("button"));
    } else {
      await user.tab();
      await user.keyboard(input);
    }

    expect(
      screen.getByRole("dialog", { name: "my-agent 経由" }),
    ).toHaveTextContent("my-agent 経由");
  });

  it("describes the agent in English", async () => {
    await i18n.changeLanguage("en");
    render(<ActorLabel member={alice} actorName={null} agentName="codex" />);

    expect(
      screen.getByRole("button", { name: "Via Codex" }),
    ).toBeInTheDocument();
    await i18n.changeLanguage("ja");
  });
});
