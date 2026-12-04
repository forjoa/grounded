import { expect, test } from "@playwright/test";

const HANDBOOK = `# Team handbook

## Holidays
Everyone gets 27 working days of paid holiday per year, plus local public holidays.

## Expenses
Submit receipts within 30 days through the finance portal. Travel over 500 euros needs approval first.
`;

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw e;
  });
});

test("search and cite your own uploaded documents, kept across reloads", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: /Your docs/ }).click();
  await expect(page.getByRole("heading", { name: "Your documents" })).toBeVisible();

  await page.getByLabel("Choose documents").setInputFiles([
    { name: "handbook.md", mimeType: "text/markdown", buffer: Buffer.from(HANDBOOK) },
    { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") },
  ]);
  await expect(page.getByRole("status")).toContainText("Added 1 document.");
  await expect(page.getByRole("status")).toContainText("Not a text format: scan.pdf");
  await expect(page.getByRole("row", { name: /handbook\.md/ })).toContainText("2");

  await page.getByRole("button", { name: "Ask your documents →" }).click();
  await page.getByLabel("Question").fill("how many holiday days do I get");
  await expect(page.locator(".hit").first()).toContainText("Team handbook › Holidays");

  await page.route("https://openrouter.ai/api/v1/chat/completions", (route) =>
    route.fulfill({
      json: {
        model: "test/free:free",
        choices: [{ message: { content: "You get 27 working days of paid holiday [1]." } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      },
    }),
  );
  await page.getByLabel(/OpenRouter key/).fill("sk-or-test");
  await page.getByRole("button", { name: "Answer with citations" }).click();
  await expect(page.locator(".sources li")).toContainText("handbook.md");

  await page.reload();
  await expect(page.getByRole("radio", { name: "Your docs (1)" })).toHaveAttribute("aria-checked", "true");
  await page.getByLabel("Question").fill("expense receipts deadline");
  await expect(page.locator(".hit").first()).toContainText("Expenses");
});

test("paste text as a document and remove it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: /Your docs/ }).click();
  await page.getByText("…or paste text").click();
  await page.getByLabel("Name").fill("Release Notes");
  await page.getByLabel(/^Text/).fill("# v2\nDark mode ships in version 2.");
  await page.getByRole("button", { name: "Add document" }).click();
  await expect(page.getByRole("row", { name: /release-notes\.md/ })).toBeVisible();
  await page.getByRole("button", { name: "Remove release-notes.md" }).click();
  await expect(page.getByRole("radio", { name: "Your docs (0)" })).toBeVisible();
});

test("the demo corpus and its evals are still one click away", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: /Your docs/ }).click();
  await expect(page.getByRole("tab", { name: "Retrieval evals" })).toHaveCount(0);
  await page.getByRole("radio", { name: "Demo docs (Nimbus)" }).click();
  await expect(page.locator(".hit").first()).toContainText("Billing › Refunds");
  await expect(page.getByRole("tab", { name: "Retrieval evals" })).toBeVisible();
});
