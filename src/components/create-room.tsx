"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client/api";
import { roomHref } from "@/lib/client/static-mode";
import { ENV_IDS, ENV_META, type EnvId } from "@/lib/shared/world";
import { useApp } from "./app-provider";
import { Button, Field, Modal, useToast } from "./ui";

export function CreateRoomModal({ open, onClose, initialEnv = "group_hall" }: { open: boolean; onClose: () => void; initialEnv?: EnvId }) {
  const { me } = useApp();
  const router = useRouter();
  const toast = useToast();
  const [name, setName] = useState("");
  const [env, setEnv] = useState<EnvId>(initialEnv);
  const [visibility, setVisibility] = useState<"public" | "private">("private");
  const [max, setMax] = useState(8);
  const [busy, setBusy] = useState(false);
  const meta = ENV_META[env];
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ room: { id: string } }>("/rooms", { body: { name, environment: env, visibility, maxMembers: Math.min(max, meta.capacity) } });
      router.push(roomHref(r.room.id));
    } catch (e) { toast((e as Error).message, "bad"); setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title="ساخت اتاق مطالعه" footer={<><Button variant="primary" loading={busy} onClick={submit}>ساخت و ورود</Button><Button variant="ghost" onClick={onClose}>انصراف</Button></>}>
      <div className="space-y-4">
        <Field label="نام اتاق"><input className="input" value={name} maxLength={48} onChange={(e) => setName(e.target.value)} placeholder="مثلاً: شب امتحان فیزیک" /></Field>
        <Field label="محیط">
          <select className="input" value={env} onChange={(e) => setEnv(e.target.value as EnvId)}>
            {ENV_IDS.map((id) => <option key={id} value={id} disabled={me.user.level < ENV_META[id].unlockLevel}>{ENV_META[id].name}{me.user.level < ENV_META[id].unlockLevel ? ` (سطح ${ENV_META[id].unlockLevel})` : ""}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="دسترسی"><select className="input" value={visibility} onChange={(e) => setVisibility(e.target.value as "public" | "private")}><option value="private">خصوصی (با کد دعوت)</option><option value="public">عمومی</option></select></Field>
          <Field label={`ظرفیت (حداکثر ${meta.capacity})`}><input className="input num" type="number" min={2} max={meta.capacity} value={max} onChange={(e) => setMax(Number(e.target.value) || 2)} /></Field>
        </div>
      </div>
    </Modal>
  );
}
