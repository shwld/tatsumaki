import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthErrorProvider } from "../contexts/auth-error-context";
import { i18n } from "../i18n/config";
import { LabelMultiSelect } from "./label-multi-select";

const labels = [
  {
    __typename: "ProjectLabel" as const,
    id: "label-1",
    projectId: "project-1",
    name: "urgent",
    color: "#ef4444",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

function renderSelect(
  props: { selectedLabelIds: string[]; disabled?: boolean },
  onChange = vi.fn(),
) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthErrorProvider>
        <LabelMultiSelect
          projectId="project-1"
          projectLabels={labels}
          onSelectedLabelIdsChange={onChange}
          {...props}
        />
      </AuthErrorProvider>
    </QueryClientProvider>,
  );
  return onChange;
}

describe("LabelMultiSelect", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ja");
  });

  it("keeps the remove control outside the open control", () => {
    const onChange = renderSelect({ selectedLabelIds: ["label-1"] });

    const remove = screen.getByRole("button", { name: "urgent を削除" });
    const open = screen.getByRole("button", { name: "ラベルを選択" });
    expect(open).not.toContainElement(remove);

    fireEvent.click(remove);
    expect(onChange).toHaveBeenCalledWith([]);
    expect(screen.queryByText("新しいラベルを追加")).toBeNull();
  });

  it("disables the open control and hides removal when disabled", () => {
    renderSelect({ selectedLabelIds: ["label-1"], disabled: true });

    expect(screen.getByRole("button", { name: "ラベルを選択" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "urgent を削除" })).toBeNull();
  });

  it("uses the shared disabled button tokens instead of an opacity fade", () => {
    renderSelect({ selectedLabelIds: [], disabled: true });

    const open = screen.getByRole("button", { name: "ラベルを選択" });
    expect(open).toHaveClass("ui-button");
    expect(open.className).not.toContain("opacity-50");
  });
});
