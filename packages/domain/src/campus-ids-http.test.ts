import { describe, expect, it } from "vitest";

import { campusIdsResultHtml, campusIdsStartHtml, isCampusIdsPath } from "./campus-ids-http.js";

describe("campus ids html", () => {
  it("never embeds ids.xidian.edu.cn inside a mock start page", () => {
    const html = campusIdsStartHtml({ state: "abc", mock: true });
    expect(html).toContain("ticket=mock_student");
    expect(html).not.toContain("https://ids.xidian.edu.cn");
    expect(html).toContain("不要在小程序 web-view");
  });

  it("result pages do not include student numbers or tickets", () => {
    const html = campusIdsResultHtml({ ok: true, intent: "bind" });
    expect(html).toContain("西电认证已完成");
    expect(html).not.toContain("180102");
    expect(html).not.toContain("ST-");
    expect(isCampusIdsPath("/campus-ids/callback")).toBe(true);
  });

  it("sets a state cookie so CAS can return to a fixed service URL", async () => {
    const { MemoryCampusIdsStore } = await import("./campus-ids.js");
    const { handleCampusIdsHttp } = await import("./campus-ids-http.js");
    const result = await handleCampusIdsHttp(
      { httpMethod: "GET", path: "/campus-ids", queryStringParameters: { state: "tok" } },
      {
        now: () => 1,
        store: new MemoryCampusIdsStore(),
        service: "https://example.test/campus-ids/callback",
        schoolId: "sch_xidian",
        stateSecret: "campus-test-secret-that-is-32b!!",
        campusIdSecret: "campus-test-secret-that-is-32b!!",
        encryptLegalName: (name) => name,
        allowMock: true,
      },
    );
    expect(result.headers["Set-Cookie"]).toContain("dd_ids_state=");
    expect(result.body).toContain("模拟学生登录");
  });
});
