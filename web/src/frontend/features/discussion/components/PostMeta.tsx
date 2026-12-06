import { Link } from "react-router-dom";
import Localtime from "../../../ui/Localtime";
import { profileUrl } from "../../../app/router/urls";

interface PostMetaProps {
  handle: string;
  createdAt: string;
}

export default function PostMeta({ handle, createdAt }: PostMetaProps) {
  return (
    <div className="flex items-baseline gap-2">
      <Link
        to={profileUrl(handle)}
        onClick={(event) => event.stopPropagation()}
        className="text-neutral-200 hover:underline"
      >
        {handle}
      </Link>
      <span className="text-neutral-400">·</span>
      <Localtime iso={createdAt} />
    </div>
  );
}
