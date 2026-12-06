import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { attachmentMarkdown } from "./attachmentMarkdown";
import PostContent from "./PostContent";

it.each(["photo (1).jpg", "a]b(.png", "it's.png"])(
  "renders %s inline without duplicating its download link",
  (name) => {
    const body = attachmentMarkdown(
      new File(["image"], name, { type: "image/png" }),
    );
    const html = renderToStaticMarkup(
      <PostContent
        body={body}
        attachments={[{ name, downloadUrl: "/download", imageUrl: "/image" }]}
      />,
    );
    expect(html).toContain('src="/image"');
    expect(html.match(/href="\/download"/g)).toHaveLength(1);
  },
);

it("keeps downloads for attachment mentions in prose and code", () => {
  const html = renderToStaticMarkup(
    <PostContent
      body={
        "See attachment:notes.pdf below.\n\n```\n[notes](attachment:notes.pdf)\n```"
      }
      attachments={[{ name: "notes.pdf", downloadUrl: "/download" }]}
    />,
  );
  expect(html.match(/href="\/download"/g)).toHaveLength(1);
});
