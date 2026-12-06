import { useLoaderData } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useDiscussionReadContext } from "../useDiscussionReadContext";
import { newsPostQuery } from "../queries";
import { useAuth } from "../../auth/auth";
import { usePageTitle } from "../../../app/browser/usePageTitle";
import NewsPostCard from "../components/NewsPostCard";
import type { NewsLoaderData } from "../../../app/router/loaders/content";
import { useDeleteNews } from "../useNewsMutations";

export default function NewsPage() {
  const {
    handle,
    bbs,
    item: initialItem,
    readContext: initialContext,
  } = useLoaderData() as NewsLoaderData;
  const { user } = useAuth();

  const { readContext = initialContext } = useDiscussionReadContext(
    bbs,
    initialContext.moderation,
  );
  const {
    data: item,
    isError,
    refetch,
  } = useQuery(newsPostQuery(bbs.identity.did, initialItem.rkey, readContext));
  usePageTitle(`${item?.title ?? "News"} — ${bbs.site.name}`);

  const isSysop = user?.did === bbs.identity.did;
  const deleteNews = useDeleteNews(bbs.identity.did, handle, initialItem.rkey);

  if (item === null) return <p>This news post is unavailable.</p>;
  if (!item)
    return isError ? (
      <p role="alert">
        Could not load this news post.{" "}
        <button onClick={() => void refetch()}>Retry</button>
      </p>
    ) : (
      <p>Loading news…</p>
    );

  return (
    <NewsPostCard
      news={item}
      handle={handle}
      isSysop={isSysop}
      onDelete={() => {
        if (!confirm("Delete this news post?")) return;
        deleteNews.mutate();
      }}
    />
  );
}
