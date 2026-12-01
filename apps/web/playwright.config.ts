import { defineConfig, devices } from "@playwright/test";

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// import dotenv from 'dotenv';
// import path from 'path';
// dotenv.config({ path: path.resolve(__dirname, '.env') });

// Runner GitHub có database dùng một lần: bật các bộ test đặt vé, thanh toán và
// QR. Khóa VNPay dưới đây là dữ liệu giả để API tự ký và tự kiểm chữ ký.
// Chỉ đặt trên GitHub Actions nên máy cá nhân không ghi nhầm vào database dev.
if (process.env.GITHUB_ACTIONS === "true") {
  Object.assign(process.env, {
    W04_E2E_ISOLATED: "true",
    W04_IPN_TEST: "true",
    VNPAY_TMN_CODE: "W04LOCALTEST",
    VNPAY_HASH_SECRET: "w04-local-signature-fixture-only",
    ENABLE_VNPAY_IPN_PROCESSING: "true",
    BOOKING_HOLD_RL_5M: "100",
    BOOKING_HOLD_RL_1H: "500",
  });
}

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: "./test",
  testMatch: /.*\.spec\.ts/,
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: process.env.CI ? "list" : [["html", { open: "never" }], ["list"]],
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    baseURL: "http://localhost:3000",

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: "on-first-retry",
  },

  /* Configure projects for major browsers */
  projects: process.env.CI
    ? [
        {
          name: "chromium",
          use: { ...devices["Desktop Chrome"] },
        },
      ]
    : [
        {
          name: "chromium",
          use: { ...devices["Desktop Chrome"] },
        },
        {
          name: "firefox",
          use: { ...devices["Desktop Firefox"] },
        },
        {
          name: "webkit",
          use: { ...devices["Desktop Safari"] },
        },
      ],

  /* Run your local dev server before starting the tests */
  webServer: [
    {
      command: "node ../api/dist/main.js",
      url: "http://localhost:4000/health",
      reuseExistingServer: true,
      timeout: 30 * 1000,
    },
    {
      command: "pnpm start",
      url: "http://localhost:3000",
      reuseExistingServer: true,
      timeout: 60 * 1000,
    },
  ],
});
