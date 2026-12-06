export const ATTACHMENT_PREFIX = "attachment:";

export function attachmentMarkdown(file: File): string {
  const label = file.name
    .replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^_`{|}~-]/g, "\\$&")
    .replace(/[\r\n]/g, " ");
  const name = encodeURIComponent(file.name).replace(
    /[()']/g,
    (char) => "%" + char.charCodeAt(0).toString(16),
  );
  const imageMarker = file.type.startsWith("image/") ? "!" : "";
  return `${imageMarker}[${label}](${ATTACHMENT_PREFIX}${name})`;
}
