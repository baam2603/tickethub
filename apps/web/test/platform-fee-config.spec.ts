import { expect, test, type Page } from "@playwright/test";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
const PASSWORD = "Password123!";

async function loginViaUi(page: Page, email: string, expectedPath: RegExp) {
  await page.goto("/auth");
  await page.locator("#identifier").fill(email);
  await page.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL(expectedPath);
}

test.describe("Huong 1: Cau hinh muc phi B2B & Minh bach chi tra", () => {
  test("Admin xem va cap nhat muc phi mac dinh tai /admin/dashboard?view=fees", async ({
    page,
    request,
  }) => {
    const loginRes = await request.post(`${API}/auth/login`, {
      data: { email: "admin@tickethub.vn", password: PASSWORD },
    });
    expect(loginRes.ok()).toBe(true);
    const { accessToken } = (await loginRes.json()).data as {
      accessToken: string;
    };
    const headers = { Authorization: `Bearer ${accessToken}` };

    const feeRes = await request.get(`${API}/admin/fee-settings`, { headers });
    expect(feeRes.ok()).toBe(true);
    const original = (await feeRes.json()).data.settings as {
      defaultPlatformFeeRateBps: number;
      defaultGatewayFeeRateBps: number;
    };

    try {
      await loginViaUi(page, "admin@tickethub.vn", /\/admin/);
      await page.goto("/admin/dashboard?view=fees");

      await expect(
        page.getByRole("heading", { level: 1, name: "Đối soát và chi trả" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", {
          level: 2,
          name: "Mức phí mặc định toàn sàn",
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", {
          level: 2,
          name: "Ưu đãi theo ban tổ chức",
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", {
          level: 2,
          name: "Mức phí từng sự kiện",
        }),
      ).toBeVisible();

      await page
        .getByRole("button", { name: "Đổi mức phí mặc định", exact: true })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "Đổi mức phí mặc định toàn sàn",
      });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel(/Phí nền tảng/).fill("4,5");
      await dialog.getByLabel(/Phí VNPay/).fill("1,2");
      await dialog
        .getByLabel("Lý do thay đổi")
        .fill("Kiem thu cap nhat bieu phi E2E");
      await dialog
        .getByRole("button", { name: "Lưu cấu hình", exact: true })
        .click();

      await expect(dialog).toBeHidden();
      await expect(
        page.getByText("Đã lưu mức phí mặc định toàn sàn."),
      ).toBeVisible();
      await expect(page.getByText("4,50%").first()).toBeVisible();
      await expect(page.getByText("1,20%").first()).toBeVisible();
    } finally {
      await request.patch(`${API}/admin/fee-settings`, {
        headers,
        data: {
          defaultPlatformFeeRateBps: original.defaultPlatformFeeRateBps,
          defaultGatewayFeeRateBps: original.defaultGatewayFeeRateBps,
          reason: "Khoi phuc bieu phi mac dinh sau kiem thu E2E",
        },
      });
    }
  });

  test("Organizer xem thuc nhan du kien o Buoc 3, dung hop doi su kien va xem tab Quyet toan", async ({
    page,
  }) => {
    await loginViaUi(page, "organizer@tickethub.vn", /\/organizer/);

    // 1. Kiem tra Thuc nhan du kien thu gon tai Buoc 3 tao su kien
    await page.goto("/organizer/events/new");
    await page.locator("#event-title").fill("Su kien kiem thu phi E2E");
    await page.locator("#event-start-dt").click();
    const startDialog = page.getByRole("dialog", { name: "Thời gian bắt đầu" });
    await startDialog.getByRole("button", { name: "Tháng sau" }).click();
    await startDialog.getByRole("button", { name: "15", exact: true }).click();
    await startDialog
      .getByRole("button", { name: "19:00", exact: true })
      .click();

    await page.getByRole("button", { name: "Tiếp tục", exact: true }).click();
    await page.getByRole("button", { name: "Tiếp tục", exact: true }).click();

    const strip = page.getByLabel("Dự toán phí và doanh thu thực nhận");
    await expect(strip).toBeVisible();
    await expect(strip.getByText("Thực nhận dự kiến:")).toBeVisible();
    await strip
      .getByRole("button", { name: "Chi tiết phí", exact: true })
      .click();
    await expect(strip.getByText(/Phí nền tảng TicketHub/)).toBeVisible();
    await expect(strip.getByText(/Phí cổng thanh toán VNPay/)).toBeVisible();

    // 2. Kiem tra Van hanh su kien (hop doi su kien + tab Quyet toan rieng)
    await page.goto("/organizer/dashboard");
    const switcher = page.getByRole("button", { name: /^Đổi sự kiện/ });
    if ((await switcher.count()) > 0) {
      await switcher.click();
      const pickerDialog = page.getByRole("dialog", {
        name: "Chọn sự kiện vận hành",
      });
      await expect(pickerDialog).toBeVisible();
      await expect(
        pickerDialog.getByPlaceholder("Tìm tên sự kiện hoặc thành phố..."),
      ).toBeVisible();
      await pickerDialog
        .getByRole("button", { name: "Đóng", exact: true })
        .click();
      await expect(pickerDialog).toBeHidden();
    }

    await page
      .getByRole("navigation", { name: "Vận hành sự kiện" })
      .getByRole("link", { name: "Quyết toán", exact: true })
      .click();
    await expect(page).toHaveURL(/\/organizer\/payouts/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Quyết toán chi trả" }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Tổng quan quyết toán" }),
    ).toBeVisible();
    await expect(page.getByPlaceholder("Tìm tên sự kiện...")).toBeVisible();
  });
});
