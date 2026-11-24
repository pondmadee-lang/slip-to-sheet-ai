import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DepWdImport } from "./DepWdImport";

vi.mock("@tanstack/react-start", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-start")>();
  return { ...actual, useServerFn: (fn: unknown) => fn };
});

it("offers the two one-click bookmarklets beside the old paste flow", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DepWdImport accounts={[]} tabs={["16/10/69"]} today="16/10/69" onDone={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "ดึงยอดรายการฝาก - ถอน" }));
  await waitFor(() =>
    expect(screen.getByRole("link", { name: "ฝาก" }).getAttribute("href")).toContain(
      "/bo-push?kind=deposit",
    ),
  );
  const withdraw = screen.getByRole("link", { name: "ถอน" });
  expect(withdraw.getAttribute("href")).toContain(
    `${window.location.origin}/bo-push?kind=withdraw`,
  );
  expect(withdraw.getAttribute("href")).not.toContain("APP_PASSWORD");
  expect(screen.getByRole("link", { name: /ฝากปกติ/ })).toBeInTheDocument();
  expect(screen.getByText(/ไม่ต้องกลับมากดบันทึก/)).toBeInTheDocument();
});
