import { createSheetCollection } from "./collection";
import type { Customer, CustomerType } from "@/lib/store/types";

/** Customers live on the Materials & Suppliers tab, as "Customer" rows (see ./layout). */
const HEADER = ["id", "name", "address", "mobile", "email", "customerType", "notes", "createdAt", "deletedAt"];

const TYPES: CustomerType[] = ["walk_in", "reseller", "distributor", "business", "other"];

export const customersCollection = createSheetCollection<Customer>({
  sheetName: "Materials & Suppliers",
  section: "Customer",
  header: HEADER,
  idColumn: "id",
  deletedColumn: "deletedAt",
  toRow: (c) => [c.id, c.name, c.address, c.mobile, c.email, c.customerType, c.notes, c.createdAt, ""],
  fromRow: ([id, name, address, mobile, email, customerType, notes, createdAt]) =>
    id
      ? {
          id,
          name: name ?? "",
          address: address ?? "",
          mobile: mobile ?? "",
          email: email ?? "",
          customerType: TYPES.includes(customerType as CustomerType) ? (customerType as CustomerType) : "other",
          notes: notes ?? "",
          createdAt: createdAt || new Date(0).toISOString(),
        }
      : null,
});
