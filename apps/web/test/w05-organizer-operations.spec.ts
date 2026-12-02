import { test, expect, type Page } from "@playwright/test";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
// Đăng nhập thật bằng tài khoản seed, phản hồi API W05 dùng fixture.
const API = process.env.W05_API_URL || "http://localhost:4000/api/v1";
async function captureEvidence(page: Page, file: string) {
  if (process.env.W05_CAPTURE_EVIDENCE !== "1") return;
  const folder = resolve(
    test.info().project.testDir,
    "../../../docs/evidence/w05-fe1",
  );
  await mkdir(folder, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: join(folder, file),
    fullPage: true,
    animations: "disabled",
    style:
      "nextjs-portal, .tsqd-parent-container { display: none !important; }",
  });
}
async function choose(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
async function pickDay(page: Page, label: string, day: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page
    .getByRole("dialog", { name: "Lịch chọn ngày" })
    .getByRole("button", { name: day, exact: true })
    .first()
    .click();
}

const eventId = "10000000-0000-4000-8000-000000000001",
  secondId = "10000000-0000-4000-8000-000000000002";
const gateId = "20000000-0000-4000-8000-000000000001",
  secondGate = "20000000-0000-4000-8000-000000000002";
const staffId = "30000000-0000-4000-8000-000000000001",
  assignmentId = "31000000-0000-4000-8000-000000000001",
  jobId = "40000000-0000-4000-8000-000000000001";
const stamp = "2026-11-06T10:00:00+07:00",
  base = "**/api/v1/organizer/events",
  staffBase = "**/api/v1/organizer/staff",
  exportBase = `${base}/${eventId}/reports/exports`;
const meta = { page: 1, limit: 20, hasMore: false };
const staff = {
  id: staffId,
  fullName: "Nhân viên A",
  email: "staff@example.com",
  phone: null,
  status: "ACTIVE",
  createdAt: stamp,
};
const report = {
  summary: {
    event_id: eventId,
    organizer_id: staffId,
    title: "Sự kiện W05",
    total_sold_tickets: "3",
    total_checked_in_tickets: "2",
    total_cancelled_tickets: "1",
    gross_revenue: "2100000",
    paid_revenue: "1800000",
    total_refunded_amount: "200000",
    net_revenue: "1600000",
    checkin_percentage: "66.67",
    refreshed_at: stamp,
  },
  sales: [
    {
      ticket_type_id: gateId,
      ticket_type_name: "VIP",
      sale_date: "2026-11-06",
      total_sold_tickets: "3",
      total_checked_in_tickets: "2",
      paid_revenue: "1800000",
      refreshed_at: stamp,
    },
  ],
  analytics: {
    cancellationPercentage: 25,
    fees: {
      status: "NOT_CONFIGURED",
      platformFee: null,
      gatewayFee: null,
      netPayout: null,
    },
  },
  period: {
    fromDate: "2026-11-01",
    toDate: "2026-11-06",
    ticketTypeId: null,
    voucherCode: null,
    timezone: "Asia/Ho_Chi_Minh",
    refundBasis: "COMPLETION_DATE",
    ticketBasis: "PAYMENT_DATE_CURRENT_STATUS",
  },
};
const job = {
  id: jobId,
  status: "PENDING",
  format: "xlsx",
  createdAt: stamp,
  expiresAt: null as string | null,
  fromDate: "2026-11-01",
  toDate: "2026-11-06",
  ticketTypeId: null,
  voucherCode: null,
  errorMessage: null,
  downloadUrl: null as string | null,
};
let session: { accessToken: string; user: object };
test.beforeAll(async ({ request }) => {
  const r = await request.post(`${API}/auth/login`, {
    data: { email: "organizer@tickethub.vn", password: "Password123!" },
  });
  expect(r.ok()).toBeTruthy();
  session = (await r.json()).data;
});
test.beforeEach(async ({ page, context }) => {
  await page.clock.setSystemTime(new Date("2026-11-06T12:00:00+07:00"));
  await context.addCookies([
    {
      name: "accessToken",
      value: session.accessToken,
      url: "http://localhost:3000",
    },
  ]);
  await page.addInitScript(
    (user) => localStorage.setItem("tickethub_user", JSON.stringify(user)),
    session.user,
  );
  await page.route(base, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: {
          items: [
            { id: eventId, title: "Sự kiện W05" },
            { id: secondId, title: "Sự kiện thứ hai" },
          ],
        },
      },
    }),
  );
  await page.route(`${base}/${eventId}`, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: { id: eventId, ticketTypes: [{ id: gateId, name: "VIP" }] },
      },
    }),
  );
  await page.route(`${exportBase}?*`, (r) =>
    r.fulfill({ json: { success: true, data: [], meta } }),
  );
});
async function staffFixture(page: Page) {
  let account = { ...staff };
  let assigned: string | null = gateId;
  const changes: { path: string; body: unknown }[] = [];
  await page.route(`${staffBase}?*`, (r) =>
    r.fulfill({ json: { success: true, data: [account], meta } }),
  );
  await page.route(staffBase, (r) => {
    const body = r.request().postDataJSON();
    changes.push({ path: "create", body });
    account = { ...account, ...body };
    return r.fulfill({ status: 201, json: { success: true, data: account } });
  });
  await page.route(`${staffBase}/${staffId}`, (r) => {
    const body = r.request().postDataJSON();
    changes.push({ path: "update", body });
    account = { ...account, ...body };
    return r.fulfill({ json: { success: true, data: account } });
  });
  await page.route(`${base}/${eventId}/gates?*`, (r) => {
    const p = Number(new URL(r.request().url()).searchParams.get("page"));
    return r.fulfill({
      json: {
        success: true,
        data: [
          {
            id: p === 1 ? gateId : secondGate,
            name: p === 1 ? "Cổng A" : "Cổng B",
            locationDesc: null,
          },
        ],
        meta: { page: p, limit: 100, hasMore: p === 1 },
      },
    });
  });
  await page.route(`${base}/${eventId}/staff?*`, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: assigned
          ? [
              {
                id: assignmentId,
                userId: staffId,
                fullName: account.fullName,
                email: account.email,
                status: account.status,
                gateId: assigned,
              },
            ]
          : [],
        meta: { ...meta, limit: 100 },
      },
    }),
  );
  await page.route(`${base}/${eventId}/staff`, (r) => {
    const body = r.request().postDataJSON();
    assigned = body.gateId;
    changes.push({ path: "assign", body });
    return r.fulfill({
      json: {
        success: true,
        data: {
          id: assignmentId,
          eventId,
          ...body,
          staffRole: "GATE_SCANNER",
          createdAt: stamp,
        },
      },
    });
  });
  await page.route(`${base}/${eventId}/staff/${staffId}`, (r) => {
    assigned = null;
    changes.push({ path: "unassign", body: null });
    return r.fulfill({ json: { success: true, data: { removed: true } } });
  });
  return changes;
}
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function openExports(page: Page) {
  await button(page, "Xuất báo cáo").click();
  return page.getByRole("dialog", { name: "Xuất báo cáo" });
}
async function reportFixture(page: Page) {
  await page.route(`${base}/${eventId}/reports?*`, (r) =>
    r.fulfill({ json: { success: true, data: report } }),
  );
}

test("PR49 nhân viên: phân trang cổng, gán bằng userId, bỏ phân công, khóa và tạo tài khoản riêng", async ({
  page,
}) => {
  const changes = await staffFixture(page);
  await page.goto("/organizer/staff");
  await expect(page.getByText("Nhân viên A", { exact: true })).toBeVisible();
  await captureEvidence(page, "staff-management.png");
  const gatePicker = page.getByRole("combobox", {
    name: "Cổng của Nhân viên A",
  });
  await gatePicker.click();
  await expect(
    page.getByRole("option", { name: "Cổng A", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByRole("option", { name: "Cổng B", exact: true }).click();
  await expect.poll(() => changes.length).toBe(1);
  expect(changes[0]).toEqual({
    path: "assign",
    body: { userId: staffId, gateId: secondGate },
  });
  await expect(gatePicker).toBeEnabled();
  await gatePicker.click();
  await gatePicker.press("Home");
  await gatePicker.press("Enter");
  await expect.poll(() => changes.length).toBe(2);
  expect(changes[1].path).toBe("unassign");
  await button(page, "Nhân viên A").click();
  await button(page, "Đóng").click();
  expect(changes).toHaveLength(2);
  await button(page, "Nhân viên A").click();
  await button(page, "Khóa tài khoản").click();
  await expect(page.getByText("Đã khóa", { exact: true })).toBeVisible();
  expect(changes[2]).toEqual({ path: "update", body: { status: "LOCKED" } });
  await button(page, "Nhân viên A").click();
  await button(page, "Mở khóa").click();
  await expect(page.getByText("Đã khóa", { exact: true })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Thêm nhân viên", exact: true })
    .click();
  await page.getByLabel("Họ tên", { exact: true }).fill("Nhân viên mới");
  await page.getByLabel("Email", { exact: true }).fill("new@example.com");
  await page.getByLabel("Mật khẩu ban đầu").fill("LongPassword123!");
  await page
    .getByRole("button", { name: "Tạo tài khoản", exact: true })
    .click();
  await expect(
    page.getByText(
      "Đã tạo tài khoản. Chọn cổng ở danh sách để phân công vào sự kiện.",
    ),
  ).toBeVisible();
  expect(changes.at(-1)).toEqual({
    path: "create",
    body: {
      fullName: "Nhân viên mới",
      email: "new@example.com",
      password: "LongPassword123!",
      phone: "",
    },
  });
});
test("PR49 bộ lọc strict, tiền dạng chuỗi, hoàn âm không bị gán thành 0", async ({
  page,
}) => {
  const queries: string[] = [];
  await page.route(`${base}/${eventId}/reports?*`, (r) => {
    queries.push(r.request().url());
    return r.fulfill({
      json: {
        success: true,
        data: {
          ...report,
          summary: {
            ...report.summary,
            net_revenue: "-500000",
            total_refunded_amount: "2300000",
          },
        },
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/organizer/events/${eventId}/stats`);
  await expect(page.getByText(/-500\.000/)).toBeVisible();
  expect(new URL(queries[0]!).search).toBe("");
  await expect(button(page, "Từ đầu")).toHaveAttribute("aria-pressed", "true");
  await button(page, "7 ngày").click();
  await expect
    .poll(() => Object.fromEntries(new URL(queries.at(-1)!).searchParams))
    .toEqual({ fromDate: "2026-10-31", toDate: "2026-11-06" });
  // Về "Từ đầu" để lịch trong hộp thoại mở ở tháng hiện tại.
  await button(page, "Từ đầu").click();
  await button(page, "Tùy chọn").click();
  const dialog = page.getByRole("dialog", { name: "Lọc báo cáo" });
  await page.getByLabel("Mã voucher", { exact: true }).fill(" summer ");
  const type = page.getByRole("combobox", { name: "Hạng vé", exact: true });
  await type.click();
  await expect(page.getByRole("option", { name: "VIP" })).toBeInViewport();
  await type.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel("Mã voucher", { exact: true })).toHaveValue(
    " summer ",
  );
  await pickDay(page, "Từ ngày", "2");
  await pickDay(page, "Đến ngày", "6");
  await choose(page, "Hạng vé", "VIP");
  await button(page, "Áp dụng").click();
  await expect
    .poll(() => Object.fromEntries(new URL(queries.at(-1)!).searchParams))
    .toEqual({
      fromDate: "2026-11-02",
      toDate: "2026-11-06",
      ticketTypeId: gateId,
      voucherCode: "SUMMER",
    });
  await expect(button(page, "Tùy chọn")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.getByText("02/11/2026 đến 06/11/2026", { exact: false }),
  ).toBeVisible();
});
test("PR49 xuất XLSX nền, khôi phục sau F5, tải bằng Bearer qua endpoint tương đối", async ({
  page,
}) => {
  await reportFixture(page);
  let jobs: (typeof job)[] = [];
  let complete = false;
  let body: object | null = null;
  await page.route(`${exportBase}?*`, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: jobs.map((j) => ({
          ...j,
          status: complete ? "COMPLETED" : "PROCESSING",
          downloadUrl: complete
            ? `/api/v1/organizer/events/${eventId}/reports/exports/${jobId}/download`
            : null,
        })),
        meta,
      },
    }),
  );
  await page.route(exportBase, (r) => {
    body = r.request().postDataJSON();
    jobs = [{ ...job, ...body }];
    return r.fulfill({ status: 202, json: { success: true, data: jobs[0] } });
  });
  await page.route(`${exportBase}/${jobId}`, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: {
          ...job,
          status: "COMPLETED",
          downloadUrl: `/api/v1/organizer/events/${eventId}/reports/exports/${jobId}/download`,
        },
      },
    }),
  );
  await page.route(`${exportBase}/${jobId}/download`, (r) => {
    expect(r.request().headers().authorization).toBe(
      `Bearer ${session.accessToken}`,
    );
    return r.fulfill({
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      body: Buffer.from("PK-test-workbook"),
    });
  });
  await page.goto("/organizer/dashboard");
  await expect(
    page.getByRole("region", { name: "Tổng quan doanh thu" }),
  ).toContainText("3 vé");
  await captureEvidence(page, "revenue-dashboard.png");
  let dialog = await openExports(page);
  await choose(page, "Định dạng báo cáo", "Excel (.xlsx)");
  await button(page, "Tạo tệp").click();
  await expect(dialog.getByText("Đang tạo tệp", { exact: true })).toBeVisible();
  expect(body).toEqual({ format: "xlsx" });
  await page.reload();
  dialog = await openExports(page);
  await expect(dialog.getByText("Đang tạo tệp", { exact: true })).toBeVisible();
  complete = true;
  await expect(page.getByRole("button", { name: /^Tải báo cáo/ })).toBeEnabled({
    timeout: 10000,
  });
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Tải báo cáo/ }).click();
  const file = await pending;
  expect(file.suggestedFilename()).toBe(`event-report-${jobId}.xlsx`);
  expect((await readFile((await file.path())!)).toString()).toBe(
    "PK-test-workbook",
  );
});
test("PR49 API thiếu không giả số liệu", async ({ page }) => {
  await page.route(`${base}/${eventId}/reports?*`, (r) =>
    r.fulfill({ status: 404, json: { statusCode: 404, message: "Not Found" } }),
  );
  await page.goto("/organizer/dashboard");
  await expect(
    page.getByRole("alert").filter({ hasText: "Chưa tải được dữ liệu này" }),
  ).toBeVisible();
  await expect(
    page.getByText("Doanh thu sau hoàn tiền", { exact: true }),
  ).toHaveCount(0);
});
test("PR49 giám sát gồm cả lượt từ chối, tự poll và cảnh báo snapshot cũ", async ({
  page,
}) => {
  let advanced = false,
    fail = false;
  await page.route(`${base}/${eventId}/checkins/summary`, (r) =>
    fail
      ? r.fulfill({ status: 503, json: { message: "Máy chủ tạm ngừng" } })
      : r.fulfill({
          json: {
            success: true,
            data: {
              eventId,
              generatedAt: stamp,
              suggestedPollIntervalMs: 5000,
              summary: {
                validTickets: 4,
                checkedInTickets: advanced ? 3 : 2,
                remainingTickets: advanced ? 1 : 2,
                successfulAttempts: 3,
                rejectedAttempts: 1,
                checkinPercentage: advanced ? 75 : 50,
              },
              gates: [
                {
                  gateId,
                  gateName: "Cổng A",
                  checkedInTickets: 2,
                  activeAssignedStaff: 1,
                  successfulAttempts: 3,
                  rejectedAttempts: 1,
                  lastScanAt: stamp,
                },
              ],
              timelineLast24Hours: [],
            },
          },
        }),
  );
  await page.route(`${base}/${eventId}/checkins?*`, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: [
          {
            id: jobId,
            gateId,
            staffId,
            staffName: "Trần Soát Vé",
            method: "QR",
            outcome: "REJECTED",
            reason: null,
            errorCode: "TICKET_ALREADY_USED",
            checkedInAt: stamp,
          },
        ],
        meta,
      },
    }),
  );
  await page.goto("/organizer/gate-monitor");
  const history = page.getByRole("list", { name: "Lượt quét gần đây" });
  await expect(history.getByRole("listitem")).toContainText(
    /Vé đã được sử dụng.*Cổng A.*Trần Soát Vé/,
  );
  await expect(history.getByText("TICKET_ALREADY_USED")).toHaveCount(0);
  await captureEvidence(page, "gate-monitor.png");
  const overview = page.getByRole("region", { name: "Tổng quan vào cổng" });
  await expect(overview).toContainText("2 / 4 vé");
  await expect(overview).toContainText("Còn 2 vé chưa vào");
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "50",
  );
  await expect(button(page, "Tạm dừng")).toHaveCount(0);
  await expect(button(page, "Làm mới")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Theo cổng" }).getByRole("listitem"),
  ).toContainText(/Cổng A.*1 lượt từ chối/);
  advanced = true;
  await expect(overview).toContainText("3 / 4 vé", { timeout: 10000 });
  const stale = page.getByText(
    "Mất kết nối cập nhật. Dữ liệu bên dưới có thể đã cũ.",
  );
  fail = true;
  await expect(stale).toBeVisible({ timeout: 10000 });
  await expect(overview).toContainText("3 / 4 vé");
  fail = false;
  await expect(stale).toHaveCount(0, { timeout: 12000 });
});
test("PR49 phân trang tài khoản và mobile", async ({ page }) => {
  await staffFixture(page);
  await page.route(`${staffBase}?*`, (r) => {
    const p = Number(new URL(r.request().url()).searchParams.get("page"));
    return r.fulfill({
      json: {
        success: true,
        data: [
          { ...staff, fullName: p === 1 ? "Trang đầu" : "Nhân viên trang hai" },
        ],
        meta: { page: p, limit: 20, hasMore: p === 1 },
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/organizer/staff");
  await page.getByRole("button", { name: "Trang sau", exact: true }).click();
  await expect(
    page.getByText("Nhân viên trang hai", { exact: true }),
  ).toBeVisible();
  const gatePicker = page.getByRole("combobox", {
    name: "Cổng của Nhân viên trang hai",
  });
  await gatePicker.click();
  await expect(
    page.getByRole("option", { name: "Cổng A", exact: true }),
  ).toBeInViewport();
  await captureEvidence(page, "staff-mobile.png");
  await gatePicker.press("Escape");
  await page.getByRole("button", { name: /^Đổi sự kiện/ }).click();
  const dialog = page.getByRole("dialog", { name: "Chọn sự kiện vận hành" });
  await expect(
    dialog.getByRole("button", { name: /Sự kiện W05/ }),
  ).toHaveAttribute("aria-current", "true");
  await dialog.getByRole("button", { name: /Sự kiện thứ hai/ }).click();
  await expect(
    page.getByRole("heading", { name: "Sự kiện thứ hai" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Đổi sự kiện/ }).click();
  await page
    .getByRole("dialog", { name: "Chọn sự kiện vận hành" })
    .getByRole("button", { name: /Sự kiện W05/ })
    .click();
  await expect(
    page.getByRole("heading", { name: "Sự kiện W05" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Trang sau", exact: true }).click();

  await page.getByLabel("Tìm trên trang nhân viên hiện tại").fill("không có");
  await expect(
    page.getByText("Không tìm thấy nhân viên phù hợp trên trang này."),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
test("PR49 tạo tài khoản lỗi Nest không báo thành công", async ({ page }) => {
  await staffFixture(page);
  await page.route(staffBase, (r) =>
    r.fulfill({
      status: 409,
      json: {
        statusCode: 409,
        message: "EMAIL_ALREADY_EXISTS",
        error: "Conflict",
      },
    }),
  );
  await page.goto("/organizer/staff");
  await page
    .getByRole("button", { name: "Thêm nhân viên", exact: true })
    .click();
  await page.getByLabel("Họ tên", { exact: true }).fill("A");
  await page.getByLabel("Email", { exact: true }).fill("a@example.com");
  await page.getByLabel("Mật khẩu ban đầu").fill("LongPassword123!");
  await page
    .getByRole("button", { name: "Tạo tài khoản", exact: true })
    .click();
  await expect(
    page.getByText("Email đã tồn tại. Hãy dùng tài khoản khác."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Tạo tài khoản", exact: true }),
  ).toBeEnabled();
});
test("PR49 job EXPIRED và lỗi 410 không tải tệp giả", async ({ page }) => {
  await reportFixture(page);
  await page.route(`${exportBase}?*`, (r) =>
    r.fulfill({
      json: { success: true, data: [{ ...job, status: "COMPLETED" }], meta },
    }),
  );
  await page.route(`${exportBase}/${jobId}`, (r) =>
    r.fulfill({
      json: { success: true, data: { ...job, status: "COMPLETED" } },
    }),
  );
  await page.route(`${exportBase}/${jobId}/download`, (r) =>
    r.fulfill({ status: 410, json: { message: "EXPORT_EXPIRED" } }),
  );
  await page.goto("/organizer/dashboard");
  await openExports(page);
  await page.getByRole("button", { name: /^Tải báo cáo/ }).click();
  await expect(
    page.getByText("Tệp báo cáo đã hết hạn. Vui lòng tạo báo cáo mới."),
  ).toBeVisible();
});
test("PR49 danh sách rỗng và redirect khi chưa đăng nhập", async ({
  page,
  context,
}) => {
  await page.route(base, (r) =>
    r.fulfill({ json: { success: true, data: { items: [] } } }),
  );
  await page.goto("/organizer/staff");
  await expect(
    page.getByText("Bạn chưa có sự kiện.", { exact: false }),
  ).toBeVisible();
  await context.clearCookies();
  await page.goto("/organizer/dashboard");
  await expect(page).toHaveURL(/\/auth\?redirect=/);
});
test("PR49 tải tệp refresh token một lần khi 401", async ({ page }) => {
  await reportFixture(page);
  await page.route(`${exportBase}?*`, (r) =>
    r.fulfill({
      json: { success: true, data: [{ ...job, status: "COMPLETED" }], meta },
    }),
  );
  await page.route(`${exportBase}/${jobId}`, (r) =>
    r.fulfill({
      json: { success: true, data: { ...job, status: "COMPLETED" } },
    }),
  );
  let calls = 0,
    refresh = 0;
  await page.route("**/api/v1/auth/refresh", (r) => {
    refresh++;
    return r.fulfill({
      json: { success: true, data: { accessToken: "test-refreshed-token" } },
    });
  });
  await page.route(`${exportBase}/${jobId}/download`, (r) => {
    calls++;
    if (calls === 1)
      return r.fulfill({ status: 401, json: { message: "Unauthorized" } });
    expect(r.request().headers().authorization).toBe(
      "Bearer test-refreshed-token",
    );
    return r.fulfill({ body: "protected-by-refresh", contentType: "text/csv" });
  });
  await page.goto("/organizer/dashboard");
  await openExports(page);
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Tải báo cáo/ }).click();
  await pending;
  expect(calls).toBe(2);
  expect(refresh).toBe(1);
});
test("giữ sự kiện đã chọn khi chuyển tab và tải lại", async ({ page }) => {
  await staffFixture(page);
  await page.goto(`/organizer/events/${eventId}/stats`);
  await page.getByRole("button", { name: /^Đổi sự kiện/ }).click();
  await page
    .getByRole("dialog", { name: "Chọn sự kiện vận hành" })
    .getByRole("button", { name: /Sự kiện thứ hai/ })
    .click();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Sự kiện thứ hai" }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Vận hành sự kiện" })
    .getByRole("link", { name: "Nhân viên", exact: true })
    .click();
  await expect(page).toHaveURL(`/organizer/staff?eventId=${secondId}`);
  await expect(
    page.getByRole("heading", { name: "Sự kiện thứ hai" }),
  ).toBeVisible();
});
test("doanh thu: hai số chính, ngày kiểu Việt Nam, một nút chính", async ({
  page,
}) => {
  await reportFixture(page);
  await page.goto("/organizer/dashboard");
  for (const text of [
    "Doanh thu sau hoàn tiền",
    "Vé đã bán",
    "Đã trừ 200.000 ₫ hoàn cho khách",
    "1 vé đã hủy",
    "Chưa trừ hoàn tiền",
  ])
    await expect(page.getByText(text, { exact: true })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Tổng quan doanh thu" }),
  ).toContainText("3 vé");
  await expect(
    page.getByText("Cập nhật lúc 06/11/2026", { exact: false }),
  ).toBeVisible();
  await expect(page.locator('main [data-variant="default"]')).toHaveText([
    "Xuất báo cáo",
  ]);
});
test("biểu đồ chỉ hiện 14 ngày có doanh thu gần nhất", async ({ page }) => {
  const sales = Array.from({ length: 20 }, (_, i) => ({
    ...report.sales[0]!,
    sale_date: `2026-10-${String(i + 1).padStart(2, "0")}`,
  }));
  await page.route(`${base}/${eventId}/reports?*`, (r) =>
    r.fulfill({ json: { success: true, data: { ...report, sales } } }),
  );
  await page.goto("/organizer/dashboard");
  const chart = page.getByRole("img", { name: /Doanh thu theo ngày/ });
  await expect(chart.locator(":scope > div")).toHaveCount(14);
  await expect(chart).toHaveAccessibleName(/07\/10\/2026.*20\/10\/2026/);
  await expect(
    page.getByText("14 ngày có doanh thu gần nhất · chưa trừ hoàn tiền"),
  ).toBeVisible();
});
test("nhân viên: một trang thì có số lượng, danh sách cổng và hộp thoại", async ({
  page,
}) => {
  await staffFixture(page);
  await page.route(`${base}/${eventId}/gates?*`, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: [
          { id: gateId, name: "Cổng A", locationDesc: "Đường Lê Lợi" },
          { id: secondGate, name: "Cổng B", locationDesc: null },
        ],
        meta: { ...meta, limit: 100 },
      },
    }),
  );
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/organizer/staff");
  await expect(
    page.getByRole("heading", { name: "Nhân viên (1)", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel(/Tìm trên trang/)).toHaveCount(0);
  const gates = page.getByRole("region", { name: "Cổng vào" });
  await expect(
    gates.getByRole("heading", { name: "Cổng vào (2)" }),
  ).toBeVisible();
  await expect(gates.getByRole("listitem").first()).toContainText(
    /Cổng A.*Đường Lê Lợi.*1 nhân viên/,
  );
  await expect(gates.getByRole("listitem").last()).toContainText("0 nhân viên");
  await button(page, "Thêm cổng").click();
  await expect(
    page.getByRole("dialog", { name: "Tạo cổng vào" }),
  ).toBeVisible();
  await button(page, "Đóng").click();
  await button(page, "Thêm nhân viên").click();
  await expect(
    page.getByRole("dialog", { name: "Tạo tài khoản soát vé" }),
  ).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
test("nhân viên: nhiều trang thì không ghi tổng số, có tìm kiếm", async ({
  page,
}) => {
  await staffFixture(page);
  await page.route(`${staffBase}?*`, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: [staff],
        meta: { ...meta, hasMore: true },
      },
    }),
  );
  await page.goto("/organizer/staff");
  await expect(
    page.getByRole("heading", { name: "Nhân viên", level: 2, exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel(/Tìm trên trang/)).toBeVisible();
  await expect(button(page, "Trang sau")).toBeEnabled();
});
test("giám sát: lần tải đầu lỗi thì tự hồi phục, 0 vé và xem tất cả", async ({
  page,
}) => {
  let fail = true;
  await page.route(`${base}/${eventId}/checkins/summary`, (r) =>
    fail
      ? r.fulfill({ status: 503, json: { message: "Máy chủ tạm ngừng" } })
      : r.fulfill({
          json: {
            success: true,
            data: {
              eventId,
              generatedAt: stamp,
              suggestedPollIntervalMs: 5000,
              summary: {
                validTickets: 0,
                checkedInTickets: 0,
                remainingTickets: 0,
                successfulAttempts: 0,
                rejectedAttempts: 0,
                checkinPercentage: 0,
              },
              gates: [],
              timelineLast24Hours: [],
            },
          },
        }),
  );
  await page.route(`${base}/${eventId}/checkins?*`, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: Array.from({ length: 7 }, (_, i) => ({
          id: `4000000${i}-0000-4000-8000-000000000001`,
          gateId: null,
          staffId,
          staffName: null,
          method: "MANUAL",
          outcome: "SUCCESS",
          reason: null,
          errorCode: null,
          checkedInAt: stamp,
        })),
        meta: { ...meta, hasMore: true },
      },
    }),
  );
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/organizer/gate-monitor");
  await expect(button(page, "Thử lại")).toBeVisible();
  const history = page.getByRole("list", { name: "Lượt quét gần đây" });
  await expect(history.getByRole("listitem")).toHaveCount(5);
  await expect(button(page, "Trang sau")).toHaveCount(0);
  await button(page, "Xem tất cả").click();
  await expect(history.getByRole("listitem")).toHaveCount(7);
  await expect(button(page, "Trang sau")).toBeEnabled();
  fail = false;
  await expect(
    page.getByRole("region", { name: "Tổng quan vào cổng" }),
  ).toContainText("0 / 0 vé", { timeout: 12000 });
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "0",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
test("lọc báo cáo: Esc đóng lịch, giữ dữ liệu; lịch vừa màn 320px", async ({
  page,
}) => {
  await reportFixture(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/organizer/dashboard");
  await button(page, "Tùy chọn").click();
  const dialog = page.getByRole("dialog", { name: "Lọc báo cáo" });
  const voucher = page.getByLabel("Mã voucher", { exact: true });
  await voucher.fill("summer");
  const calendar = page.getByRole("dialog", { name: "Lịch chọn ngày" });
  await button(page, "Từ ngày").click();
  const box = (await calendar.boundingBox())!;
  const outer = (await dialog.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(outer.x + outer.width);
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  // Tiêu điểm còn ở ô.
  await page.keyboard.press("Escape");
  await expect(calendar).toHaveCount(0);
  await expect(voucher).toHaveValue("summer");
  // Tiêu điểm nằm trong lịch.
  await button(page, "Từ ngày").click();
  await button(page, "Tháng sau").click();
  await page.keyboard.press("Escape");
  await expect(calendar).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(button(page, "Từ ngày")).toBeFocused();
  await expect(voucher).toHaveValue("summer");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
test("giám sát: ngắt mạng thì cảnh báo, có mạng lại tự hết", async ({
  page,
  context,
}) => {
  let offline = false;
  await page.route(`${base}/${eventId}/checkins**`, (r) => {
    if (offline) return r.abort("internetdisconnected");
    const summary = r.request().url().includes("summary");
    return r.fulfill({
      json: {
        success: true,
        data: summary
          ? {
              eventId,
              generatedAt: stamp,
              suggestedPollIntervalMs: 5000,
              summary: {
                validTickets: 4,
                checkedInTickets: 2,
                remainingTickets: 2,
                successfulAttempts: 2,
                rejectedAttempts: 0,
                checkinPercentage: 50,
              },
              gates: [],
              timelineLast24Hours: [],
            }
          : [],
        meta,
      },
    });
  });
  await page.goto("/organizer/gate-monitor");
  await expect(page.getByRole("progressbar")).toBeVisible();
  const stale = page.getByText(
    "Mất kết nối cập nhật. Dữ liệu bên dưới có thể đã cũ.",
  );
  offline = true;
  await context.setOffline(true);
  await expect(stale).toBeVisible({ timeout: 12000 });
  offline = false;
  await context.setOffline(false);
  await expect(stale).toHaveCount(0, { timeout: 12000 });
});
test.describe("trình duyệt ở múi giờ khác", () => {
  test.use({ timezoneId: "America/Los_Angeles" });
  test("giám sát: lỗi trang 2 có đường thử lại, ngày giờ cùng giờ Việt Nam", async ({
    page,
  }) => {
    let fail = true;
    await page.route(`${base}/${eventId}/checkins?*`, (r) => {
      const p = Number(new URL(r.request().url()).searchParams.get("page"));
      if (p === 2 && fail)
        return r.fulfill({ status: 503, json: { message: "Tạm ngừng" } });
      return r.fulfill({
        json: {
          success: true,
          data: [
            {
              id: jobId,
              gateId: null,
              staffId,
              staffName: `Trang ${p}`,
              method: "QR",
              outcome: "SUCCESS",
              reason: null,
              errorCode: null,
              checkedInAt: stamp,
            },
          ],
          meta: { ...meta, page: p, hasMore: p === 1 },
        },
      });
    });
    await page.goto("/organizer/gate-monitor");
    const history = page.getByRole("list", { name: "Lượt quét gần đây" });
    await expect(history).toContainText("10:00:00");
    await expect(history).toContainText("06/11/2026");
    await button(page, "Xem tất cả").click();
    await button(page, "Trang sau").click();
    await expect(button(page, "Về trang đầu")).toBeVisible();
    fail = false;
    await button(page, "Thử lại").last().click();
    await expect(history).toContainText("Trang 2");
    await expect(button(page, "Trang trước")).toBeEnabled();
  });
});
test("liên kết trong email mở hộp thoại tệp đã tạo", async ({ page }) => {
  await reportFixture(page);
  await page.goto(`/organizer/events/${eventId}/stats?exportId=${jobId}`);
  await expect(
    page.getByRole("dialog", { name: "Xuất báo cáo" }),
  ).toBeVisible();
});
test("nhân viên đã khóa vẫn bỏ phân công được", async ({ page }) => {
  const changes = await staffFixture(page);
  await page.route(`${staffBase}?*`, (r) =>
    r.fulfill({
      json: { success: true, data: [{ ...staff, status: "LOCKED" }], meta },
    }),
  );
  await page.goto("/organizer/staff");
  await page.getByRole("combobox", { name: "Cổng của Nhân viên A" }).click();
  await expect(page.getByRole("option")).toHaveText(["Bỏ phân công", "Cổng A"]);
  await page.getByRole("option", { name: "Bỏ phân công" }).click();
  await expect.poll(() => changes.map((c) => c.path)).toEqual(["unassign"]);
});
async function monitorFixture(
  page: Page,
  failure: () => { status: number; body: object } | null,
) {
  await page.route(`${base}/${eventId}/checkins**`, async (r) => {
    const failed = failure();
    // Giữ phản hồi một lúc để thấy được trạng thái đang tải lại.
    await new Promise((resolve) => setTimeout(resolve, 700));
    if (failed) return r.fulfill({ status: failed.status, json: failed.body });
    const summary = r.request().url().includes("summary");
    return r.fulfill({
      json: {
        success: true,
        data: summary
          ? {
              eventId,
              generatedAt: stamp,
              suggestedPollIntervalMs: 5000,
              summary: {
                validTickets: 4,
                checkedInTickets: 2,
                remainingTickets: 2,
                successfulAttempts: 2,
                rejectedAttempts: 0,
                checkinPercentage: 50,
              },
              gates: [
                {
                  gateId,
                  gateName: "Cổng A",
                  checkedInTickets: 2,
                  activeAssignedStaff: 1,
                  successfulAttempts: 2,
                  rejectedAttempts: 0,
                  lastScanAt: stamp,
                },
              ],
              timelineLast24Hours: [],
            }
          : [],
        meta,
      },
    });
  });
}
test("giám sát: mất quyền thì nói rõ, không báo mất kết nối", async ({
  page,
}) => {
  let forbidden = false;
  await monitorFixture(page, () =>
    forbidden ? { status: 403, body: { message: "FORBIDDEN" } } : null,
  );
  await page.goto("/organizer/gate-monitor");
  await expect(page.getByRole("region", { name: "Theo cổng" })).toContainText(
    "lượt gần nhất 10:00:00 06/11/2026",
  );
  forbidden = true;
  await expect(page.getByText(/chỉ dành cho Ban tổ chức/)).toBeVisible({
    timeout: 12000,
  });
  await expect(page.getByText(/Mất kết nối/)).toHaveCount(0);
  forbidden = false;
  await button(page, "Thử lại").click();
  await expect(page.getByText(/chỉ dành cho Ban tổ chức/)).toHaveCount(0);
});
test("giám sát: thông báo lỗi lần tải đầu đứng yên khi tải lại", async ({
  page,
}) => {
  await monitorFixture(page, () => ({
    status: 503,
    body: { message: "Máy chủ tạm ngừng" },
  }));
  await page.goto("/organizer/gate-monitor");
  const alerts = page.locator("main [role=alert]");
  await expect(alerts).toHaveCount(2);
  const first = await alerts.allInnerTexts();
  // Qua ít nhất một chu kỳ tải lại, lấy mẫu liên tục.
  for (let i = 0; i < 30; i++) {
    expect(await alerts.allInnerTexts()).toEqual(first);
    await page.waitForTimeout(250);
  }
});
test("doanh thu: xem số tiền từng ngày, ngày 0 đồng không có cột", async ({
  page,
}) => {
  const sales = [
    { ...report.sales[0]!, sale_date: "2026-11-05", paid_revenue: "0" },
    report.sales[0]!,
  ];
  await page.route(`${base}/${eventId}/reports?*`, (r) =>
    r.fulfill({ json: { success: true, data: { ...report, sales } } }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/organizer/dashboard");
  const bars = page
    .getByRole("img", { name: /Doanh thu theo ngày/ })
    .locator(":scope > div");
  await expect(bars).toHaveCount(2);
  expect((await bars.first().boundingBox())?.height ?? 0).toBe(0);
  const row = page.getByRole("listitem").filter({ hasText: "06/11/2026" });
  await expect(row).toBeHidden();
  await page.getByText("Xem số tiền từng ngày").click();
  await expect(row).toContainText("1.800.000 ₫");
});
test("doanh thu: kỳ quá dài vẫn có số tổng và nói rõ vì sao thiếu biểu đồ", async ({
  page,
}) => {
  await page.route(`${base}/${eventId}/reports?*`, (r) =>
    r.fulfill({
      json: {
        success: true,
        data: { ...report, sales: [], salesTooLarge: true },
      },
    }),
  );
  await page.goto("/organizer/dashboard");
  await expect(
    page.getByRole("region", { name: "Tổng quan doanh thu" }),
  ).toContainText("3 vé");
  await expect(page.getByText(/quá nhiều dữ liệu để vẽ biểu đồ/)).toBeVisible();
  await expect(page.getByText(/Chưa có khoản thu/)).toHaveCount(0);
});
test("nhân viên: tạo mới thì xóa ô tìm; phân công lỗi thì tải lại", async ({
  page,
}) => {
  await staffFixture(page);
  let loads = 0;
  await page.route(`${staffBase}?*`, (r) => {
    loads++;
    return r.fulfill({
      json: {
        success: true,
        data: [staff],
        meta: { ...meta, hasMore: true },
      },
    });
  });
  await page.route(`${base}/${eventId}/staff`, (r) =>
    r.fulfill({ status: 404, json: { message: "STAFF_NOT_FOUND" } }),
  );
  await page.goto("/organizer/staff");
  await expect(button(page, "Nhân viên A")).toHaveAttribute(
    "aria-haspopup",
    "dialog",
  );
  const before = loads;
  await choose(page, "Cổng của Nhân viên A", "Cổng B");
  await expect(page.getByText(/không thuộc quyền quản lý/)).toBeVisible();
  await expect.poll(() => loads).toBeGreaterThan(before);
  const search = page.getByLabel(/Tìm trên trang/);
  await search.fill("xyz");
  await button(page, "Thêm nhân viên").click();
  await page.getByLabel("Họ tên", { exact: true }).fill("Mới");
  await page.getByLabel("Email", { exact: true }).fill("moi@example.com");
  await page.getByLabel("Mật khẩu ban đầu").fill("LongPassword123!");
  await button(page, "Tạo tài khoản").click();
  await expect(search).toHaveValue("");
});
test("mỗi nút tải tệp có tên riêng", async ({ page }) => {
  await reportFixture(page);
  await page.route(`${exportBase}?*`, (r) =>
    r.fulfill({
      json: { success: true, data: [{ ...job, status: "COMPLETED" }], meta },
    }),
  );
  await page.goto("/organizer/dashboard");
  await openExports(page);
  await expect(
    page.getByRole("button", {
      name: /Tải báo cáo XLSX, tạo lúc 06\/11\/2026/,
    }),
  ).toBeVisible();
});
for (const width of [320, 390, 1280]) {
  test(`header Ban tổ chức dạng viên thuốc ở ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/organizer/events");
    const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
    await expect(nav.getByRole("link", { name: "Vận hành" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Tạo sự kiện" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Tạo sự kiện" })).toBeVisible();
    await expect(nav.getByRole("button", { name: "Tài khoản" })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    // Logo là ngoại lệ của vùng chạm.
    for (const el of await nav
      .locator('a:not([href="/"]), button:visible')
      .all())
      expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.goto("/organizer/staff");
    await expect(nav.getByRole("link", { name: "Vận hành" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("link", { name: "Tạo sự kiện" })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole("navigation", { name: "Vận hành sự kiện" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
}
