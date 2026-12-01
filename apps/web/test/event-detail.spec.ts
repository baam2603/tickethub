import { test, expect, type Page } from "@playwright/test";

// Chỉ đọc dữ liệu seed nên chạy được ở mọi môi trường có API.
const slug = "liveshow-am-nhac-mua-thu-2026";
test.use({ serviceWorkers: "block" });
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE)
  test.use({
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
  });

const main = (page: Page) => page.getByRole("main");
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test("Máy tính: thẻ mua vé đi theo khi cuộn, đúng một lối đặt vé", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/events/${slug}`);
  await expect(main(page).getByRole("heading", { level: 1 })).toHaveText(
    "Liveshow Âm Nhạc Mùa Thu 2026",
  );
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveText([
    "Hạng vé",
    "Địa điểm",
  ]);
  await expect(main(page)).toContainText("Mở cửa");
  await expect(
    main(page).getByRole("link", { name: "Khám phá sự kiện" }),
  ).toHaveCount(0);
  const buy = page.getByRole("link", { name: "Mua vé ngay" });
  await expect(buy).toHaveCount(1);
  await expect(buy).toHaveAttribute("href", /\/events\/[^/]+\/booking$/);
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect(buy).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("buy-bar")).toBeHidden();
});

test("Điều khoản thu gọn, mở bằng bàn phím", async ({ page }) => {
  await page.goto(`/events/${slug}`);
  const rule = main(page).getByText("Mỗi giao dịch mua tối đa 6 vé.");
  await expect(rule).toBeHidden();
  await main(page).locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(rule).toBeVisible();
  await expect(
    main(page).getByRole("link", { name: "Xem chính sách hoàn vé" }),
  ).toHaveAttribute("href", "/faq?tab=refund");
});

test("Điện thoại: thanh mua vé nổi, trùng mép nội dung, không che chân trang", async ({
  page,
}) => {
  for (const width of [320, 390, 700]) {
    await page.setViewportSize({ width, height: 700 });
    await page.goto(`/events/${slug}`);
    const bar = page.getByTestId("buy-bar");
    await expect(bar).toBeVisible();
    await expect(bar).toHaveCSS("background-color", "rgb(20, 29, 35)");
    await expect(page.getByRole("link", { name: "Mua vé ngay" })).toHaveCount(
      1,
    );
    const pill = (await bar.boundingBox())!;
    const block = (await page.getByTestId("ticket-types").boundingBox())!;
    expect([pill.x, pill.width], `${width}px`).toEqual([block.x, block.width]);
    expect(await overflow(page), `${width}px`).toBeLessThanOrEqual(0);
    // Cuộn hết trang: thanh dừng phía trên chân trang, không che liên kết.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const footer = (await page.getByRole("contentinfo").boundingBox())!;
    const stopped = (await bar.boundingBox())!;
    expect(stopped.y + stopped.height).toBeLessThanOrEqual(footer.y);
  }
});

test("Điện thoại: tiêu điểm bàn phím không nằm sau thanh mua vé", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto(`/events/${slug}`);
  const summary = main(page).locator("summary");
  await summary.click();
  const link = main(page).getByRole("link", {
    name: "Xem chính sách hoàn vé",
  });
  // Đặt liên kết vào đúng chỗ thanh đang che rồi Tab tới nó.
  await link.evaluate((element) => {
    const box = element.getBoundingClientRect();
    window.scrollBy(0, box.bottom - window.innerHeight + 4);
  });
  await summary.evaluate((element) => element.focus({ preventScroll: true }));
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  const bar = (await page.getByTestId("buy-bar").boundingBox())!;
  const target = (await link.boundingBox())!;
  expect(target.y + target.height).toBeLessThanOrEqual(bar.y);
});

test("Khi cuộn, nội dung mờ dần dưới header; trang thường không dùng scrim", async ({
  page,
}) => {
  const scrim = () =>
    page
      .locator("header")
      .first()
      .evaluate((header) => {
        const style = getComputedStyle(header, "::before");
        return {
          image: style.backgroundImage,
          clicks: style.pointerEvents,
          // Đáy lớp mờ không được vượt mép trên của thẻ mua vé.
          bottom:
            header.getBoundingClientRect().height - parseFloat(style.bottom),
        };
      });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/events/${slug}`);
  await expect.poll(async () => (await scrim()).image).toContain("gradient");
  expect((await scrim()).clicks).toBe("none");
  await page.evaluate(() => window.scrollTo(0, 600));
  const card = (await page.getByRole("complementary").boundingBox())!;
  expect((await scrim()).bottom).toBeLessThanOrEqual(card.y);
  await page.goto("/");
  await expect(
    page.getByRole("navigation", { name: "Điều hướng chính" }),
  ).toBeVisible();
  await expect.poll(async () => (await scrim()).image).toContain("gradient");
  expect((await scrim()).clicks).toBe("none");
  await page.goto("/guide");
  await expect(
    page.getByRole("navigation", { name: "Điều hướng chính" }),
  ).toBeVisible();
  expect((await scrim()).image).toBe("none");
});

// Tạo sự kiện một vé đứng rồi giữ hết, chỉ qua API công khai của hệ thống.
test("Hết vé: không còn lối đặt vé, chữ dài không tràn", async ({
  page,
  request,
}) => {
  const api = process.env.W04_E2E_API_URL || "http://localhost:4000/api/v1";
  const call = async (path: string, token: string, data: object) => {
    const response = await request.post(`${api}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      data,
    });
    expect(response.ok(), `${path} ${await response.text()}`).toBeTruthy();
    return (await response.json()).data;
  };
  const login = async (email: string) =>
    (await call("/auth/login", "", { email, password: "Password123!" }))
      .accessToken as string;
  const [organizer, admin, buyer] = await Promise.all(
    ["organizer", "admin", "buyer"].map((name) =>
      login(`${name}@tickethub.vn`),
    ),
  );
  const stamp = Date.now();
  const at = (days: number) =>
    new Date(stamp + days * 86_400_000).toISOString();
  const long = "SựKiệnTênRấtDàiKhôngCóKhoảngTrắng".repeat(3);
  const created = await call("/organizer/events", organizer, {
    title: long,
    slug: `e2e-het-ve-${stamp}`,
    description: "Sự kiện kiểm thử trạng thái hết vé.",
    category: "Âm nhạc",
    // Ảnh không tải được: trang phải dùng ô giữ chỗ.
    bannerUrl: "http://localhost:9/missing.jpg",
    venueName: long,
    venueAddress: long,
    city: "Hà Nội",
    startTime: at(30),
    endTime: at(31),
    gateOpeningTime: at(29),
    ticketTypes: [
      {
        name: long.slice(0, 100),
        price: 100000,
        capacity: 1,
        isSeated: false,
        saleStartTime: at(-1),
        saleEndTime: at(29),
      },
    ],
  });
  await call(`/organizer/events/${created.id}/submit`, organizer, {});
  await call(`/admin/events/${created.id}/approve`, admin, {});
  try {
    await call("/booking/hold", buyer, {
      eventId: created.id,
      items: [{ ticketTypeId: created.ticketTypes[0].id, quantity: 1 }],
    });
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(`/events/${created.id}`);
      const control = page.getByRole("button", { name: "Đã hết vé" });
      await expect(control).toBeDisabled();
      // Xám đặc, không phải màu nhấn làm mờ.
      await expect(control).toHaveCSS("opacity", "1");
      if (width === 1280)
        await expect(control).toHaveCSS(
          "background-color",
          "rgb(225, 228, 232)",
        );
      await expect(page.locator('a[href$="/booking"]')).toHaveCount(0);
      expect(await overflow(page), `${width}px`).toBeLessThanOrEqual(0);
    }
  } finally {
    // Gỡ khỏi danh sách công khai để các bộ test khác không thấy.
    await call(`/admin/events/${created.id}/kill-switch`, admin, {
      reason: "Dọn dữ liệu kiểm thử",
    });
  }
});
