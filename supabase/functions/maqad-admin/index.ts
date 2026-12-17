// مقعد | Maqad — وظيفة إدارية على الخادم
// - register: تسجيل مساحة جديدة مع حساب المالك
// - add_staff: إضافة موظف (يتطلب صلاحية staff.manage)
// - reset_password: تغيير كلمة مرور موظف (يتطلب صلاحية staff.manage)
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CODE_RE = /^[a-z0-9][a-z0-9-]{2,29}$/;
const USER_RE = /^[a-z0-9][a-z0-9_.]{2,23}$/;
const emailOf = (username: string, code: string) => `${username}@${code}.maqad.app`;

class Fail extends Error {
  constructor(msg: string, public status = 400) { super(msg); }
}

async function rpc<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Fail(error.message);
  return data as T;
}

async function caller(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new Fail("يجب تسجيل الدخول", 401);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) throw new Fail("انتهت الجلسة، سجّل الدخول من جديد", 401);
  return data.user;
}

async function register(b: Record<string, string | boolean>) {
  const regKey = Deno.env.get("MAQAD_REGISTRATION_KEY");
  if (regKey && b.reg_key !== regKey) throw new Fail("رمز التسجيل غير صحيح", 403);
  const code = String(b.space_code || "").trim().toLowerCase();
  const username = String(b.username || "").trim().toLowerCase();
  const password = String(b.password || "");
  const spaceName = String(b.space_name || "").trim();
  const ownerName = String(b.owner_name || "").trim();
  if (!CODE_RE.test(code)) throw new Fail("رمز المساحة: 3 إلى 30 حرفًا إنجليزيًا صغيرًا أو أرقامًا أو شرطة");
  if (!USER_RE.test(username)) throw new Fail("اسم المستخدم: 3 إلى 24 حرفًا إنجليزيًا أو أرقامًا");
  if (password.length < 8) throw new Fail("كلمة المرور 8 أحرف على الأقل");
  if (!spaceName || !ownerName) throw new Fail("اسم المساحة واسم المالك مطلوبان");
  if (await rpc<boolean>("mq_admin_code_taken", { p_code: code })) throw new Fail("رمز المساحة مستخدم، اختر رمزًا آخر");

  const { data: created, error } = await admin.auth.admin.createUser({
    email: emailOf(username, code), password, email_confirm: true,
    user_metadata: { app: "maqad", full_name: ownerName, space_code: code },
  });
  if (error || !created?.user) throw new Fail(error?.message || "تعذّر إنشاء الحساب");
  try {
    const spaceId = await rpc<string>("mq_admin_register", {
      p_user: created.user.id, p_code: code, p_space_name: spaceName, p_owner_name: ownerName,
      p_username: username, p_branch_name: String(b.branch_name || ""), p_phone: b.phone ? String(b.phone) : null,
      p_seed: b.seed !== false,
    });
    return { ok: true, space_id: spaceId, space_code: code, username };
  } catch (e) {
    await admin.auth.admin.deleteUser(created.user.id);
    throw e;
  }
}

async function addStaff(req: Request, b: Record<string, unknown>) {
  const user = await caller(req);
  const spaceId = String(b.space_id || "");
  if (!(await rpc<boolean>("mq_admin_can", { p_user: user.id, p_space: spaceId, p_perm: "staff.manage" })))
    throw new Fail("ليس لديك صلاحية إدارة الموظفين", 403);
  const code = await rpc<string>("mq_admin_space_code", { p_space: spaceId });
  const username = String(b.username || "").trim().toLowerCase();
  const password = String(b.password || "");
  const fullName = String(b.full_name || "").trim();
  if (!USER_RE.test(username)) throw new Fail("اسم المستخدم: 3 إلى 24 حرفًا إنجليزيًا أو أرقامًا");
  if (password.length < 8) throw new Fail("كلمة المرور 8 أحرف على الأقل");
  if (!fullName) throw new Fail("اسم الموظف مطلوب");
  const { data: created, error } = await admin.auth.admin.createUser({
    email: emailOf(username, code), password, email_confirm: true,
    user_metadata: { app: "maqad", full_name: fullName, space_code: code },
  });
  if (error || !created?.user) {
    const msg = /already|registered|exists/i.test(error?.message || "") ? "اسم المستخدم موجود مسبقًا" : (error?.message || "تعذّر إنشاء الحساب");
    throw new Fail(msg);
  }
  try {
    const branches = Array.isArray(b.branch_ids) && b.branch_ids.length ? b.branch_ids : null;
    const staffId = await rpc<string>("mq_admin_add_staff", {
      p_space: spaceId, p_user: created.user.id, p_username: username, p_full_name: fullName,
      p_role: b.role_id || null, p_branches: branches, p_phone: b.phone || null,
    });
    return { ok: true, staff_id: staffId };
  } catch (e) {
    await admin.auth.admin.deleteUser(created.user.id);
    throw e;
  }
}

async function resetPassword(req: Request, b: Record<string, unknown>) {
  const user = await caller(req);
  const spaceId = String(b.space_id || "");
  const password = String(b.password || "");
  if (password.length < 8) throw new Fail("كلمة المرور 8 أحرف على الأقل");
  const rows = await rpc<Array<{ user_id: string; is_owner: boolean }>>("mq_admin_staff_user", {
    p_space: spaceId, p_staff: String(b.staff_id || ""),
  });
  const target = rows?.[0];
  if (!target?.user_id) throw new Fail("الموظف غير موجود", 404);
  const self = target.user_id === user.id;
  if (!self) {
    if (target.is_owner) throw new Fail("لا يمكن تغيير كلمة مرور المالك", 403);
    if (!(await rpc<boolean>("mq_admin_can", { p_user: user.id, p_space: spaceId, p_perm: "staff.manage" })))
      throw new Fail("ليس لديك صلاحية إدارة الموظفين", 403);
  }
  const { error } = await admin.auth.admin.updateUserById(target.user_id, { password });
  if (error) throw new Fail(error.message);
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method === "GET") return json({ ok: true, service: "maqad-admin" });
  try {
    const b = await req.json().catch(() => ({}));
    switch (b.action) {
      case "register": return json(await register(b));
      case "add_staff": return json(await addStaff(req, b));
      case "reset_password": return json(await resetPassword(req, b));
      default: throw new Fail("إجراء غير معروف");
    }
  } catch (e) {
    const status = e instanceof Fail ? e.status : 500;
    return json({ error: e instanceof Error ? e.message : String(e) }, status);
  }
});
