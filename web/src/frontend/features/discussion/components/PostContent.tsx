import type { AttachmentView } from "@atbbs/core/discussion";
import PostBody from "./PostBody";

interface PostContentProps {
  body: string;
  attachments?: AttachmentView[];
  attachmentListClassName?: string;
}

export default function PostContent({
  body,
  attachments,
  attachmentListClassName,
}: PostContentProps) {
  return (
    <PostBody
      attachments={attachments}
      attachmentListClassName={attachmentListClassName}
    >
      {body}
    </PostBody>
  );
}
