import { getAuth } from "@/lib/auth/server";

type Context = { params: Promise<{ path: string[] }> };

export async function GET(request: Request, context: Context) {
  return getAuth().handler().GET(request, context);
}

export async function POST(request: Request, context: Context) {
  const path = (await context.params).path.join("/");
  if (path === "sign-up/email") {
    const allowlist = (process.env.SIGNUP_ALLOWLIST ?? "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
    if (allowlist.length) {
      const payload = await request.clone().json().catch(() => null) as { email?: unknown } | null;
      const email = typeof payload?.email === "string" ? payload.email.trim().toLowerCase() : "";
      if (!allowlist.includes(email)) {
        return Response.json({ message: "This email is not on the private-beta allowlist.", code: "NOT_ALLOWED" }, { status: 403 });
      }
    }
  }
  return getAuth().handler().POST(request, context);
}

export async function PUT(request: Request, context: Context) {
  return getAuth().handler().PUT(request, context);
}

export async function DELETE(request: Request, context: Context) {
  return getAuth().handler().DELETE(request, context);
}

export async function PATCH(request: Request, context: Context) {
  return getAuth().handler().PATCH(request, context);
}
