import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { adminMessages } from "@/lib/admin-messages";
import { DataTable, type DataTableColumn } from "./data-table";

interface Row {
  id: string;
  name: string;
}

const columns: Array<DataTableColumn<Row>> = [
  {
    id: "name",
    header: "نام",
    render: (row) => row.name,
  },
];

const rows: Row[] = [{ id: "row-1", name: "Alpha" }];

describe("DataTable scroll region", () => {
  it("names the horizontal scroll container with the caption and makes it keyboard-scrollable", () => {
    render(
      <DataTable
        columns={columns}
        rows={rows}
        getRowKey={(row) => row.id}
        caption="جدول کاربران"
      />,
    );

    const region = screen.getByRole("region", { name: "جدول کاربران" });

    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it("falls back to the shared table label when no caption is provided", () => {
    render(
      <DataTable
        columns={columns}
        rows={rows}
        getRowKey={(row) => row.id}
      />,
    );

    const region = screen.getByRole("region", {
      name: adminMessages.tableLabel,
    });

    expect(region).toHaveAttribute("tabindex", "0");
  });
});
