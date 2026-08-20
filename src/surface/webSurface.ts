import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import type { LocatorStrategy } from "../core/types.js";

export interface InteractiveElement {
  id: string;
  role: string;
  name: string;
  selectorHints: LocatorStrategy[];
}

export class WebSurfaceSession {
  private browser?: Browser;
  private context?: BrowserContext;
  page?: Page;

  async start(headless = true): Promise<void> {
    this.browser = await chromium.launch({ headless });
    this.context = await this.browser.newContext();
    this.page = await this.context.newPage();
  }

  async close(): Promise<void> {
    await this.page?.close();
    await this.context?.close();
    await this.browser?.close();
  }

  ensurePage(): Page {
    if (!this.page) {
      throw new Error("Session not started");
    }
    return this.page;
  }

  async goto(url: string): Promise<void> {
    await this.ensurePage().goto(url, { waitUntil: "domcontentloaded" });
  }

  async click(strategies: LocatorStrategy[]): Promise<void> {
    const locator = await this.resolveLocator(strategies);
    await locator.click();
  }

  async type(strategies: LocatorStrategy[], value: string): Promise<void> {
    const locator = await this.resolveLocator(strategies);
    await locator.fill("");
    await locator.type(value, { delay: 10 });
  }

  async press(strategies: LocatorStrategy[], key: string): Promise<void> {
    const locator = await this.resolveLocator(strategies);
    await locator.press(key);
  }

  async extractText(strategies: LocatorStrategy[]): Promise<string> {
    const locator = await this.resolveLocator(strategies);
    return (await locator.innerText()).trim();
  }

  async wait(ms: number): Promise<void> {
    await this.ensurePage().waitForTimeout(ms);
  }

  async screenshot(path: string): Promise<void> {
    await this.ensurePage().screenshot({ path, fullPage: true });
  }

  async readState(): Promise<{
    url: string;
    title: string;
    bodyText: string;
    elements: InteractiveElement[];
  }> {
    const page = this.ensurePage();
    const title = await page.title();
    const url = page.url();
    const bodyText = (await page.locator("body").innerText()).slice(0, 4000);

    const raw = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll("input,button,a,select,textarea"));
      return nodes.slice(0, 60).map((el, idx) => {
        const role = el.getAttribute("role") || el.tagName.toLowerCase();
        const name =
          el.getAttribute("aria-label") ||
          (el as HTMLInputElement).placeholder ||
          (el as HTMLElement).innerText ||
          el.getAttribute("name") ||
          el.getAttribute("id") ||
          `${el.tagName.toLowerCase()}-${idx}`;
        return {
          id: `el_${idx}`,
          role,
          name: name.replace(/\s+/g, " ").trim().slice(0, 80),
          idAttr: el.getAttribute("id"),
          nameAttr: el.getAttribute("name"),
          text: (el as HTMLElement).innerText?.replace(/\s+/g, " ").trim().slice(0, 80),
          tag: el.tagName.toLowerCase()
        };
      });
    });

    const elements: InteractiveElement[] = raw.map((x) => {
      const selectors: LocatorStrategy[] = [];
      if (x.idAttr) selectors.push({ kind: "css", value: `#${x.idAttr}`, confidence: 0.95 });
      if (x.nameAttr) selectors.push({ kind: "css", value: `${x.tag}[name='${x.nameAttr}']`, confidence: 0.8 });
      if (x.text) selectors.push({ kind: "text", value: x.text, confidence: 0.6 });
      selectors.push({ kind: "role_name", value: `${x.role}|${x.name}`, confidence: 0.7 });
      return { id: x.id, role: x.role, name: x.name, selectorHints: selectors };
    });

    return { url, title, bodyText, elements };
  }

  async resolveStrategiesByElementId(elementId: string, state: { elements: InteractiveElement[] }): Promise<LocatorStrategy[]> {
    const found = state.elements.find((e) => e.id === elementId);
    if (!found) {
      throw new Error(`Element not in state: ${elementId}`);
    }
    return found.selectorHints;
  }

  private async resolveLocator(strategies: LocatorStrategy[]) {
    const page = this.ensurePage();
    for (const s of [...strategies].sort((a, b) => b.confidence - a.confidence)) {
      try {
        if (s.kind === "css") {
          const loc = page.locator(s.value).first();
          if ((await loc.count()) > 0) {
            return loc;
          }
        }
        if (s.kind === "text") {
          const loc = page.getByText(s.value, { exact: false }).first();
          if ((await loc.count()) > 0) {
            return loc;
          }
        }
        if (s.kind === "label") {
          const loc = page.getByLabel(s.value, { exact: false }).first();
          if ((await loc.count()) > 0) {
            return loc;
          }
        }
        if (s.kind === "role_name") {
          const [role, name] = s.value.split("|");
          const loc = page.getByRole(role as never, { name, exact: false }).first();
          if ((await loc.count()) > 0) {
            return loc;
          }
        }
      } catch {
        continue;
      }
    }
    throw new Error("No locator strategy resolved target");
  }
}
