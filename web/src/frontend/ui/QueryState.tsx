import type { ReactNode } from "react";
import ListSkeleton from "../app/layout/ListSkeleton";

interface QueryStateProps {
  query: {
    isPending: boolean;
    isError: boolean;
    isFetching: boolean;
    refetch: () => Promise<unknown>;
  };
  label: string;
  children?: ReactNode;
}

export default function QueryState({
  query,
  label,
  children,
}: QueryStateProps) {
  return (
    <>
      {query.isError && (
        <div className="text-sm mb-3">
          <p role="alert">Could not load {label}.</p>
          <button
            type="button"
            className="underline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Retry
          </button>
        </div>
      )}
      {query.isPending ? <ListSkeleton /> : children}
    </>
  );
}
