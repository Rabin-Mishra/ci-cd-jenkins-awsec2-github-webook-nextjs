import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Home from "@/app/page";

afterEach(cleanup);

describe("home page", () => {
  it("states what the project demonstrates", () => {
    render(<Home />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Jenkins CI/CD to AWS EC2" }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Pipeline stages" })).toBeTruthy();
    expect(screen.getByText("Health check")).toBeTruthy();
  });

  it("no longer shows the create-next-app deploy button", () => {
    render(<Home />);

    expect(screen.queryByText(/deploy now/i)).toBeNull();
    for (const link of screen.getAllByRole("link")) {
      expect(link.getAttribute("href")).not.toMatch(/vercel\.com/);
    }
  });
});
