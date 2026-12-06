import { createBrowserRouter, Outlet, redirect } from "react-router-dom";

import Layout from "../layout/Layout";
import RouteErrorPage from "../layout/RouteErrorPage";

import HomePage from "../../features/dashboard/pages/HomePage";
import ProfilePage from "../../features/profile/pages/ProfilePage";
import CommunityPage from "../../features/community/pages/CommunityPage";
import BoardPage from "../../features/discussion/pages/BoardPage";
import ThreadPage from "../../features/discussion/pages/ThreadPage";
import CreateCommunityPage from "../../features/community/pages/CreateCommunityPage";
import EditCommunityPage from "../../features/community/pages/EditCommunityPage";
import ModerationPage from "../../features/moderation/pages/ModerationPage";
import NewsPage from "../../features/discussion/pages/NewsPage";
import NotFoundPage from "../layout/NotFoundPage";

import {
  requireNoBBSLoader,
  requireSysopBBSLoader,
  type SysopBBSLoaderData,
} from "./loaders/account";
import {
  boardLoader,
  communityLoader,
  newsLoader,
  threadLoader,
  type BoardLoaderData,
  type CommunityLoaderData,
  type NewsLoaderData,
  type ThreadLoaderData,
} from "./loaders/content";
import AccountRoute from "../../features/auth/components/AccountRoute";
import { oauthCallbackLoader } from "../../features/auth/oauthLoader";
import DiscussionBreadcrumb from "../../features/discussion/components/DiscussionBreadcrumb";
import { syncAccountRoutesWithAuth } from "./accountRevalidation";
import { breadcrumbHandle } from "./breadcrumbs";
import { bbsUrl, boardUrl } from "../../app/router/urls";

// React Router strips the fragment from loader requests.
function pendingAccountHash(): string {
  return router.state.navigation.location?.hash ?? window.location.hash;
}

function withAccountHash<Result>(
  loader: (args: Parameters<typeof requireNoBBSLoader>[0]) => Result,
) {
  return (args: Parameters<typeof requireNoBBSLoader>[0]) =>
    loader({
      ...args,
      getHash: pendingAccountHash,
    });
}

export const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        errorElement: <RouteErrorPage />,
        children: [
          { path: "/", element: <HomePage /> },
          { path: "/oauth/callback", loader: oauthCallbackLoader },
          { path: "/account", loader: () => redirect("/") },
          {
            path: "/account/create",
            loader: withAccountHash(requireNoBBSLoader),
            element: (
              <AccountRoute>
                <CreateCommunityPage />
              </AccountRoute>
            ),
            handle: { requiresAccount: true },
          },
          {
            path: "/account/edit",
            loader: withAccountHash(requireSysopBBSLoader),
            element: (
              <AccountRoute>
                <EditCommunityPage />
              </AccountRoute>
            ),
            handle: {
              ...breadcrumbHandle<SysopBBSLoaderData>(({ user, bbs }) => [
                { label: bbs.site.name, to: bbsUrl(user.handle) },
                { label: "Edit" },
              ]),
              requiresAccount: true,
            },
          },
          {
            path: "/account/moderate",
            loader: withAccountHash(requireSysopBBSLoader),
            element: (
              <AccountRoute>
                <ModerationPage />
              </AccountRoute>
            ),
            handle: {
              ...breadcrumbHandle<SysopBBSLoaderData>(({ user, bbs }) => [
                { label: bbs.site.name, to: bbsUrl(user.handle) },
                { label: "Moderate" },
              ]),
              requiresAccount: true,
            },
          },
          {
            id: "community",
            path: "/bbs/:handle",
            loader: communityLoader,
            element: <Outlet />,
            handle: breadcrumbHandle<CommunityLoaderData>(({ handle, bbs }) => [
              { label: bbs.site.name, to: bbsUrl(handle) },
            ]),
            children: [
              { index: true, element: <CommunityPage /> },
              {
                path: "board/:slug",
                loader: boardLoader,
                element: <BoardPage />,
                handle: breadcrumbHandle<BoardLoaderData>(
                  ({ handle, board }) => [
                    { label: board.name, to: boardUrl(handle, board.slug) },
                  ],
                ),
              },
              {
                path: "thread/:did/:tid",
                loader: threadLoader,
                element: <ThreadPage />,
                handle: breadcrumbHandle<ThreadLoaderData>(
                  ({ handle, bbs, thread, readContext }) => {
                    const board = bbs.site.boards.find(
                      (candidate) => candidate.slug === thread.boardSlug,
                    );
                    return [
                      ...(board
                        ? [
                            {
                              label: board.name,
                              to: boardUrl(handle, board.slug),
                            },
                          ]
                        : []),
                      {
                        label: (
                          <DiscussionBreadcrumb
                            bbs={bbs}
                            post={thread}
                            initialModeration={readContext.moderation}
                            fallback="Thread"
                          />
                        ),
                      },
                    ];
                  },
                ),
              },
              {
                path: "news/:tid",
                loader: newsLoader,
                element: <NewsPage />,
                handle: breadcrumbHandle<NewsLoaderData>(
                  ({ bbs, item, readContext }) => [
                    {
                      label: (
                        <DiscussionBreadcrumb
                          bbs={bbs}
                          post={{ ...item, did: bbs.identity.did }}
                          initialModeration={readContext.moderation}
                          fallback="News"
                        />
                      ),
                    },
                  ],
                ),
              },
            ],
          },
          { path: "/profile/:handle", element: <ProfilePage /> },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);

syncAccountRoutesWithAuth(router);
