import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { chromium } from "playwright";
import { storefront } from "./qa-benchmark-server";

test("Field Goods v1 exposes all five seeded defects and resets between visits", async t => {
  const server = storefront().listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/`;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(2500);
  await page.goto(url);
  const button = (name: string) => page.getByRole("button", { name }).click();
  const bill = page.locator("#bill");
  const receipt = page.getByRole("status").last();
  await button("Place simulated order");
  assert.match(await receipt.innerText(), /Add mugs/);
  for (const [quantity, expected] of [["5", /5 mugs.*Total \$125/], ["0", /5 mugs/], ["2", /Shipping \$5 · Total \$55/], ["1", /Total \$30/]] as const) {
    await page.getByLabel("Quantity").fill(quantity);
    await button("Update basket");
    assert.match(await bill.innerText(), expected);
  }
  await page.getByLabel("Promo code").fill("TRAIL10");
  await button("Apply code");
  assert.match(await bill.innerText(), /Total \$20/);
  await page.getByLabel("Delivery ZIP").fill("12345");
  await button("Place simulated order");
  assert.match(await receipt.innerText(), /Receipt total \$30/);
  assert.match(await bill.innerText(), /0 mugs/);
  await button("Update basket");
  await page.getByLabel("Delivery ZIP").fill("ABCDE");
  await button("Place simulated order");
  assert.match(await receipt.innerText(), /confirmed/);
  await button("Update basket");
  await page.getByLabel("Promo code").fill("TRAIL10");
  await button("Apply code");
  await button("Apply code");
  assert.match(await bill.innerText(), /Discount \$20 · Shipping \$5 · Total \$10/);
  await page.reload();
  assert.match(await bill.innerText(), /0 mugs.*Discount \$0.*Total \$0/);
  assert.equal(await page.getByLabel("Promo code").inputValue(), "");
});
