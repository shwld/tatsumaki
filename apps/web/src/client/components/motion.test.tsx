import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ShortcutHelpDialog } from "./shortcut-help-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

describe("motion classes", () => {
  it("animates the content of a popover and of a menu", () => {
    render(
      <>
        <Popover open>
          <PopoverTrigger>popover</PopoverTrigger>
          <PopoverContent>inside popover</PopoverContent>
        </Popover>
        <DropdownMenu open modal={false}>
          <DropdownMenuTrigger>menu</DropdownMenuTrigger>
          <DropdownMenuContent>inside menu</DropdownMenuContent>
        </DropdownMenu>
      </>,
    );

    for (const text of ["inside popover", "inside menu"]) {
      expect(screen.getByText(text)).toHaveClass("ui-popper");
    }
  });

  it("animates a dialog and its backdrop on opening", () => {
    render(<ShortcutHelpDialog open items={[]} onClose={() => {}} />);

    const overlay = screen.getByRole("dialog");
    expect(overlay).toHaveClass("ui-overlay-enter");
    expect(overlay.firstElementChild).toHaveClass("ui-dialog-enter");
    fireEvent.click(overlay);
  });
});
