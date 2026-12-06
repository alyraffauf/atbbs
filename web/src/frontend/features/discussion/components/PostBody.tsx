import Markdown, { defaultUrlTransform } from "react-markdown";
import type { Components } from "react-markdown";
import { ATTACHMENT_PREFIX } from "./attachmentMarkdown";
import AttachmentLink from "./AttachmentLink";
import type { AttachmentView } from "@atbbs/core/discussion";

interface PostBodyProps {
  children: string;
  attachments?: AttachmentView[];
  attachmentListClassName?: string;
}

function decodeName(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function MissingAttachment({ name }: { name: string }) {
  return (
    <span className="text-xs text-red-400">missing attachment: {name}</span>
  );
}

function ImageEmbed({
  imageUrl,
  linkUrl,
  alt,
}: {
  imageUrl: string;
  linkUrl: string;
  alt: string;
}) {
  return (
    <a href={linkUrl} target="_blank" rel="noreferrer">
      <img
        src={imageUrl}
        alt={alt}
        loading="lazy"
        className="max-w-full max-h-96 rounded"
      />
    </a>
  );
}

function findAttachment(
  url: unknown,
  attachments: AttachmentView[],
): { name: string; attachment: AttachmentView | undefined } | null {
  if (typeof url !== "string" || !url.startsWith(ATTACHMENT_PREFIX))
    return null;
  const name = decodeName(url.slice(ATTACHMENT_PREFIX.length));
  return { name, attachment: attachments.find((a) => a.name === name) };
}

const passAttachmentUrls = (url: string) =>
  url.startsWith(ATTACHMENT_PREFIX) ? url : defaultUrlTransform(url);

function attachmentMarkdownComponents(
  attachments: AttachmentView[],
): Components {
  return {
    img({ src, alt }) {
      const ref = findAttachment(src, attachments);
      if (!ref) return <img src={src} alt={alt} />;
      if (!ref.attachment) return <MissingAttachment name={ref.name} />;
      return (
        <ImageEmbed
          imageUrl={ref.attachment.imageUrl ?? ref.attachment.downloadUrl}
          linkUrl={ref.attachment.downloadUrl}
          alt={alt ?? ref.name}
        />
      );
    },
    a({ href, children, node, ...rest }) {
      const footerUrl = node?.properties.attachmentDownloadUrl;
      const ref = findAttachment(href, attachments);
      if (typeof footerUrl === "string" && ref) {
        return <AttachmentLink downloadUrl={footerUrl} name={ref.name} />;
      }
      if (!ref) {
        return (
          <a href={href} {...rest}>
            {children}
          </a>
        );
      }
      if (!ref.attachment) return <MissingAttachment name={ref.name} />;
      return (
        <AttachmentLink
          downloadUrl={ref.attachment.downloadUrl}
          name={ref.attachment.name}
        />
      );
    },
  };
}

interface HtmlNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HtmlNode[];
}

function encodeName(raw: string): string {
  try {
    return encodeURIComponent(raw);
  } catch {
    return encodeURIComponent(raw.replace(/[\uD800-\uDFFF]/g, "\uFFFD"));
  }
}

function attachmentFooter(attachments: AttachmentView[], className?: string) {
  return () => (tree: { children: HtmlNode[] }) => {
    const embedded = new Set<AttachmentView>();
    function visit(node: HtmlNode) {
      if (node.type === "element") {
        const url =
          node.tagName === "a"
            ? node.properties?.href
            : node.tagName === "img"
              ? node.properties?.src
              : undefined;
        const ref = findAttachment(url, attachments);
        if (ref?.attachment) embedded.add(ref.attachment);
        // The attachment link component replaces its Markdown children.
        if (ref && node.tagName === "a") return;
      }
      node.children?.forEach(visit);
    }
    tree.children.forEach(visit);

    const remaining = attachments.filter(
      (attachment) => !embedded.has(attachment),
    );
    if (!remaining.length) return;
    tree.children.push({
      type: "element",
      tagName: "div",
      properties: {
        className: ["not-prose", ...(className ? [className] : [])],
      },
      children: remaining.map((attachment) => ({
        type: "element",
        tagName: "a",
        properties: {
          href: ATTACHMENT_PREFIX + encodeName(attachment.name),
          attachmentDownloadUrl: attachment.downloadUrl,
        },
        children: [],
      })),
    });
  };
}

export default function PostBody({
  children,
  attachments,
  attachmentListClassName,
}: PostBodyProps) {
  const resolver = attachments
    ? {
        urlTransform: passAttachmentUrls,
        components: attachmentMarkdownComponents(attachments),
        rehypePlugins: [attachmentFooter(attachments, attachmentListClassName)],
      }
    : {};

  return (
    <div className="text-neutral-400 leading-relaxed prose dark:prose-invert prose-sm prose-h1:text-xl prose-h2:text-lg prose-h3:text-base prose-h4:text-sm">
      <Markdown {...resolver}>{children}</Markdown>
    </div>
  );
}
