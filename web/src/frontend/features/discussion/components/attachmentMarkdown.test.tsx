// @vitest-environment jsdom
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttachmentView } from "@atbbs/core/discussion";
import { MAX_IMAGE_PIXELS } from "@atbbs/core/schema";
import { attachmentMarkdown, ATTACHMENT_PREFIX } from "./attachmentMarkdown";
import PostBody from "./PostBody";
import { buildPostActions } from "./postActionRules";
import { pendingAttachmentFromFile } from "../browser/pendingAttachment";
import {
  checkAsyncProperty,
  checkProperty,
  CoverageTracker,
  createDeferred,
} from "../../../../testing/praxis";
import { adversarialFilenameArb } from "../../../../testing/generators";
import { mountReact } from "../../../../testing/dom";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("attachmentMarkdown <-> PostBody round-trip properties", () => {
  it("round-trips every generated filename (image and file) through PostBody without breaking resolution or leaking into footer", async () => {
    const coverage = new CoverageTracker();

    await checkAsyncProperty(
      fc.asyncProperty(
        adversarialFilenameArb,
        fc.boolean(),
        async (name, isImage) => {
          const type = isImage ? "image/png" : "application/pdf";
          const file = new File(["payload"], name, { type });
          const md = attachmentMarkdown(file);

          expect(md.includes(ATTACHMENT_PREFIX)).toBe(true);
          expect(md.startsWith("![")).toBe(isImage);

          const view: AttachmentView = {
            name,
            downloadUrl: "https://cdn.test/blob/1",
            imageUrl: isImage ? "https://cdn.test/img/1" : undefined,
          };

          const tree = await mountReact(
            <PostBody attachments={[view]}>{md}</PostBody>,
          );
          try {
            // Must never fail to resolve as "missing attachment".
            expect(tree.container.textContent).not.toContain(
              "missing attachment:",
            );

            if (isImage) {
              const img = tree.container.querySelector("img");
              expect(img).not.toBeNull();
              expect(img?.getAttribute("src")).toBe("https://cdn.test/img/1");
              const link = tree.container.querySelector("a");
              expect(link?.getAttribute("href")).toBe(
                "https://cdn.test/blob/1",
              );
              // Embedded image must not also be duplicated in the footer.
              expect(tree.container.querySelector(".not-prose")).toBeNull();
              coverage.hit("image-roundtrip");
            } else {
              const links = tree.container.querySelectorAll("a");
              expect(links.length).toBe(1);
              expect(links[0]?.getAttribute("href")).toBe(
                "https://cdn.test/blob/1",
              );
              expect(links[0]?.textContent).toContain(name);
              // Embedded file must not also be duplicated in the footer.
              expect(tree.container.querySelector(".not-prose")).toBeNull();
              coverage.hit("file-roundtrip");
            }
          } finally {
            await tree.unmount();
          }
        },
      ),
      { numRuns: 50, maxRuns: 80 },
    );

    coverage.assertCovered(["image-roundtrip", "file-roundtrip"], 10);
  });

  it("places every unembedded attachment in the footer and never duplicates embedded ones", async () => {
    const namesArb = fc.uniqueArray(
      fc
        .string({ minLength: 1, maxLength: 18 })
        .filter((s) => s.trim().length > 0 && !/[\uD800-\uDFFF]/.test(s)),
      { minLength: 1, maxLength: 5 },
    );

    await checkAsyncProperty(
      fc.asyncProperty(
        namesArb,
        fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }),
        async (names, embedFlags) => {
          const attachments: AttachmentView[] = names.map((name, idx) => ({
            name,
            downloadUrl: `https://cdn.test/blob/${idx}`,
          }));
          const embeddedNames = new Set<string>();
          const snippets: string[] = [];

          for (let i = 0; i < names.length; i++) {
            if (embedFlags[i]) {
              embeddedNames.add(names[i]!);
              snippets.push(
                attachmentMarkdown(
                  new File(["x"], names[i]!, { type: "text/plain" }),
                ),
              );
            }
          }

          const body = snippets.length ? snippets.join("\n\n") : "plain text";
          const tree = await mountReact(
            <PostBody attachments={attachments}>{body}</PostBody>,
          );
          try {
            const allLinks = [...tree.container.querySelectorAll("a")];
            const renderedHrefs = allLinks.map((a) => a.getAttribute("href"));

            // Every attachment must appear exactly once across body + footer.
            expect(renderedHrefs.length).toBe(attachments.length);
            expect(new Set(renderedHrefs)).toEqual(
              new Set(attachments.map((a) => a.downloadUrl)),
            );

            const footer = tree.container.querySelector(".not-prose");
            const unembeddedCount = attachments.length - embeddedNames.size;
            if (unembeddedCount === 0) {
              expect(footer).toBeNull();
            } else {
              expect(footer).not.toBeNull();
              expect(footer!.querySelectorAll("a").length).toBe(
                unembeddedCount,
              );
            }
          } finally {
            await tree.unmount();
          }
        },
      ),
      { numRuns: 35, maxRuns: 60 },
    );
  });

  it("blocks dangerous URI schemes in markdown links while passing attachment: URLs", async () => {
    const dangerousUrlArb = fc.constantFrom(
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
    );

    await checkAsyncProperty(
      fc.asyncProperty(dangerousUrlArb, async (badUrl) => {
        const tree = await mountReact(
          <PostBody attachments={[]}>{`[click](${badUrl})`}</PostBody>,
        );
        try {
          const anchor = tree.container.querySelector("a");
          const href = anchor?.getAttribute("href") ?? "";
          expect(/^(?:javascript|vbscript|data):/i.test(href)).toBe(false);
        } finally {
          await tree.unmount();
        }
      }),
      { numRuns: 10, maxRuns: 10 },
    );
  });

  it("regression: renders remote attachments whose names contain lone UTF-16 surrogates without throwing URIError", async () => {
    const malformed: AttachmentView = {
      name: "bad\uD800name.png",
      downloadUrl: "https://cdn.test/blob/bad",
    };
    const tree = await mountReact(
      <PostBody attachments={[malformed]}>hello</PostBody>,
    );
    try {
      const link = tree.container.querySelector("a");
      expect(link?.getAttribute("href")).toBe("https://cdn.test/blob/bad");
    } finally {
      await tree.unmount();
    }
  });
});

describe("pendingAttachmentFromFile caching and fault-recovery properties", () => {
  it("deduplicates concurrent image encodes, closes bitmaps on every path, enforces pixel limits, and retries after failures", async () => {
    const coverage = new CoverageTracker();

    const scenarioArb = fc
      .record({
        isImage: fc.boolean(),
        dims: fc.constantFrom(
          [10, 10] as const,
          [100, 200] as const,
          [8000, 6000] as const,
          [6400, 6400] as const,
        ),
        firstFails: fc.boolean(),
      })
      .map(({ isImage, dims: [width, height], firstFails }) => ({
        isImage,
        width,
        height,
        firstFails,
      }));

    await checkAsyncProperty(
      fc.asyncProperty(
        scenarioArb,
        async ({ isImage, width, height, firstFails }) => {
          let createCalls = 0;
          let closeCalls = 0;
          let failOnce = firstFails;

          vi.stubGlobal("createImageBitmap", async () => {
            createCalls += 1;
            if (failOnce) {
              failOnce = false;
              throw new Error("decode boom");
            }
            return {
              width,
              height,
              close: () => {
                closeCalls += 1;
              },
            };
          });

          class FakeOffscreenCanvas {
            constructor(
              public w: number,
              public h: number,
            ) {}
            getContext() {
              return { drawImage: vi.fn() };
            }
            async convertToBlob({ type }: { type: string }) {
              return new Blob([new Uint8Array([1, 2, 3])], { type });
            }
          }
          vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);

          const file = new File(
            [new Uint8Array([9, 8, 7])],
            isImage ? "pic.png" : "doc.txt",
            { type: isImage ? "image/png" : "text/plain" },
          );
          const pending = pendingAttachmentFromFile(file);

          if (!isImage) {
            const [a, b] = await Promise.all([pending.read(), pending.read()]);
            expect(Array.from(a)).toEqual([9, 8, 7]);
            expect(Array.from(b)).toEqual([9, 8, 7]);
            expect(createCalls).toBe(0);
            coverage.hit("non-image");
            return;
          }

          const exceedsPixels = width * height > MAX_IMAGE_PIXELS;

          if (firstFails) {
            await expect(pending.read()).rejects.toThrow("decode boom");
            coverage.hit("transient-failure-evicted");
          }

          if (exceedsPixels) {
            await expect(pending.read()).rejects.toThrow(
              "40 million-pixel limit",
            );
            // Bitmap must still be closed when pixel limit rejects.
            expect(closeCalls).toBe(createCalls - (firstFails ? 1 : 0));
            coverage.hit("pixel-limit-rejected");
          } else {
            // Concurrent reads share a single cached encode promise.
            const [r1, r2] = await Promise.all([
              pending.read(),
              pending.read(),
            ]);
            expect(Array.from(r1)).toEqual([1, 2, 3]);
            expect(Array.from(r2)).toEqual([1, 2, 3]);
            expect(createCalls).toBe(firstFails ? 2 : 1);
            expect(closeCalls).toBe(1);
            coverage.hit("image-cached");
          }
        },
      ),
      { numRuns: 30, maxRuns: 40 },
    );

    coverage.assertCovered(
      [
        "non-image",
        "transient-failure-evicted",
        "pixel-limit-rejected",
        "image-cached",
      ],
      1,
    );
  });

  it("shares an in-flight promise across concurrent callers before settlement", async () => {
    const deferred = createDeferred<{
      width: number;
      height: number;
      close: () => void;
    }>();
    let calls = 0;
    vi.stubGlobal("createImageBitmap", () => {
      calls += 1;
      return deferred.promise;
    });
    class FakeOffscreenCanvas {
      getContext() {
        return { drawImage: vi.fn() };
      }
      async convertToBlob({ type }: { type: string }) {
        return new Blob([new Uint8Array([4, 5])], { type });
      }
    }
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);

    const file = new File(["img"], "shared.png", { type: "image/png" });
    const pending = pendingAttachmentFromFile(file);
    const p1 = pending.read();
    const p2 = pending.read();
    expect(calls).toBe(1);
    const close = vi.fn();
    deferred.resolve({ width: 10, height: 10, close });
    const [b1, b2] = await Promise.all([p1, p2]);
    expect(Array.from(b1)).toEqual([4, 5]);
    expect(Array.from(b2)).toEqual([4, 5]);
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("postActionRules exhaustive security oracle", () => {
  it("satisfies all permission and mutual-exclusion invariants across all 16 boolean combinations", () => {
    const noop = () => {};
    checkProperty(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (isAuthor, isSysop, isBannedAuthor, isHidden) => {
          const actions = buildPostActions({
            isAuthor,
            isSysop,
            isBannedAuthor,
            isHidden,
            onDelete: noop,
            onBan: noop,
            onUnban: noop,
            onHide: noop,
            onUnhide: noop,
          });
          const kinds = actions.map((a) => a.kind);

          // Unique action kinds.
          expect(new Set(kinds).size).toBe(kinds.length);

          // Delete is strictly for the author.
          expect(kinds.includes("delete")).toBe(isAuthor);

          // Non-sysops never receive moderation actions.
          if (!isSysop) {
            expect(kinds.filter((k) => k !== "delete")).toEqual([]);
            return;
          }

          // Ban and unban are mutually exclusive; sysop cannot ban themselves.
          expect(kinds.includes("ban") && kinds.includes("unban")).toBe(false);
          expect(kinds.includes("unban")).toBe(isBannedAuthor);
          expect(kinds.includes("ban")).toBe(!isBannedAuthor && !isAuthor);

          // Hide and unhide are mutually exclusive and exhaustive for sysops.
          expect(kinds.includes("hide")).toBe(!isHidden);
          expect(kinds.includes("unhide")).toBe(isHidden);
        },
      ),
      { numRuns: 64 },
    );
  });
});
