"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Button, ErrorState, Spinner } from "@/components/ui";

const RoomClient = dynamic(() => import("@/components/world/room-client"), {
  ssr: false,
  loading: () => (
    <div className="grid h-dvh place-items-center text-mute">
      <div className="flex flex-col items-center gap-3">
        <Spinner size={28} />
        <span className="text-sm">در حال بارگذاری جهان سه‌بعدی…</span>
      </div>
    </div>
  ),
});

function RoomRoute() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const intro = params.get("intro") === "1";
  if (!/^[0-9a-z-]{6,64}$/i.test(id)) {
    return (
      <div className="mx-auto grid min-h-dvh max-w-md place-items-center p-6">
        <div className="w-full space-y-4">
          <ErrorState message="شناسه اتاق نامعتبر است." />
          <Link href="/rooms"><Button className="w-full">بازگشت به اتاق‌ها</Button></Link>
        </div>
      </div>
    );
  }
  return <RoomClient roomId={id} intro={intro} />;
}

export default function RoomPage() {
  return (
    <Suspense
      fallback={
        <div className="grid h-dvh place-items-center text-mute">
          <div className="flex flex-col items-center gap-3">
            <Spinner size={28} />
            <span className="text-sm">در حال ورود به اتاق…</span>
          </div>
        </div>
      }
    >
      <RoomRoute />
    </Suspense>
  );
}
