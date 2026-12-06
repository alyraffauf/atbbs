import { Link } from "react-router-dom";
import { useRouteBreadcrumbs } from "../router/breadcrumbs";

export default function HeaderBreadcrumbs() {
  const crumbs = useRouteBreadcrumbs();
  if (!crumbs.length) return null;

  return (
    <>
      {crumbs.flatMap((crumb, index) => {
        const isLast = index === crumbs.length - 1;
        const separator = <span key={`sep-${index}`}>/</span>;
        const element =
          crumb.to && !isLast ? (
            <Link
              key={`crumb-${index}`}
              to={crumb.to}
              className="text-neutral-400 hover:text-neutral-300 truncate max-w-40"
            >
              {crumb.label}
            </Link>
          ) : (
            <span key={`crumb-${index}`} className="text-neutral-400 truncate">
              {crumb.label}
            </span>
          );
        return [separator, element];
      })}
    </>
  );
}
