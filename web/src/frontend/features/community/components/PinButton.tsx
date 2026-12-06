import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../auth/auth";
import { findPinRkey } from "@atbbs/core/community";
import { pinsQuery } from "../../../features/community/queries";
import { ActionButton } from "../../../app/ActionButton";
import { Pin, PinOff } from "lucide-react";

interface PinButtonProps {
  bbsDid: string;
}

export default function PinButton({ bbsDid }: PinButtonProps) {
  const { user, writer } = useAuth();
  const queryClient = useQueryClient();
  const pinsOptions = pinsQuery(user?.pdsUrl ?? "", user?.did ?? "");
  const pins = useQuery({ ...pinsOptions, enabled: !!user });
  const pinRkey = pins.data ? findPinRkey(pins.data, bbsDid) : null;

  const togglePin = useMutation({
    mutationFn: async () => {
      if (!writer) throw new Error("Not signed in");
      if (pinRkey) return writer.unpinCommunity(pinRkey);
      return writer.pinCommunity(bbsDid);
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: pinsOptions.queryKey }),
  });

  if (!user) return null;

  return (
    <div>
      <ActionButton
        onClick={() => togglePin.mutate()}
        icon={pinRkey ? PinOff : Pin}
        disabled={
          !writer || pins.isPending || pins.isError || togglePin.isPending
        }
      >
        {pinRkey ? "unpin" : "pin"}
      </ActionButton>
      {pins.isError && (
        <div className="text-xs">
          <p role="alert">Could not load pins.</p>
          <button
            type="button"
            className="underline"
            disabled={pins.isFetching}
            onClick={() => void pins.refetch()}
          >
            Retry
          </button>
        </div>
      )}
      {togglePin.isError && (
        <p role="alert" className="text-xs">
          Could not update this pin. {togglePin.error.message}
        </p>
      )}
    </div>
  );
}
