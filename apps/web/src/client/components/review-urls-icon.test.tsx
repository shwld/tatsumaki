import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../i18n/config";
import { ReviewUrlsIcon } from "./review-urls-icon";

const pull = (number: number) => ({
  type: "github" as const,
  url: `https://github.com/acme/app/pull/${number}`,
});

describe("ReviewUrlsIcon", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ja");
  });

  it("renders nothing without a URL", () => {
    const { container } = render(<ReviewUrlsIcon reviewUrls={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("is a link to the only URL and shows it on focus", () => {
    render(<ReviewUrlsIcon reviewUrls={[pull(1)]} />);
    const link = screen.getByRole("link", {
      name: `レビュー URL を開く: ${pull(1).url}`,
    });
    expect(link).toHaveAttribute("href", pull(1).url);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    fireEvent.focus(link);
    expect(screen.getByText(pull(1).url)).toBeInTheDocument();
    fireEvent.keyDown(link, { key: "Escape" });
    expect(screen.queryByText(pull(1).url)).not.toBeInTheDocument();
  });

  it("shows the number of URLs and lists them all in a popover", () => {
    const opened = vi.fn();
    render(
      // Stands for the card header that opens on click.
      // biome-ignore lint/a11y/noStaticElementInteractions: test wrapper
      // biome-ignore lint/a11y/useKeyWithClickEvents: test wrapper
      <div onClick={opened}>
        <ReviewUrlsIcon reviewUrls={[pull(1), pull(2)]} />
      </div>,
    );
    const button = screen.getByRole("button", { name: "レビュー URL 2 件" });
    expect(button).toHaveTextContent("2");
    fireEvent.focus(button);
    expect(screen.getByText("レビュー URL 2 件")).toBeInTheDocument();

    fireEvent.click(button);
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual([pull(1).url, pull(2).url]);

    opened.mockClear();
    fireEvent.click(screen.getByRole("list"));
    expect(opened).not.toHaveBeenCalled();
  });
});
