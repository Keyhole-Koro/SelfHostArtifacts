/** A PDF of a page opens in a paper: at the page that the link names, to find words in, to make bigger and to keep. */
import { beforeAll, describe, it } from "@artifact/testing";
import { expect, inside, kept, onPaper, open, paper } from "./browser.ts";
import { type Person, person, published } from "./seed.ts";

let mika: Person;
beforeAll(async () => {
  mika = await person("Mika", "root");
});

/** A PDF with these words on a page each. */
function pdf(...pages: string[]): string {
  const kids = pages.map((_, i) => `${3 + 2 * i} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} /MediaBox [0 0 600 800] >>`,
    ...pages.flatMap((words, i) => {
      const drawn = `BT /F 40 Tf 60 700 Td (${words}) Tj ET`;
      const font = "/Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>";
      return [
        `<< /Type /Page /Parent 2 0 R /Contents ${4 + 2 * i} 0 R /Resources << ${font} >> >>`,
        `<< /Length ${drawn.length} >>\nstream\n${drawn}\nendstream`,
      ];
    }),
  ];
  let file = "%PDF-1.4\n";
  const places = objects.map((object, i) => {
    const place = file.length;
    file += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(place).padStart(10, "0")} 00000 n \n`;
  });
  const size = objects.length + 1;
  return `${file}xref\n0 ${size}\n0000000000 65535 f \n${places.join("")}trailer << /Size ${size} /Root 1 0 R >>\nstartxref\n${file.length}\n%%EOF\n`;
}

describe("a PDF", () => {
  it("opens at the page that the link names, and finds words", async () => {
    const files = { "sails.pdf": pdf("Main sail", "Engine", "Small sail") };
    const plans = await published("Plans", `<!doctype html><a href="sails.pdf#page=3">Sails</a>`, { files });
    const page = await open(await published("Desk", `My [plans](${plans}).`), mika);
    await inside(page, "Desk").getByRole("link", { name: "plans" }).click();
    await onPaper(page, "Plans").getByRole("link", { name: "Sails" }).click();
    const sails = onPaper(page, "sails.pdf");
    await expect(sails.getByText("Small sail")).toBeInViewport();
    await expect.poll(() => kept(page)).toContain("sails.pdf");
    await page.reload();
    await expect(sails.getByText("Small sail")).toBeInViewport();

    await sails.getByText("Small sail").click();
    await page.keyboard.press("ControlOrMeta+F");
    await page.keyboard.type("sail");
    await expect(sails.getByText("2 / 2")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(sails.getByText("Main sail")).toBeInViewport();
    await page.keyboard.press("Escape"); // ends the search
    await page.keyboard.press("Escape");
    await expect(paper(page, "sails.pdf")).toHaveCount(0);
  });

  it("is made bigger, and saved", async () => {
    const files = { "sails.pdf": pdf("Main sail") };
    const page = await open(await published("Plans", `<a href="sails.pdf">Sails</a>`, { files }), mika);
    await inside(page, "Plans").getByRole("link", { name: "Sails" }).click();
    const words = onPaper(page, "sails.pdf").getByText("Main sail");
    const width = async () => (await words.boundingBox())!.width;
    const first = await width();
    await onPaper(page, "sails.pdf").getByRole("button", { name: "Zoom in" }).click();
    await expect.poll(width).toBeGreaterThan(first);
    const saved = page.waitForEvent("download");
    await paper(page, "sails.pdf").getByRole("link", { name: "Download" }).click();
    expect((await saved).suggestedFilename()).toBe("sails.pdf");
  });
});
