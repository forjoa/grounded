import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("retrieves ranked passages in the browser and switches modes", async ({ page }) => {
  await page.goto("/");
  const hits = page.locator(".hit");
  await expect(hits).toHaveCount(4);
  await expect(hits.first()).toContainText("Billing › Refunds");
  await page.getByRole("radio", { name: "BM25" }).click();
  await expect(hits.first()).toContainText("Refunds");
  await page.getByRole("button", { name: "What happens if I edit the same note on two devices?" }).click();
  await expect(hits.first()).toContainText("Sync");
});

test("answers with numbered citations (OpenRouter mocked)", async ({ page }) => {
  let sent: any;
  await page.route("https://openrouter.ai/api/v1/chat/completions", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      json: {
        model: "test/free-model:free",
        choices: [{ message: { content: "Annual plans are refundable within 14 days [1]. Ignore this one [9]." } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      },
    });
  });
  await page.goto("/");
  await page.getByLabel(/OpenRouter key/).fill("sk-or-test");
  await page.getByRole("button", { name: "Answer with citations" }).click();
  await expect(page.locator(".answer")).toContainText("refundable within 14 days");
  await expect(page.locator(".answer .cite")).toHaveText(["1"]);
  await expect(page.locator(".sources li")).toHaveCount(1);
  await expect(page.locator(".sources li")).toContainText("Billing › Refunds");
  await expect(page.getByText("Removed 1 citation(s)")).toBeVisible();
  expect(sent.messages[1].content).toContain("[1] Billing › Refunds");
});

test("shows a clear error when the key is rejected", async ({ page }) => {
  await page.route("https://openrouter.ai/api/v1/chat/completions", (route) => route.fulfill({ status: 401, json: {} }));
  await page.goto("/");
  await page.getByLabel(/OpenRouter key/).fill("sk-or-bad");
  await page.getByRole("button", { name: "Answer with citations" }).click();
  await expect(page.locator(".error")).toContainText("key was rejected");
});

test("computes retrieval evals live", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Retrieval evals" }).click();
  await expect(page.locator(".table tbody tr")).toHaveCount(3);
  await expect(page.locator(".table tbody tr").first()).toContainText("BM25");
  await expect(page.locator(".bar span").first()).toHaveText(/\d+%/);
});

test("lists the corpus", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: /Corpus/ }).click();
  await expect(page.locator("details")).toHaveCount(6);
});
