import { ReportCreateResultSchema, type ReportCreateInput } from "@dormdeal/contracts";

import { api } from "./runtime";

export function createReport(input: ReportCreateInput) {
  return api.request("report.create", input, {
    decode: (row) => ReportCreateResultSchema.parse(row),
  });
}
