import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { currentLocation, renderApp } from "./renderApp";

function showingParagraph() {
  return screen.getByText((_, element) => element?.tagName === "P" && /Showing\s/.test(element.textContent));
}

async function expectShowing(pattern) {
  await waitFor(() => {
    const node = screen.queryByText(
      (_, element) => element?.tagName === "P" && /Showing\s/.test(element.textContent),
    );
    expect(node).not.toBeNull();
    expect(node.textContent).toMatch(pattern);
  });
}

function resultsList() {
  return screen.getByRole("list", { name: "Restaurants" });
}

describe("restaurant discovery page (API-backed search, filters and pagination)", () => {
  it("lists real restaurants with server pagination instead of dumping everything", async () => {
    const user = userEvent.setup();
    renderApp("/restaurants");
    await expectShowing(/Showing 1–12 of 120 restaurants/);

    const items = within(resultsList()).getAllByRole("listitem");
    expect(items).toHaveLength(12);
    expect(items[0]).toHaveTextContent("Coastal Point 47");

    let pager = screen.getByRole("navigation", { name: "Restaurant pages" });
    expect(pager).toHaveTextContent("Page 1 of 10");
    expect(within(pager).getByRole("button", { name: "Previous page" })).toBeDisabled();

    await user.click(within(pager).getByRole("button", { name: "Next page" }));
    await expectShowing(/Showing 13–24 of 120 restaurants/);
    expect(currentLocation()).toBe("/restaurants?page=2");
    expect(within(resultsList()).getAllByRole("listitem")).toHaveLength(12);
    pager = screen.getByRole("navigation", { name: "Restaurant pages" });
    expect(pager).toHaveTextContent("Page 2 of 10");
    expect(within(pager).getByRole("button", { name: "Previous page" })).toBeEnabled();
  });

  it("searches names, dish names and dish descriptions never match", async () => {
    const user = userEvent.setup();
    renderApp("/restaurants");
    await expectShowing(/Showing 1–12 of 120 restaurants/);

    const search = screen.getByLabelText("Search restaurants, cuisines, cities or dishes");
    await user.type(search, "dosa");
    await expectShowing(/Showing 1–12 of 31 restaurants/);
    expect(currentLocation()).toContain("q=dosa");

    await user.click(screen.getByRole("button", { name: "Clear search" }));
    await expectShowing(/Showing 1–12 of 120 restaurants/);

    await user.type(search, "Grill Cafe 59");
    await expectShowing(/Showing 1–1 of 1 restaurants/);
    expect(within(resultsList()).getByText("Grill Cafe 59")).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "221B Baker Street");
    await expectShowing(/Showing 0 restaurants/);
    expect(await screen.findByText("No kitchens match that craving")).toBeInTheDocument();
    expect(screen.queryByText("Chaat Point 23")).not.toBeInTheDocument();
  });

  it("combines city, cuisine and availability filters on the server, with reset", async () => {
    const user = userEvent.setup();
    renderApp("/restaurants");
    await expectShowing(/Showing 1–12 of 120 restaurants/);

    await user.selectOptions(screen.getByLabelText("Filter by city"), "Pune");
    await expectShowing(/Showing 1–12 of 20 restaurants/);
    await user.selectOptions(screen.getByLabelText("Filter by cuisine"), "Desserts");
    await expectShowing(/Showing 1–4 of 4 restaurants/);
    await user.selectOptions(screen.getByLabelText("Availability"), "open");
    await expectShowing(/Showing 1–4 of 4 restaurants/);

    const names = within(resultsList())
      .getAllByRole("listitem")
      .map((item) => item.querySelector("h3")?.textContent?.trim());
    expect(names.sort()).toEqual(["Chaat Point 23", "Coastal Point 47", "Urban Express 95", "Urban Kitchen 119"]);

    await user.click(screen.getByRole("button", { name: "Reset" }));
    await expectShowing(/Showing 1–12 of 120 restaurants/);
    expect(currentLocation()).toBe("/restaurants");
    expect(screen.getByLabelText("Filter by city")).toHaveValue("all");
  });

  it("filters by closed status, minimum rating, price band and veg-friendly", async () => {
    const user = userEvent.setup();
    renderApp("/restaurants");
    await expectShowing(/Showing 1–12 of 120 restaurants/);

    await user.selectOptions(screen.getByLabelText("Availability"), "closed");
    await expectShowing(/Showing 1–9 of 9 restaurants/);
    expect(within(resultsList()).getByText("Spice Junction 13")).toBeInTheDocument();
    expect(within(resultsList()).getAllByText("Closed now").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Reset" }));
    await expectShowing(/Showing 1–12 of 120 restaurants/);
    await user.selectOptions(screen.getByLabelText("Minimum rating"), "4.5");
    await expectShowing(/Showing 1–12 of 29 restaurants/);

    await user.click(screen.getByRole("button", { name: "Reset" }));
    await expectShowing(/Showing 1–12 of 120 restaurants/);
    await user.selectOptions(screen.getByLabelText("Price band"), "1");
    await expectShowing(/Showing 1–12 of 29 restaurants/);

    await user.click(screen.getByRole("button", { name: "Reset" }));
    await expectShowing(/Showing 1–12 of 120 restaurants/);
    await user.click(screen.getByRole("button", { name: /Veg-friendly/ }));
    await expectShowing(/Showing 1–12 of 91 restaurants/);
  });

  it("honours deep-linked filters, ignores unknown URL values and opens a menu from a card", async () => {
    const user = userEvent.setup();
    renderApp("/restaurants?cuisine=Desserts&city=Pune&status=open");
    await expectShowing(/Showing 1–4 of 4 restaurants/);
    expect(screen.getByLabelText("Filter by city")).toHaveValue("Pune");
    expect(screen.getByLabelText("Filter by cuisine")).toHaveValue("Desserts");
    expect(screen.getByLabelText("Availability")).toHaveValue("open");

    await user.click(screen.getByRole("link", { name: "View Coastal Point 47 menu" }));
    expect(
      await screen.findByRole("heading", { level: 2, name: "What's cooking at Coastal Point 47" }),
    ).toBeInTheDocument();
    expect(currentLocation()).toBe("/restaurants/r047-coastal-point-47");
  });

  it("ignores unknown URL filter values and falls back to the full catalogue", async () => {
    renderApp("/restaurants?city=Atlantis&cuisine=Martian&sort=weird&rating=9&price=7&status=maybe");
    await expectShowing(/Showing 1–12 of 120 restaurants/);
    expect(screen.getByLabelText("Filter by city")).toHaveValue("all");
    expect(screen.getByLabelText("Filter by cuisine")).toHaveValue("all");
    expect(screen.getByLabelText("Sort results")).toHaveValue("recommended");
    expect(screen.getByLabelText("Availability")).toHaveValue("all");
  });
});
