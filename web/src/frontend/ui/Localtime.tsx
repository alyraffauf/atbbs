import { formatFullDate, relativeDate } from "./dates";

export default function Localtime({ iso }: { iso: string }) {
  if (!iso) return null;
  return (
    <time
      dateTime={iso}
      className="text-xs text-neutral-400"
      title={formatFullDate(iso)}
    >
      {relativeDate(iso)}
    </time>
  );
}
