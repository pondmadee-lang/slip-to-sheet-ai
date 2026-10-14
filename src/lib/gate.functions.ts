// Shared-password gate for the web app (the Telegram webhook does not use it).
import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { useSession } from "@tanstack/react-start/server";
import { z } from "zod";

type Gate = { unlocked?: boolean };
const cfg = () => ({
  password: process.env["SESSION_SECRET"]!,
  name: "site-gate",
  maxAge: 60 * 60 * 24 * 30,
  cookie: { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" },
});

async function sha(s: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}
async function matches(input: string, expected: string) {
  const [a, b] = await Promise.all([sha(input), sha(expected)]);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

/** Attach to every web server function: rejects calls without an unlocked session. */
export const requireUnlocked = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const s = await useSession<Gate>(cfg());
  if (!s.data.unlocked) throw new Error("กรุณาใส่รหัสผ่านเพื่อเข้าใช้งาน");
  return next();
});

export const isUnlocked = createServerFn({ method: "GET" }).handler(async () => {
  const s = await useSession<Gate>(cfg());
  return { unlocked: !!s.data.unlocked };
});

export const unlockSite = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ password: z.string().max(200) }).parse(d))
  .handler(async ({ data }) => {
    const expected = process.env["APP_PASSWORD"];
    if (!expected) throw new Error("ยังไม่ได้ตั้งรหัสผ่าน");
    if (!(await matches(data.password, expected))) return { ok: false as const };
    const s = await useSession<Gate>(cfg());
    await s.update({ unlocked: true });
    return { ok: true as const };
  });

export const lockSite = createServerFn({ method: "POST" }).handler(async () => {
  const s = await useSession<Gate>(cfg());
  await s.clear();
  return { ok: true as const };
});
