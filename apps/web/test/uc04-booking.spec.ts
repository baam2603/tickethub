import { test, expect, type Page } from "@playwright/test";

// Ghi giu cho that: chi chay tren CI hoac khi API dung database test rieng.
const api = process.env.W04_API_URL || "http://localhost:4000/api/v1";
const slug = "liveshow-am-nhac-mua-thu-2026";
test.describe.configure({ mode: "serial" });
test.use({ serviceWorkers: "block" });
test.skip(
  !process.env.CI && process.env.W04_E2E_ISOLATED !== "true",
  "Chỉ chạy trên CI hoặc database test riêng",
);
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE)
  test.use({
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
  });

let token = "";
let orderId = "";

async function loginBrowser(page: Page) {
  const login = await page.request.post(`${api}/auth/login`, {
    data: { email: "buyer@tickethub.vn", password: "Password123!" },
  });
  expect(login.ok()).toBeTruthy();
  const { data } = await login.json();
  token = data.accessToken;
  await page
    .context()
    .addCookies([
      { name: "accessToken", value: token, url: "http://localhost:3000" },
    ]);
  await page.addInitScript(
    (value) => localStorage.setItem("tickethub_user", JSON.stringify(value)),
    data.user,
  );
}

test.afterEach(async ({ request }) => {
  if (!orderId) return;
  await request.post(`${api}/booking/release`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { orderId },
  });
  orderId = "";
});

test("Từ trang sự kiện giữ chỗ được và tới checkout", async ({ page }) => {
  await loginBrowser(page);
  await page.goto(`/events/${slug}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Liveshow Âm Nhạc Mùa Thu 2026",
  );
  await page.getByRole("link", { name: "Mua vé ngay" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Tiếp tục", exact: true })
    .click();
  const held = page.waitForResponse("**/api/v1/booking/hold");
  await page.getByRole("heading", { name: "Khu Đứng GA", exact: true }).click();
  const response = await held;
  expect(response.status()).toBe(201);
  const uuid = expect.stringMatching(/^[0-9a-f-]{36}$/);
  expect(response.request().postDataJSON()).toEqual({
    eventId: uuid,
    items: [{ ticketTypeId: uuid, quantity: 2 }],
  });
  orderId = (await response.json()).data.orderId;
  await page.getByRole("button", { name: /Thanh toán qua VNPay/ }).click();
  await expect(page).toHaveURL(`/checkout?orderId=${orderId}`);
  // API thật phải nhận yêu cầu thanh toán mà trang gửi đi.
  await page.route("https://sandbox.vnpayment.vn/**", (route) => route.abort());
  const payment = page.waitForResponse(
    (reply) =>
      reply.url().endsWith(`/payments/orders/${orderId}/vnpay`) &&
      reply.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Thanh toán ngay qua VNPay" }).click();
  const created = await payment;
  // CI không có khóa VNPay nên không tạo được liên kết, nhưng yêu cầu vẫn phải
  // qua được bước kiểm tra đầu vào của API.
  expect(created.status()).not.toBe(400);
  if (process.env.W04_E2E_ISOLATED === "true")
    expect(created.status()).toBe(201);
});

test("Sự kiện không tồn tại không bị thay bằng sự kiện khác", async ({
  page,
}) => {
  for (const path of [
    "/events/khong-co-su-kien",
    "/events/khong-co-su-kien/booking",
  ]) {
    await page.goto(path);
    await expect(page.getByText("Không tìm thấy trang")).toBeVisible();
    await expect(page.getByText("Liveshow Âm Nhạc")).toHaveCount(0);
  }
});

test("API lỗi: thông báo đứng yên cho tới khi người dùng thử lại", async ({
  page,
}) => {
  let requests = 0;
  await page.route(`${api}/events/*`, (route) => {
    requests += 1;
    return route.abort("connectionrefused");
  });
  await page.clock.install();
  await page.goto(`/events/${slug}/booking`);
  const alert = page.getByRole("alert").filter({ hasText: "Không tải được" });
  await expect(alert).toBeVisible();
  await page.clock.runFor(25_000);
  await expect(alert).toBeVisible();
  expect(requests).toBe(1);
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect.poll(() => requests).toBe(2);
});

test("Sự kiện không có sơ đồ: rê một hạng vé không tô các hạng khác", async ({
  page,
}) => {
  await page.goto("/events/chillies-qua-khung-cua-so/booking?modal=false");
  const row = (name: string) =>
    page
      .getByRole("heading", { name, exact: true })
      .locator("xpath=ancestor::div[contains(@class,'items-start')][1]");
  await row("Vé đứng").hover();
  await expect(row("Ghế khán đài")).not.toHaveClass(/(^| )bg-muted( |$)/);
});

test("Header đặt vé: quay lại, không điều khiển giả, vừa màn 320px", async ({
  page,
}) => {
  await loginBrowser(page);
  await page.route(`${api}/events/*`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.title = "Đại nhạc hội mùa thu ".repeat(8).trim();
    await route.fulfill({ response, json: body });
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/events/${slug}/booking?modal=false`);
  // Trang đặt vé nằm trong <main> nên header không mang vai trò banner.
  const header = page.locator("header").filter({ visible: true });
  const back = header.getByRole("link", { name: "Quay lại" });
  await expect(back).toHaveAttribute("href", `/events/${slug}`);
  await expect(header.getByRole("textbox")).toHaveCount(0);
  await expect(header.getByRole("button", { name: /yêu thích/ })).toHaveCount(
    0,
  );
  const account = header.getByRole("button", { name: "Tài khoản" });
  for (const control of [back, account]) {
    const box = (await control.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
});
